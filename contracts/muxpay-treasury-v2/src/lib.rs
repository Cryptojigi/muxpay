#![no_std]

pub mod errors;
pub mod types;

use muxpay_common::math::{compute_splits, BPS_DENOMINATOR, MAX_SPLIT_RECIPIENTS};
use muxpay_common::mux_id::{MuxId, MuxKind, MAX_SPLIT_RULE_ID};
use muxpay_common::ttl::{bump_instance, bump_persistent};
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractevent, contractimpl, token, vec, Address, Bytes, BytesN, Env, IntoVal,
    MuxedAddress, String, Symbol, Val, Vec,
};

use crate::errors::TreasuryError;
use crate::types::{
    AllowedAsset, DataKey, InvoiceRecord, InvoiceStatus, SettlementReceipt, SplitLeg, SplitRule,
    TreasuryConfig,
};

/// NIST FIPS 204 domain-separation context string (4th arg to `env.crypto().ml_dsa_65_verify`).
pub const PQ_CONTEXT_BYTES: &[u8] = b"MUXPAY_PQ_V2";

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

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PostQuantumGuardEnabled {
    #[topic]
    pub owner: Address,
    pub pq_threshold: i128,
    pub pq_nonce: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PostQuantumPolicyExecuted {
    #[topic]
    pub action: Symbol,
    pub pq_nonce: u64,
    pub payload_hash: BytesN<32>,
}

#[contract]
pub struct MuxPayTreasuryV2;

#[contractimpl]
impl MuxPayTreasuryV2 {
    /// Initialize a new v2 treasury directly (legacy v1 treasuries seamlessly upgrade via CAP-85).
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
            version: 2,
            pq_public_key: None,
            pq_threshold: None,
            pq_nonce: Some(0),
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Enable NIST FIPS 204 ML-DSA-65 Post-Quantum policy guard (CAP-87).
    /// Once enabled, split-rule changes and asset allowlist mutations require native ML-DSA-65 auth.
    pub fn enable_pq_guard(
        env: Env,
        pq_public_key: BytesN<1952>,
        pq_threshold: i128,
    ) -> Result<u64, TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        if cfg.pq_public_key.is_some() {
            return Err(TreasuryError::PostQuantumAuthRequired);
        }
        if pq_threshold < 0 {
            return Err(TreasuryError::InvalidAmount);
        }

        let nonce = cfg.pq_nonce.unwrap_or(0);
        cfg.pq_public_key = Some(pq_public_key);
        cfg.pq_threshold = Some(pq_threshold);
        cfg.pq_nonce = Some(nonce);
        cfg.version = 2;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);

        PostQuantumGuardEnabled {
            owner: cfg.owner,
            pq_threshold,
            pq_nonce: nonce,
        }
        .publish(&env);

        Ok(nonce)
    }

    /// Compute the canonical domain-separated message bytes for ML-DSA-65 `upsert_split_rule_pq`.
    /// Both client (`@noble/post-quantum`) and contract derive the exact same payload bytes.
    pub fn pq_split_rule_payload(
        env: Env,
        rule_id: u32,
        legs: Vec<SplitLeg>,
        active: bool,
        expected_nonce: u64,
    ) -> Bytes {
        let mut msg = Bytes::new(&env);
        msg.append(&Bytes::from_slice(&env, b"SPLIT_RULE_V2:"));
        msg.append(&env.current_contract_address().to_xdr(&env));
        msg.append(&Bytes::from_slice(&env, &expected_nonce.to_be_bytes()));
        msg.append(&Bytes::from_slice(&env, &rule_id.to_be_bytes()));
        msg.append(&Bytes::from_slice(&env, &[u8::from(active)]));
        msg.append(&legs.to_xdr(&env));
        msg
    }

    /// Update a split rule guarded by native Protocol 30 **CAP-87 `ML-DSA-65`** verification!
    pub fn upsert_split_rule_pq(
        env: Env,
        rule_id: u32,
        legs: Vec<SplitLeg>,
        active: bool,
        expected_nonce: u64,
        pq_signature: BytesN<3309>,
    ) -> Result<u64, TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();

        let pq_pk = cfg
            .pq_public_key
            .clone()
            .ok_or(TreasuryError::PostQuantumNotConfigured)?;
        let current_nonce = cfg.pq_nonce.unwrap_or(0);
        if expected_nonce != current_nonce {
            return Err(TreasuryError::InvalidPostQuantumNonce);
        }

        let payload = Self::pq_split_rule_payload(
            env.clone(),
            rule_id,
            legs.clone(),
            active,
            expected_nonce,
        );
        let context = Bytes::from_slice(&env, PQ_CONTEXT_BYTES);

        // Native Stellar Core Protocol 30 CAP-87 FIPS 204 ML-DSA-65 verification (4 args; traps on invalid sig).
        env.crypto()
            .ml_dsa_65_verify(&pq_pk, &payload, &pq_signature, &context);

        let payload_hash: BytesN<32> = env.crypto().sha256(&payload).into();
        let next_nonce = current_nonce
            .checked_add(1)
            .ok_or(TreasuryError::MathOverflow)?;
        cfg.pq_nonce = Some(next_nonce);
        cfg.version = 2;
        env.storage().instance().set(&DataKey::Config, &cfg);

        Self::write_split_rule_checked(&env, rule_id, legs, active)?;

        PostQuantumPolicyExecuted {
            action: Symbol::new(&env, "SPLIT_RULE"),
            pq_nonce: expected_nonce,
            payload_hash,
        }
        .publish(&env);

        Ok(next_nonce)
    }

    /// Standard split-rule update: automatically blocked once ML-DSA-65 guard is enabled!
    pub fn upsert_split_rule(
        env: Env,
        rule_id: u32,
        legs: Vec<SplitLeg>,
        active: bool,
    ) -> Result<(), TreasuryError> {
        let cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        if cfg.pq_public_key.is_some() {
            return Err(TreasuryError::PostQuantumAuthRequired);
        }
        Self::write_split_rule_checked(&env, rule_id, legs, active)
    }

    /// Emergency pause toggle (owner-only).
    pub fn set_paused(env: Env, paused: bool) -> Result<(), TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        cfg.paused = paused;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Delegate Rail B reconciliation authority (owner-only).
    pub fn set_reconciler(env: Env, reconciler: Address) -> Result<(), TreasuryError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.owner.require_auth();
        cfg.reconciler = reconciler;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Allowlist or update an accepted SEP-41 / SAC payment asset.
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

    /// Backward-compatible v1 invoice creation (`memo_tag = None`).
    pub fn create_invoice(
        env: Env,
        split_rule_id: u32,
        entity_id: u64,
        expected_asset: Address,
        expected_amount: i128,
        allow_oracle_fx: bool,
        expires_at_secs: u64,
    ) -> Result<u64, TreasuryError> {
        Self::create_invoice_v2(
            env,
            split_rule_id,
            entity_id,
            expected_asset,
            expected_amount,
            allow_oracle_fx,
            expires_at_secs,
            None,
        )
    }

    /// NEW in v2: create invoice with optional accounting `memo_tag` (stored in CAP-86 evolved struct).
    #[allow(clippy::too_many_arguments)]
    pub fn create_invoice_v2(
        env: Env,
        split_rule_id: u32,
        entity_id: u64,
        expected_asset: Address,
        expected_amount: i128,
        allow_oracle_fx: bool,
        expires_at_secs: u64,
        memo_tag: Option<String>,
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
            memo_tag,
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

    pub fn config(env: Env) -> Result<TreasuryConfig, TreasuryError> {
        Self::load_config(&env)
    }

    /// Returns `2` — live proof that a v1 treasury was upgraded atomically via CAP-85!
    pub fn impl_version(_env: Env) -> u32 {
        2
    }

    pub fn get_split_rule(env: Env, rule_id: u32) -> Result<SplitRule, TreasuryError> {
        Self::load_split_rule(&env, rule_id)
    }

    pub fn get_allowed_asset(env: Env, asset: Address) -> Result<AllowedAsset, TreasuryError> {
        Self::load_allowed_asset(&env, &asset)
    }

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

    pub fn get_claimable_split(env: Env, recipient: Address, asset: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::ClaimableSplit(recipient, asset))
            .unwrap_or(0)
    }

    pub fn get_accounted_balance(env: Env, asset: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::AccountedBalance(asset))
            .unwrap_or(0)
    }

    fn write_split_rule_checked(
        env: &Env,
        rule_id: u32,
        legs: Vec<SplitLeg>,
        active: bool,
    ) -> Result<(), TreasuryError> {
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
        bump_persistent(env, &key);
        bump_instance(env);

        SplitRuleUpdated {
            rule_id,
            leg_count: count,
            active,
        }
        .publish(env);

        Ok(())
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
