#![no_std]

pub mod errors;
pub mod types;

#[cfg(test)]
mod tests;

use muxpay_common::math::{compute_splits, BPS_DENOMINATOR, MAX_SPLIT_RECIPIENTS};
use muxpay_common::mux_id::{MuxId, MuxKind, MAX_SPLIT_RULE_ID};
use muxpay_common::ttl::{bump_instance, bump_persistent};
use soroban_sdk::{
    contract, contractevent, contractimpl, token, vec, Address, BytesN, Env, IntoVal, MuxedAddress,
    Symbol, Val, Vec,
};

use crate::errors::TreasuryError;
use crate::types::{
    AllowedAsset, DataKey, InvoiceRecord, InvoiceStatus, SettlementReceipt, SplitLeg, SplitRule,
    TreasuryConfig,
};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitRuleUpdated {
    #[topic]
    pub rule_id: u32,
    pub leg_count: u32,
    pub active: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetAllowlistUpdated {
    #[topic]
    pub asset: Address,
    pub code: Symbol,
    pub decimals: u32,
    pub enabled: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceCreated {
    #[topic]
    pub mux_id: u64,
    pub split_rule_id: u32,
    pub expected_asset: Address,
    pub expected_amount: i128,
    pub allow_oracle_fx: bool,
    pub expires_at_secs: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MuxedSettled {
    #[topic]
    pub mux_id: u64,
    #[topic]
    pub asset: Address,
    pub settlement_seq: u64,
    pub ledger_sequence: u32,
    pub payer: Address,
    pub split_rule_id: u32,
    pub gross_amount: i128,
    pub credited_invoice_amount: i128,
    pub rail: Symbol,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitEscrowed {
    #[topic]
    pub recipient: Address,
    #[topic]
    pub asset: Address,
    pub amount: i128,
    pub mux_id: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitClaimed {
    #[topic]
    pub recipient: Address,
    #[topic]
    pub asset: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DirectDepositReconciled {
    #[topic]
    pub mux_id: u64,
    #[topic]
    pub tx_ref: BytesN<32>,
    pub asset: Address,
    pub amount: i128,
    pub surplus_amount: i128,
}

#[contract]
pub struct MuxPayTreasury;

#[contractimpl]
impl MuxPayTreasury {
    /// Initialize a merchant's isolated `MuxPayTreasury` instance (version 1).
    pub fn __constructor(
        env: Env,
        owner: Address,
        factory: Address,
        oracle_guard: Address,
        cctp_adapter: Address,
    ) -> Result<(), TreasuryError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(TreasuryError::AlreadyInitialized);
        }
        let cfg = TreasuryConfig {
            owner: owner.clone(),
            factory,
            oracle_guard,
            cctp_adapter,
            reconciler: owner,
            paused: false,
            settlement_seq: 0,
            version: 1,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Emergency circuit-breaker pause toggle (owner-only).
    pub fn set_paused(env: Env, paused: bool) -> Result<(), TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        cfg.paused = paused;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Delegate Rail B direct-deposit reconciliation authority (owner-only).
    pub fn set_reconciler(env: Env, reconciler: Address) -> Result<(), TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        cfg.reconciler = reconciler;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Create or update a split rule (`rule_id` in `0..=4095`, `1..=8` legs summing to `10_000` BPS).
    pub fn upsert_split_rule(
        env: Env,
        rule_id: u32,
        legs: Vec<SplitLeg>,
        active: bool,
    ) -> Result<(), TreasuryError> {
        let cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();

        if rule_id > u32::from(MAX_SPLIT_RULE_ID) {
            return Err(TreasuryError::InvalidSplitRule);
        }
        let count = legs.len();
        if count == 0 || count > MAX_SPLIT_RECIPIENTS {
            return Err(TreasuryError::InvalidSplitRule);
        }

        let mut sum: u32 = 0;
        for i in 0..count {
            let leg = legs.get(i).ok_or(TreasuryError::InvalidSplitRule)?;
            if leg.bps == 0 {
                return Err(TreasuryError::InvalidSplitRule);
            }
            sum = sum
                .checked_add(leg.bps)
                .ok_or(TreasuryError::InvalidSplitRule)?;
        }
        if sum != BPS_DENOMINATOR {
            return Err(TreasuryError::InvalidSplitRule);
        }

        let rule = SplitRule {
            rule_id,
            legs,
            active,
        };
        let key = DataKey::SplitRule(rule_id);
        env.storage().persistent().set(&key, &rule);
        bump_persistent(&env, &key);
        bump_instance(&env);

        SplitRuleUpdated {
            rule_id,
            leg_count: count,
            active,
        }
        .publish(&env);

        Ok(())
    }

    /// Allowlist or update an accepted SEP-41 / SAC payment asset with verified issuer metadata.
    pub fn set_allowed_asset(env: Env, asset_cfg: AllowedAsset) -> Result<(), TreasuryError> {
        let cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();

        let key = DataKey::AllowedAsset(asset_cfg.asset.clone());
        env.storage().persistent().set(&key, &asset_cfg);
        bump_persistent(&env, &key);
        bump_instance(&env);

        AssetAllowlistUpdated {
            asset: asset_cfg.asset,
            code: asset_cfg.code,
            decimals: asset_cfg.decimals,
            enabled: asset_cfg.enabled,
        }
        .publish(&env);

        Ok(())
    }

    /// Register a fixed-amount invoice tied to a bit-packed CAP-84 `MuxId` (`MuxKind::Invoice`).
    /// Note: `VirtualAccount` and `CctpRoute` addresses require ZERO pre-registration on-chain!
    pub fn create_invoice(
        env: Env,
        split_rule_id: u32,
        entity_id: u64,
        expected_asset: Address,
        expected_amount: i128,
        allow_oracle_fx: bool,
        expires_at_secs: u64,
    ) -> Result<u64, TreasuryError> {
        let cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        Self::require_not_paused(&cfg)?;

        if expected_amount <= 0 {
            return Err(TreasuryError::InvalidAmount);
        }
        let rule = Self::load_split_rule(&env, split_rule_id)?;
        if !rule.active {
            return Err(TreasuryError::SplitRuleInactive);
        }
        let asset_cfg = Self::load_allowed_asset(&env, &expected_asset)?;
        if !asset_cfg.enabled {
            return Err(TreasuryError::AssetNotAllowed);
        }

        let rule_u16 = u16::try_from(split_rule_id).map_err(|_| TreasuryError::InvalidSplitRule)?;
        let mux_id = MuxId::new(MuxKind::Invoice, rule_u16, entity_id)
            .and_then(|m| m.encode())
            .map_err(|_| TreasuryError::InvalidMuxId)?;

        let key = DataKey::Invoice(mux_id);
        if env.storage().persistent().has(&key) {
            return Err(TreasuryError::InvoiceAlreadyExists);
        }

        let record = InvoiceRecord {
            mux_id,
            split_rule_id,
            expected_asset: expected_asset.clone(),
            expected_amount,
            paid_amount: 0,
            allow_oracle_fx,
            status: InvoiceStatus::Open,
            created_ledger: env.ledger().sequence(),
            expires_at_secs,
            settled_ledger: 0,
        };

        env.storage().persistent().set(&key, &record);
        bump_persistent(&env, &key);
        bump_instance(&env);

        InvoiceCreated {
            mux_id,
            split_rule_id,
            expected_asset,
            expected_amount,
            allow_oracle_fx,
            expires_at_secs,
        }
        .publish(&env);

        Ok(mux_id)
    }

    /// Cancel an unpaid invoice (owner-only).
    pub fn cancel_invoice(env: Env, mux_id: u64) -> Result<(), TreasuryError> {
        let cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();

        let key = DataKey::Invoice(mux_id);
        let mut inv: InvoiceRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(TreasuryError::InvoiceNotFound)?;
        if inv.status != InvoiceStatus::Open {
            return Err(TreasuryError::InvoiceNotPayable);
        }
        inv.status = InvoiceStatus::Cancelled;
        env.storage().persistent().set(&key, &inv);
        bump_persistent(&env, &key);
        bump_instance(&env);
        Ok(())
    }

    /// **Rail A — Atomic `W...` Checkout & Multi-Way Split Settlement.**
    ///
    /// Accepts a Protocol 30 CAP-84 `MuxedAddress` (`W...`) targeting this treasury contract,
    /// pulls payment from `payer`, applies live `OracleGuard` FX conversion when paying an
    /// invoice in a different allowlisted currency, and fans out payouts using Push-with-Pull-Escrow.
    pub fn settle_muxed(
        env: Env,
        payer: Address,
        to_muxed: MuxedAddress,
        pay_asset: Address,
        max_amount_in: i128,
    ) -> Result<SettlementReceipt, TreasuryError> {
        payer.require_auth();
        let mut cfg = Self::load_config(&env)?;
        Self::require_not_paused(&cfg)?;

        if max_amount_in <= 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let (mux_id, decoded) = Self::validate_muxed_target(&env, &to_muxed)?;
        let pay_asset_cfg = Self::load_allowed_asset(&env, &pay_asset)?;
        if !pay_asset_cfg.enabled {
            return Err(TreasuryError::AssetNotAllowed);
        }

        let rule = Self::load_split_rule(&env, decoded.split_rule_id)?;
        if !rule.active {
            return Err(TreasuryError::SplitRuleInactive);
        }

        let (actual_pull, credited_invoice_amount) = match decoded.kind {
            MuxKind::Invoice => {
                let key = DataKey::Invoice(mux_id);
                let mut inv: InvoiceRecord = env
                    .storage()
                    .persistent()
                    .get(&key)
                    .ok_or(TreasuryError::InvoiceNotFound)?;
                Self::assert_invoice_payable(&env, &inv)?;

                let remaining = inv
                    .expected_amount
                    .checked_sub(inv.paid_amount)
                    .ok_or(TreasuryError::MathOverflow)?;
                if remaining <= 0 {
                    return Err(TreasuryError::InvoiceNotPayable);
                }

                let required_pay = if pay_asset == inv.expected_asset {
                    remaining
                } else {
                    if !inv.allow_oracle_fx {
                        return Err(TreasuryError::OracleFxNotAllowed);
                    }
                    let exp_cfg = Self::load_allowed_asset(&env, &inv.expected_asset)?;
                    let pair_id = pay_asset_cfg
                        .oracle_pair_id
                        .clone()
                        .ok_or(TreasuryError::OracleFxNotAllowed)?;
                    Self::quote_via_oracle_guard(
                        &env,
                        &cfg.oracle_guard,
                        &pair_id,
                        remaining,
                        exp_cfg.decimals,
                        pay_asset_cfg.decimals,
                    )?
                };

                if required_pay > max_amount_in {
                    return Err(TreasuryError::SlippageExceeded);
                }

                inv.paid_amount = inv
                    .paid_amount
                    .checked_add(remaining)
                    .ok_or(TreasuryError::MathOverflow)?;
                inv.status = InvoiceStatus::Paid;
                inv.settled_ledger = env.ledger().sequence();
                env.storage().persistent().set(&key, &inv);
                bump_persistent(&env, &key);

                (required_pay, remaining)
            }
            MuxKind::VirtualAccount | MuxKind::EscrowBucket | MuxKind::CctpRoute => {
                (max_amount_in, max_amount_in)
            }
        };

        // Pull funds from payer into treasury contract
        let sac = token::Client::new(&env, &pay_asset);
        sac.transfer(&payer, env.current_contract_address(), &actual_pull);

        let escrowed_legs = Self::distribute_splits(&env, mux_id, &pay_asset, actual_pull, &rule)?;

        cfg.settlement_seq = cfg
            .settlement_seq
            .checked_add(1)
            .ok_or(TreasuryError::MathOverflow)?;
        let seq = cfg.settlement_seq;
        let ledger_seq = env.ledger().sequence();
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);

        MuxedSettled {
            mux_id,
            asset: pay_asset.clone(),
            settlement_seq: seq,
            ledger_sequence: ledger_seq,
            payer,
            split_rule_id: decoded.split_rule_id,
            gross_amount: actual_pull,
            credited_invoice_amount,
            rail: Symbol::new(&env, "ATOMIC"),
        }
        .publish(&env);

        Ok(SettlementReceipt {
            settlement_seq: seq,
            ledger_sequence: ledger_seq,
            mux_id,
            split_rule_id: decoded.split_rule_id,
            asset: pay_asset,
            gross_amount: actual_pull,
            credited_invoice_amount,
            escrowed_legs,
        })
    }

    /// **Rail A-CCTP — 1-Tx Cross-Chain Settlement Invoked by `MuxPayCctpAdapter`.**
    ///
    /// Uses a strict pull pattern (`cctp_adapter.require_auth()` + `sac.transfer(adapter -> self)`).
    pub fn settle_from_cctp(
        env: Env,
        to_muxed: MuxedAddress,
        asset: Address,
        amount: i128,
    ) -> Result<SettlementReceipt, TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.cctp_adapter.require_auth();
        Self::require_not_paused(&cfg)?;

        if amount <= 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let (mux_id, decoded) = Self::validate_muxed_target(&env, &to_muxed)?;
        let asset_cfg = Self::load_allowed_asset(&env, &asset)?;
        if !asset_cfg.enabled {
            return Err(TreasuryError::AssetNotAllowed);
        }
        let rule = Self::load_split_rule(&env, decoded.split_rule_id)?;
        if !rule.active {
            return Err(TreasuryError::SplitRuleInactive);
        }

        let credited_invoice_amount = match decoded.kind {
            MuxKind::Invoice => Self::apply_incoming_to_invoice(&env, mux_id, &asset, amount)?,
            MuxKind::VirtualAccount | MuxKind::EscrowBucket | MuxKind::CctpRoute => amount,
        };

        let sac = token::Client::new(&env, &asset);
        sac.transfer(&cfg.cctp_adapter, env.current_contract_address(), &amount);

        let escrowed_legs = Self::distribute_splits(&env, mux_id, &asset, amount, &rule)?;

        cfg.settlement_seq = cfg
            .settlement_seq
            .checked_add(1)
            .ok_or(TreasuryError::MathOverflow)?;
        let seq = cfg.settlement_seq;
        let ledger_seq = env.ledger().sequence();
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);

        MuxedSettled {
            mux_id,
            asset: asset.clone(),
            settlement_seq: seq,
            ledger_sequence: ledger_seq,
            payer: cfg.cctp_adapter.clone(),
            split_rule_id: decoded.split_rule_id,
            gross_amount: amount,
            credited_invoice_amount,
            rail: Symbol::new(&env, "CCTP"),
        }
        .publish(&env);

        Ok(SettlementReceipt {
            settlement_seq: seq,
            ledger_sequence: ledger_seq,
            mux_id,
            split_rule_id: decoded.split_rule_id,
            asset,
            gross_amount: amount,
            credited_invoice_amount,
            escrowed_legs,
        })
    }

    /// **Rail B — Solvency-Guarded Reconciliation for Raw Wallet-to-`W...` SAC Transfers.**
    ///
    /// When a user transfers USDC/XLM directly to a `W...` address from Varial/MetaMask/CLI,
    /// the merchant or authorized reconciler calls this entry point with the observed `tx_ref`
    /// and `mux_id`. Mathematical solvency (`amount <= live_balance - accounted_reserve`) and
    /// replay protection (`DirectDepositClaimed(tx_ref)`) are strictly enforced on-chain.
    pub fn reconcile_direct_deposit(
        env: Env,
        caller: Address,
        tx_ref: BytesN<32>,
        to_muxed: MuxedAddress,
        asset: Address,
        amount: i128,
    ) -> Result<SettlementReceipt, TreasuryError> {
        caller.require_auth();
        let mut cfg = Self::load_config(&env)?;
        if caller != cfg.owner && caller != cfg.reconciler {
            return Err(TreasuryError::Unauthorized);
        }
        Self::require_not_paused(&cfg)?;

        if amount <= 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let claim_key = DataKey::DirectDepositClaimed(tx_ref.clone());
        if env.storage().persistent().has(&claim_key) {
            return Err(TreasuryError::DepositAlreadyClaimed);
        }

        let (mux_id, decoded) = Self::validate_muxed_target(&env, &to_muxed)?;
        let asset_cfg = Self::load_allowed_asset(&env, &asset)?;
        if !asset_cfg.enabled {
            return Err(TreasuryError::AssetNotAllowed);
        }
        let rule = Self::load_split_rule(&env, decoded.split_rule_id)?;
        if !rule.active {
            return Err(TreasuryError::SplitRuleInactive);
        }

        // Strict on-chain solvency guard: never touch already-escrowed balances.
        let sac = token::Client::new(&env, &asset);
        let live_balance = sac.balance(&env.current_contract_address());
        let accounted: i128 = env
            .storage()
            .persistent()
            .get(&DataKey::AccountedBalance(asset.clone()))
            .unwrap_or(0);
        let unallocated = live_balance
            .checked_sub(accounted)
            .ok_or(TreasuryError::InsufficientUnallocatedBalance)?;
        if amount > unallocated {
            return Err(TreasuryError::InsufficientUnallocatedBalance);
        }

        let (credited_invoice_amount, surplus_amount) = match decoded.kind {
            MuxKind::Invoice => {
                let credited = Self::apply_incoming_to_invoice(&env, mux_id, &asset, amount)?;
                let surplus = amount
                    .checked_sub(credited)
                    .ok_or(TreasuryError::MathOverflow)?;
                (credited, surplus)
            }
            MuxKind::VirtualAccount | MuxKind::EscrowBucket | MuxKind::CctpRoute => (amount, 0),
        };

        env.storage().persistent().set(&claim_key, &true);
        bump_persistent(&env, &claim_key);

        let escrowed_legs = Self::distribute_splits(&env, mux_id, &asset, amount, &rule)?;

        cfg.settlement_seq = cfg
            .settlement_seq
            .checked_add(1)
            .ok_or(TreasuryError::MathOverflow)?;
        let seq = cfg.settlement_seq;
        let ledger_seq = env.ledger().sequence();
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);

        DirectDepositReconciled {
            mux_id,
            tx_ref,
            asset: asset.clone(),
            amount,
            surplus_amount,
        }
        .publish(&env);

        MuxedSettled {
            mux_id,
            asset: asset.clone(),
            settlement_seq: seq,
            ledger_sequence: ledger_seq,
            payer: caller,
            split_rule_id: decoded.split_rule_id,
            gross_amount: amount,
            credited_invoice_amount,
            rail: Symbol::new(&env, "DIRECT"),
        }
        .publish(&env);

        Ok(SettlementReceipt {
            settlement_seq: seq,
            ledger_sequence: ledger_seq,
            mux_id,
            split_rule_id: decoded.split_rule_id,
            asset,
            gross_amount: amount,
            credited_invoice_amount,
            escrowed_legs,
        })
    }

    /// Pull-claim fallback for any split recipient whose push transfer was escrowed
    /// (e.g., due to a missing trustline or temporary freeze).
    pub fn claim_escrowed_split(
        env: Env,
        recipient: Address,
        asset: Address,
    ) -> Result<i128, TreasuryError> {
        recipient.require_auth();
        let cfg = Self::load_config(&env)?;
        Self::require_not_paused(&cfg)?;

        let split_key = DataKey::ClaimableSplit(recipient.clone(), asset.clone());
        let amount: i128 = env.storage().persistent().get(&split_key).unwrap_or(0);
        if amount <= 0 {
            return Err(TreasuryError::NothingToClaim);
        }

        // Effects before interaction (reentrancy-safe).
        env.storage().persistent().set(&split_key, &0i128);
        bump_persistent(&env, &split_key);

        let acct_key = DataKey::AccountedBalance(asset.clone());
        let accounted: i128 = env.storage().persistent().get(&acct_key).unwrap_or(0);
        let new_accounted = accounted
            .checked_sub(amount)
            .ok_or(TreasuryError::MathOverflow)?;
        env.storage().persistent().set(&acct_key, &new_accounted);
        bump_persistent(&env, &acct_key);
        bump_instance(&env);

        let sac = token::Client::new(&env, &asset);
        sac.transfer(&env.current_contract_address(), &recipient, &amount);

        SplitClaimed {
            recipient,
            asset,
            amount,
        }
        .publish(&env);

        Ok(amount)
    }

    /// Read current treasury configuration.
    pub fn config(env: Env) -> Result<TreasuryConfig, TreasuryError> {
        Self::load_config(&env)
    }

    /// Read contract implementation version (`1` in v1, `2` in v2).
    pub fn impl_version(_env: Env) -> u32 {
        1
    }

    /// Read a split rule by ID.
    pub fn get_split_rule(env: Env, rule_id: u32) -> Result<SplitRule, TreasuryError> {
        Self::load_split_rule(&env, rule_id)
    }

    /// Read an allowlisted asset by contract address.
    pub fn get_allowed_asset(env: Env, asset: Address) -> Result<AllowedAsset, TreasuryError> {
        Self::load_allowed_asset(&env, &asset)
    }

    /// Read an invoice by `mux_id`.
    pub fn get_invoice(env: Env, mux_id: u64) -> Result<InvoiceRecord, TreasuryError> {
        let key = DataKey::Invoice(mux_id);
        let inv: InvoiceRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(TreasuryError::InvoiceNotFound)?;
        bump_persistent(&env, &key);
        Ok(inv)
    }

    /// Read escrowed balance claimable by `(recipient, asset)`.
    pub fn get_claimable_split(env: Env, recipient: Address, asset: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::ClaimableSplit(recipient, asset))
            .unwrap_or(0)
    }

    /// Read total accounted escrow reserve for `asset`.
    pub fn get_accounted_balance(env: Env, asset: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::AccountedBalance(asset))
            .unwrap_or(0)
    }

    fn load_config(env: &Env) -> Result<TreasuryConfig, TreasuryError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(TreasuryError::NotInitialized)
    }

    fn require_not_paused(cfg: &TreasuryConfig) -> Result<(), TreasuryError> {
        if cfg.paused {
            return Err(TreasuryError::ContractPaused);
        }
        Ok(())
    }

    fn load_split_rule(env: &Env, rule_id: u32) -> Result<SplitRule, TreasuryError> {
        let key = DataKey::SplitRule(rule_id);
        let rule: SplitRule = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(TreasuryError::SplitRuleNotFound)?;
        bump_persistent(env, &key);
        Ok(rule)
    }

    fn load_allowed_asset(env: &Env, asset: &Address) -> Result<AllowedAsset, TreasuryError> {
        let key = DataKey::AllowedAsset(asset.clone());
        let cfg: AllowedAsset = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(TreasuryError::AssetNotAllowed)?;
        bump_persistent(env, &key);
        Ok(cfg)
    }

    fn validate_muxed_target(
        env: &Env,
        to_muxed: &MuxedAddress,
    ) -> Result<(u64, MuxId), TreasuryError> {
        if to_muxed.address() != env.current_contract_address() {
            return Err(TreasuryError::InvalidMuxTarget);
        }
        let raw_id = to_muxed.id().ok_or(TreasuryError::MissingMuxId)?;
        let decoded = MuxId::decode(raw_id).map_err(|_| TreasuryError::InvalidMuxId)?;
        Ok((raw_id, decoded))
    }

    fn assert_invoice_payable(env: &Env, inv: &InvoiceRecord) -> Result<(), TreasuryError> {
        if inv.status != InvoiceStatus::Open && inv.status != InvoiceStatus::PartiallyPaid {
            return Err(TreasuryError::InvoiceNotPayable);
        }
        if inv.expires_at_secs != 0 && env.ledger().timestamp() > inv.expires_at_secs {
            return Err(TreasuryError::InvoiceExpired);
        }
        Ok(())
    }

    /// Apply an incoming deposit (Rail B or CCTP) to a registered invoice, supporting
    /// partial payments (`PartiallyPaid`) and deterministic cap at `expected_amount`.
    fn apply_incoming_to_invoice(
        env: &Env,
        mux_id: u64,
        asset: &Address,
        amount: i128,
    ) -> Result<i128, TreasuryError> {
        let key = DataKey::Invoice(mux_id);
        let mut inv: InvoiceRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(TreasuryError::InvoiceNotFound)?;
        Self::assert_invoice_payable(env, &inv)?;
        if *asset != inv.expected_asset {
            return Err(TreasuryError::AssetNotAllowed);
        }

        let remaining = inv
            .expected_amount
            .checked_sub(inv.paid_amount)
            .ok_or(TreasuryError::MathOverflow)?;
        let credit = if amount >= remaining { remaining } else { amount };

        inv.paid_amount = inv
            .paid_amount
            .checked_add(credit)
            .ok_or(TreasuryError::MathOverflow)?;
        if inv.paid_amount >= inv.expected_amount {
            inv.status = InvoiceStatus::Paid;
            inv.settled_ledger = env.ledger().sequence();
        } else {
            inv.status = InvoiceStatus::PartiallyPaid;
        }
        env.storage().persistent().set(&key, &inv);
        bump_persistent(env, &key);
        Ok(credit)
    }

    fn quote_via_oracle_guard(
        env: &Env,
        oracle_guard: &Address,
        pair_id: &Symbol,
        target_usd_amount: i128,
        usd_decimals: u32,
        pay_asset_decimals: u32,
    ) -> Result<i128, TreasuryError> {
        let args: Vec<Val> = vec![
            env,
            pair_id.clone().into_val(env),
            target_usd_amount.into_val(env),
            usd_decimals.into_val(env),
            pay_asset_decimals.into_val(env),
        ];
        let res = env.try_invoke_contract::<i128, soroban_sdk::Error>(
            oracle_guard,
            &Symbol::new(env, "quote_settlement"),
            args,
        );
        match res {
            Ok(Ok(quoted)) if quoted > 0 => Ok(quoted),
            _ => Err(TreasuryError::OracleQuoteFailed),
        }
    }

    /// Execute Push-with-Pull-Escrow fan-out so a single failing recipient (e.g., missing trustline)
    /// can NEVER DoS a customer's payment or cross-chain CCTP settlement.
    fn distribute_splits(
        env: &Env,
        mux_id: u64,
        asset: &Address,
        gross_amount: i128,
        rule: &SplitRule,
    ) -> Result<u32, TreasuryError> {
        let mut weights: Vec<u32> = Vec::new(env);
        let count = rule.legs.len();
        for i in 0..count {
            let leg = rule.legs.get(i).ok_or(TreasuryError::InvalidSplitRule)?;
            weights.push_back(leg.bps);
        }

        let payouts = compute_splits(env, gross_amount, &weights)
            .map_err(|_| TreasuryError::MathOverflow)?;

        let sac = token::Client::new(env, asset);
        let self_addr = env.current_contract_address();
        let mut escrowed_count: u32 = 0;

        for i in 0..count {
            let leg = rule.legs.get(i).ok_or(TreasuryError::InvalidSplitRule)?;
            let share = payouts.get(i).ok_or(TreasuryError::MathOverflow)?;
            if share <= 0 {
                continue;
            }

            let push_res = sac.try_transfer(&self_addr, &leg.recipient, &share);
            if push_res.is_err() {
                // Fallback to pull-escrow + bump accounted reserve
                let split_key = DataKey::ClaimableSplit(leg.recipient.clone(), asset.clone());
                let prev: i128 = env.storage().persistent().get(&split_key).unwrap_or(0);
                let next = prev
                    .checked_add(share)
                    .ok_or(TreasuryError::MathOverflow)?;
                env.storage().persistent().set(&split_key, &next);
                bump_persistent(env, &split_key);

                let acct_key = DataKey::AccountedBalance(asset.clone());
                let prev_acct: i128 = env.storage().persistent().get(&acct_key).unwrap_or(0);
                let next_acct = prev_acct
                    .checked_add(share)
                    .ok_or(TreasuryError::MathOverflow)?;
                env.storage().persistent().set(&acct_key, &next_acct);
                bump_persistent(env, &acct_key);

                escrowed_count = escrowed_count
                    .checked_add(1)
                    .ok_or(TreasuryError::MathOverflow)?;

                SplitEscrowed {
                    recipient: leg.recipient,
                    asset: asset.clone(),
                    amount: share,
                    mux_id,
                }
                .publish(env);
            }
        }

        Ok(escrowed_count)
    }
}
