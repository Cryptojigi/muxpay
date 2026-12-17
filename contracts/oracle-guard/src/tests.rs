#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger as _},
    vec, Address, Env, String, U256,
};

use crate::adapters::{RedStonePriceData, Sep40Asset, Sep40PriceData};
use crate::errors::OracleError;
use crate::types::{FeedSampleStatus, FeedSource, GuardStatus, PairConfig};
use crate::{OracleGuard, OracleGuardClient};

#[contract]
pub struct MockReflector;

#[contractimpl]
impl MockReflector {
    pub fn set_price(env: Env, price: i128, timestamp: u64) {
        env.storage().instance().set(&symbol_short!("P"), &price);
        env.storage()
            .instance()
            .set(&symbol_short!("T"), &timestamp);
    }

    pub fn lastprice(env: Env, _asset: Sep40Asset) -> Option<Sep40PriceData> {
        let price: i128 = env.storage().instance().get(&symbol_short!("P"))?;
        let timestamp: u64 = env.storage().instance().get(&symbol_short!("T"))?;
        Some(Sep40PriceData { price, timestamp })
    }
}

#[contract]
pub struct MockRedStone;

#[contractimpl]
impl MockRedStone {
    pub fn set_price(env: Env, price_u128: u128, package_timestamp_ms: u64) {
        env.storage()
            .instance()
            .set(&symbol_short!("P"), &price_u128);
        env.storage()
            .instance()
            .set(&symbol_short!("T"), &package_timestamp_ms);
    }

    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        let price_u128: u128 = env.storage().instance().get(&symbol_short!("P")).unwrap();
        let ts_ms: u64 = env.storage().instance().get(&symbol_short!("T")).unwrap();
        RedStonePriceData {
            package_timestamp: ts_ms,
            price: U256::from_u128(&env, price_u128),
            write_timestamp: ts_ms,
        }
    }
}

#[contract]
pub struct FailingOracle;

#[contractimpl]
impl FailingOracle {
    pub fn lastprice(_env: Env, _asset: Sep40Asset) -> Option<Sep40PriceData> {
        panic!("simulated rpc/oracle revert");
    }
}

fn setup_env() -> (
    Env,
    Address,
    OracleGuardClient<'static>,
    Address,
    Address,
) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_797_500_000);

    let admin = Address::generate(&env);
    let guard_id = env.register(OracleGuard, (&admin,));
    let client = OracleGuardClient::new(&env, &guard_id);

    let reflector_id = env.register(MockReflector, ());
    let redstone_id = env.register(MockRedStone, ());

    // Reflector: XLM = $0.11600000000000 (14 dec), ts in SECONDS (100s old)
    MockReflectorClient::new(&env, &reflector_id).set_price(&11_600_000_000_000, &1_797_499_900);
    // RedStone: XLM = $0.11500000 (8 dec), ts in MILLISECONDS (60s old)
    MockRedStoneClient::new(&env, &redstone_id).set_price(&11_500_000, &1_797_499_940_000);

    (env, admin, client, reflector_id, redstone_id)
}

#[test]
fn aggregates_reflector_seconds_and_redstone_milliseconds() {
    let (env, _admin, client, reflector_id, redstone_id) = setup_env();

    let pair_id = symbol_short!("XLM_USD");
    let config = PairConfig {
        pair_id: pair_id.clone(),
        feeds: vec![
            &env,
            FeedSource::ReflectorSep40(reflector_id, symbol_short!("XLM"), 14),
            FeedSource::RedStoneMultiFeed(redstone_id, String::from_str(&env, "XLM"), 8),
        ],
        min_quorum: 2,
        max_age_secs: 900,
        max_future_drift_secs: 60,
        max_deviation_bps: 500,
        is_chaos_sandbox: false,
        enabled: true,
    };

    client.configure_pair(&config);

    let quote = client.get_guarded_price(&pair_id);
    // Midpoint of 0.116e18 and 0.115e18 = 0.1155e18
    assert_eq!(quote.median_price_1e18, 115_500_000_000_000_000);
    assert_eq!(quote.valid_feed_count, 2);
    assert_eq!(quote.oldest_timestamp_secs, 1_797_499_900);
    // Deviation from 0.1155 is 0.0005 / 0.1155 ~= 43.29 bps -> ceil = 44 bps
    assert_eq!(quote.max_observed_deviation_bps, 44);

    // Quote $11.55 USD (7 dec = 115_500_000) -> exact 100.0000000 XLM (1_000_000_000 stroops)
    let xlm_stroops = client.quote_settlement(&pair_id, &115_500_000, &7, &7);
    assert_eq!(xlm_stroops, 1_000_000_000);
}

#[test]
fn rejects_stale_redstone_ms_timestamp_and_future_timestamp() {
    let (env, _admin, client, reflector_id, redstone_id) = setup_env();
    let pair_id = symbol_short!("XLM_USD");

    client.configure_pair(&PairConfig {
        pair_id: pair_id.clone(),
        feeds: vec![
            &env,
            FeedSource::ReflectorSep40(reflector_id, symbol_short!("XLM"), 14),
            FeedSource::RedStoneMultiFeed(redstone_id.clone(), String::from_str(&env, "XLM"), 8),
        ],
        min_quorum: 2,
        max_age_secs: 900,
        max_future_drift_secs: 60,
        max_deviation_bps: 500,
        is_chaos_sandbox: false,
        enabled: true,
    });

    // Make RedStone 1,200 seconds old (in ms!)
    let stale_ms = (1_797_500_000u64 - 1_200) * 1_000;
    MockRedStoneClient::new(&env, &redstone_id).set_price(&11_500_000, &stale_ms);
    let report = client.inspect_pair(&pair_id);
    assert_eq!(report.status, GuardStatus::InsufficientQuorum);
    assert_eq!(report.observations.get(1).unwrap().status, FeedSampleStatus::Stale);
    assert_eq!(
        client.try_get_guarded_price(&pair_id),
        Err(Ok(OracleError::InsufficientQuorum))
    );

    // Make RedStone 300 seconds in the FUTURE (in ms!)
    let future_ms = (1_797_500_000u64 + 300) * 1_000;
    MockRedStoneClient::new(&env, &redstone_id).set_price(&11_500_000, &future_ms);
    let report_future = client.inspect_pair(&pair_id);
    assert_eq!(
        report_future.observations.get(1).unwrap().status,
        FeedSampleStatus::FutureTimestamp
    );
}

#[test]
fn chaos_lab_trips_deviation_circuit_breaker_and_is_blocked_on_live_pairs() {
    let (env, _admin, client, reflector_id, redstone_id) = setup_env();

    // 1. Live pair MUST reject ChaosSandbox feed
    let bad_live = PairConfig {
        pair_id: symbol_short!("XLM_USD"),
        feeds: vec![
            &env,
            FeedSource::ReflectorSep40(reflector_id.clone(), symbol_short!("XLM"), 14),
            FeedSource::ChaosSandbox(0),
        ],
        min_quorum: 2,
        max_age_secs: 900,
        max_future_drift_secs: 60,
        max_deviation_bps: 500,
        is_chaos_sandbox: false,
        enabled: true,
    };
    assert_eq!(
        client.try_configure_pair(&bad_live),
        Err(Ok(OracleError::ChaosNotAllowedOnLivePair))
    );

    // 2. Dedicated Chaos Sandbox pair works cleanly
    let chaos_pair = symbol_short!("CHAOS_XLM");
    client.configure_pair(&PairConfig {
        pair_id: chaos_pair.clone(),
        feeds: vec![
            &env,
            FeedSource::ReflectorSep40(reflector_id, symbol_short!("XLM"), 14),
            FeedSource::RedStoneMultiFeed(redstone_id, String::from_str(&env, "XLM"), 8),
            FeedSource::ChaosSandbox(0),
        ],
        min_quorum: 2,
        max_age_secs: 900,
        max_future_drift_secs: 60,
        max_deviation_bps: 500,
        is_chaos_sandbox: true,
        enabled: true,
    });

    // Inject +20% poisoned price on Chaos slot 0 -> $0.1392
    let judge = Address::generate(&env);
    client.set_chaos_feed(
        &judge,
        &chaos_pair,
        &0,
        &139_200_000_000_000_000,
        &1_797_499_990,
        &true,
    );

    assert_eq!(
        client.try_get_guarded_price(&chaos_pair),
        Err(Ok(OracleError::DeviationCircuitBreaker))
    );

    // Non-reverting alert recorder emits event & returns full telemetry
    let report = client.record_circuit_breaker(&chaos_pair);
    assert_eq!(report.status, GuardStatus::DeviationBreached);
    assert!(report.max_observed_deviation_bps > 500);
}

#[test]
fn survives_single_trapping_oracle_when_quorum_remains() {
    let (env, _admin, client, reflector_id, redstone_id) = setup_env();
    let failing_id = env.register(FailingOracle, ());

    let pair_id = symbol_short!("XLM_RES");
    client.configure_pair(&PairConfig {
        pair_id: pair_id.clone(),
        feeds: vec![
            &env,
            FeedSource::ReflectorSep40(failing_id, symbol_short!("XLM"), 14),
            FeedSource::ReflectorSep40(reflector_id, symbol_short!("XLM"), 14),
            FeedSource::RedStoneMultiFeed(redstone_id, String::from_str(&env, "XLM"), 8),
        ],
        min_quorum: 2,
        max_age_secs: 900,
        max_future_drift_secs: 60,
        max_deviation_bps: 500,
        is_chaos_sandbox: false,
        enabled: true,
    });

    let report = client.inspect_pair(&pair_id);
    assert_eq!(report.status, GuardStatus::Healthy);
    assert_eq!(report.valid_feed_count, 2);
    assert_eq!(
        report.observations.get(0).unwrap().status,
        FeedSampleStatus::CallFailed
    );
}
