#![no_std]

pub mod adapters;
pub mod errors;
pub mod types;

#[cfg(test)]
mod tests;

use muxpay_common::math::{compute_median_i128, deviation_bps, quote_asset_amount_for_usd};
use muxpay_common::ttl::{bump_instance, bump_persistent};
use soroban_sdk::{contract, contractevent, contractimpl, Address, Env, Symbol, Vec};

use crate::adapters::fetch_feed_sample;
use crate::errors::OracleError;
use crate::types::{
    ChaosFeedState, DataKey, FeedObservation, FeedSampleStatus, FeedSource, GuardStatus,
    GuardedQuote, OracleHealthReport, PairConfig, MAX_FEEDS_PER_PAIR,
};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PairConfigured {
    #[topic]
    pub pair_id: Symbol,
    pub feed_count: u32,
    pub min_quorum: u32,
    pub max_age_secs: u64,
    pub max_deviation_bps: u32,
    pub is_chaos_sandbox: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircuitBreakerTripped {
    #[topic]
    pub pair_id: Symbol,
    pub status: GuardStatus,
    pub valid_feed_count: u32,
    pub max_observed_deviation_bps: u32,
    pub ledger_timestamp_secs: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChaosFeedUpdated {
    #[topic]
    pub pair_id: Symbol,
    pub slot_id: u32,
    pub price_1e18: i128,
    pub timestamp_secs: u64,
    pub enabled: bool,
}

#[contract]
pub struct OracleGuard;

#[contractimpl]
impl OracleGuard {
    /// Initialize `OracleGuard` with an admin address.
    pub fn __constructor(env: Env, admin: Address) -> Result<(), OracleError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(OracleError::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Paused, &false);
        bump_instance(&env);
        Ok(())
    }

    /// Emergency pause toggle (admin-only).
    pub fn set_paused(env: Env, paused: bool) -> Result<(), OracleError> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
        bump_instance(&env);
        Ok(())
    }

    /// Register or update a guarded oracle pair.
    pub fn configure_pair(env: Env, config: PairConfig) -> Result<(), OracleError> {
        let admin = Self::require_admin(&env)?;
        admin.require_auth();

        let feed_count = config.feeds.len();
        if feed_count == 0 || feed_count > MAX_FEEDS_PER_PAIR {
            return Err(OracleError::TooManyFeeds);
        }
        if config.min_quorum == 0 || config.min_quorum > feed_count {
            return Err(OracleError::InvalidConfig);
        }
        if config.max_age_secs == 0 || config.max_deviation_bps == 0 || config.max_deviation_bps > 10_000 {
            return Err(OracleError::InvalidConfig);
        }

        // Structurally prevent ChaosSandbox feeds from ever attaching to live production pairs.
        if !config.is_chaos_sandbox {
            for i in 0..feed_count {
                if let Some(FeedSource::ChaosSandbox(_)) = config.feeds.get(i) {
                    return Err(OracleError::ChaosNotAllowedOnLivePair);
                }
            }
        }

        let key = DataKey::Pair(config.pair_id.clone());
        env.storage().persistent().set(&key, &config);
        bump_persistent(&env, &key);
        bump_instance(&env);

        PairConfigured {
            pair_id: config.pair_id,
            feed_count,
            min_quorum: config.min_quorum,
            max_age_secs: config.max_age_secs,
            max_deviation_bps: config.max_deviation_bps,
            is_chaos_sandbox: config.is_chaos_sandbox,
        }
        .publish(&env);

        Ok(())
    }

    /// Update a Chaos Lab simulated feed slot.
    ///
    /// Strictly restricted to pairs where `is_chaos_sandbox == true`.
    /// Intentionally callable on Testnet sandbox pairs by anyone (or admin) so judges
    /// can test live circuit-breaker defense in the Chaos Lab without risking live pairs.
    pub fn set_chaos_feed(
        env: Env,
        caller: Address,
        pair_id: Symbol,
        slot_id: u32,
        price_1e18: i128,
        timestamp_secs: u64,
        enabled: bool,
    ) -> Result<(), OracleError> {
        caller.require_auth();
        let config = Self::load_pair(&env, &pair_id)?;
        if !config.is_chaos_sandbox {
            return Err(OracleError::ChaosNotAllowedOnLivePair);
        }

        let key = DataKey::ChaosState(pair_id.clone(), slot_id);
        let state = ChaosFeedState {
            price_1e18,
            timestamp_secs,
            enabled,
        };
        env.storage().persistent().set(&key, &state);
        bump_persistent(&env, &key);
        bump_instance(&env);

        ChaosFeedUpdated {
            pair_id,
            slot_id,
            price_1e18,
            timestamp_secs,
            enabled,
        }
        .publish(&env);

        Ok(())
    }

    /// Strict money-moving entry point: returns a verified median quote or REVERTS on any breach.
    pub fn get_guarded_price(env: Env, pair_id: Symbol) -> Result<GuardedQuote, OracleError> {
        Self::require_not_paused(&env)?;
        let report = Self::evaluate_pair_internal(&env, &pair_id)?;

        match report.status {
            GuardStatus::Healthy => Ok(GuardedQuote {
                pair_id: report.pair_id,
                median_price_1e18: report.median_price_1e18,
                max_observed_deviation_bps: report.max_observed_deviation_bps,
                valid_feed_count: report.valid_feed_count,
                oldest_timestamp_secs: report.oldest_timestamp_secs,
                ledger_timestamp_secs: report.ledger_timestamp_secs,
            }),
            GuardStatus::InsufficientQuorum => Err(OracleError::InsufficientQuorum),
            GuardStatus::DeviationBreached => Err(OracleError::DeviationCircuitBreaker),
            GuardStatus::PairDisabled => Err(OracleError::InvalidConfig),
        }
    }

    /// Quote the exact asset amount (rounded up) required to satisfy `target_usd_amount`
    /// using the live guarded median price of `pair_id`.
    pub fn quote_settlement(
        env: Env,
        pair_id: Symbol,
        target_usd_amount: i128,
        usd_decimals: u32,
        pay_asset_decimals: u32,
    ) -> Result<i128, OracleError> {
        if target_usd_amount <= 0 {
            return Err(OracleError::InvalidAmount);
        }
        let quote = Self::get_guarded_price(env.clone(), pair_id)?;
        quote_asset_amount_for_usd(
            &env,
            target_usd_amount,
            usd_decimals,
            quote.median_price_1e18,
            pay_asset_decimals,
        )
        .map_err(|_| OracleError::MathOverflow)
    }

    /// Non-reverting diagnostic inspection of all feeds for a pair (for dashboards & Chaos Lab).
    pub fn inspect_pair(env: Env, pair_id: Symbol) -> Result<OracleHealthReport, OracleError> {
        Self::evaluate_pair_internal(&env, &pair_id)
    }

    /// Evaluates a pair and emits an on-chain `CircuitBreakerTripped` event if unhealthy,
    /// returning the report without reverting so on-chain alert receipts can be recorded.
    pub fn record_circuit_breaker(
        env: Env,
        pair_id: Symbol,
    ) -> Result<OracleHealthReport, OracleError> {
        let report = Self::evaluate_pair_internal(&env, &pair_id)?;
        if report.status != GuardStatus::Healthy {
            CircuitBreakerTripped {
                pair_id: report.pair_id.clone(),
                status: report.status.clone(),
                valid_feed_count: report.valid_feed_count,
                max_observed_deviation_bps: report.max_observed_deviation_bps,
                ledger_timestamp_secs: report.ledger_timestamp_secs,
            }
            .publish(&env);
        }
        bump_instance(&env);
        Ok(report)
    }

    /// Read stored configuration for a pair.
    pub fn get_pair_config(env: Env, pair_id: Symbol) -> Result<PairConfig, OracleError> {
        Self::load_pair(&env, &pair_id)
    }

    /// Read admin address.
    pub fn admin(env: Env) -> Result<Address, OracleError> {
        Self::require_admin(&env)
    }

    /// Check pause status.
    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    fn require_admin(env: &Env) -> Result<Address, OracleError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(OracleError::NotInitialized)
    }

    fn require_not_paused(env: &Env) -> Result<(), OracleError> {
        if Self::is_paused(env.clone()) {
            return Err(OracleError::ContractPaused);
        }
        Ok(())
    }

    fn load_pair(env: &Env, pair_id: &Symbol) -> Result<PairConfig, OracleError> {
        let key = DataKey::Pair(pair_id.clone());
        let cfg: PairConfig = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(OracleError::PairNotFound)?;
        bump_persistent(env, &key);
        Ok(cfg)
    }

    fn evaluate_pair_internal(
        env: &Env,
        pair_id: &Symbol,
    ) -> Result<OracleHealthReport, OracleError> {
        let config = Self::load_pair(env, pair_id)?;
        let now = env.ledger().timestamp();

        let mut observations: Vec<FeedObservation> = Vec::new(env);

        if !config.enabled {
            return Ok(OracleHealthReport {
                pair_id: pair_id.clone(),
                status: GuardStatus::PairDisabled,
                median_price_1e18: 0,
                max_observed_deviation_bps: 0,
                valid_feed_count: 0,
                oldest_timestamp_secs: 0,
                ledger_timestamp_secs: now,
                observations,
            });
        }

        let mut valid_prices = [0i128; MAX_FEEDS_PER_PAIR as usize];
        let mut valid_count: usize = 0;
        let mut oldest_ts: u64 = u64::MAX;

        let total_feeds = config.feeds.len();
        for i in 0..total_feeds {
            let source = match config.feeds.get(i) {
                Some(s) => s,
                None => continue,
            };

            match fetch_feed_sample(env, pair_id, &source) {
                Ok(sample) => {
                    // Bidirectional freshness bounds:
                    // 1) Reject future-dated timestamps (prevents ms-vs-sec bugs & spoofed future feeds).
                    if sample.timestamp_secs > now.saturating_add(config.max_future_drift_secs) {
                        observations.push_back(FeedObservation {
                            feed_index: i,
                            price_1e18: sample.price_1e18,
                            timestamp_secs: sample.timestamp_secs,
                            status: FeedSampleStatus::FutureTimestamp,
                        });
                        continue;
                    }
                    // 2) Reject stale timestamps older than `max_age_secs`.
                    if now.saturating_sub(sample.timestamp_secs) > config.max_age_secs {
                        observations.push_back(FeedObservation {
                            feed_index: i,
                            price_1e18: sample.price_1e18,
                            timestamp_secs: sample.timestamp_secs,
                            status: FeedSampleStatus::Stale,
                        });
                        continue;
                    }

                    if valid_count < (MAX_FEEDS_PER_PAIR as usize) {
                        valid_prices[valid_count] = sample.price_1e18;
                        valid_count += 1;
                    }
                    if sample.timestamp_secs < oldest_ts {
                        oldest_ts = sample.timestamp_secs;
                    }

                    observations.push_back(FeedObservation {
                        feed_index: i,
                        price_1e18: sample.price_1e18,
                        timestamp_secs: sample.timestamp_secs,
                        status: FeedSampleStatus::Valid,
                    });
                }
                Err(fail_status) => {
                    observations.push_back(FeedObservation {
                        feed_index: i,
                        price_1e18: 0,
                        timestamp_secs: 0,
                        status: fail_status,
                    });
                }
            }
        }

        let valid_count_u32 = valid_count as u32;
        if valid_count_u32 < config.min_quorum {
            return Ok(OracleHealthReport {
                pair_id: pair_id.clone(),
                status: GuardStatus::InsufficientQuorum,
                median_price_1e18: 0,
                max_observed_deviation_bps: 0,
                valid_feed_count: valid_count_u32,
                oldest_timestamp_secs: if oldest_ts == u64::MAX { 0 } else { oldest_ts },
                ledger_timestamp_secs: now,
                observations,
            });
        }

        let median = compute_median_i128(&valid_prices[..valid_count])
            .map_err(|_| OracleError::MathOverflow)?;

        let mut max_dev_bps: u32 = 0;
        let mut idx = 0usize;
        while idx < valid_count {
            let dev = deviation_bps(env, valid_prices[idx], median)
                .map_err(|_| OracleError::MathOverflow)?;
            if dev > max_dev_bps {
                max_dev_bps = dev;
            }
            idx += 1;
        }

        let status = if max_dev_bps > config.max_deviation_bps {
            GuardStatus::DeviationBreached
        } else {
            GuardStatus::Healthy
        };

        Ok(OracleHealthReport {
            pair_id: pair_id.clone(),
            status,
            median_price_1e18: median,
            max_observed_deviation_bps: max_dev_bps,
            valid_feed_count: valid_count_u32,
            oldest_timestamp_secs: oldest_ts,
            ledger_timestamp_secs: now,
            observations,
        })
    }
}
