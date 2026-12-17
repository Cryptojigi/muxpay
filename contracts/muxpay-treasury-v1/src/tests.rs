#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use muxpay_common::mux_id::{MuxId, MuxKind};
use muxpay_common::strkey::mux_contract_strkey;
use oracle_guard::adapters::{RedStonePriceData, Sep40Asset, Sep40PriceData};
use oracle_guard::types::{FeedSource, PairConfig};
use oracle_guard::{OracleGuard, OracleGuardClient};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger as _},
    token, vec, Address, Bytes, BytesN, Env, MuxedAddress, String, U256,
};

use crate::errors::TreasuryError;
use crate::types::{AllowedAsset, InvoiceStatus, SplitLeg};
use crate::{MuxPayTreasury, MuxPayTreasuryClient};

#[contract]
pub struct TestReflector;

#[contractimpl]
impl TestReflector {
    pub fn lastprice(_env: Env, _asset: Sep40Asset) -> Option<Sep40PriceData> {
        Some(Sep40PriceData {
            price: 12_000_000_000_000, // $0.12 (14 dec)
            timestamp: 1_797_499_950,
        })
    }
}

#[contract]
pub struct TestRedStone;

#[contractimpl]
impl TestRedStone {
    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePriceData {
        RedStonePriceData {
            package_timestamp: 1_797_499_950_000, // ms!
            price: U256::from_u128(&env, 12_000_000), // $0.12 (8 dec)
            write_timestamp: 1_797_499_950_000,
        }
    }
}

/// Token contract that rejects transfers to a configured "frozen/no-trustline" address
/// to prove Push-with-Pull-Escrow protects customer settlement from recipient DoS.
#[contract]
pub struct SelectiveFailToken;

#[contractimpl]
impl SelectiveFailToken {
    pub fn init(env: Env, blocked_recipient: Address) {
        env.storage()
            .instance()
            .set(&symbol_short!("BLK"), &blocked_recipient);
    }

    pub fn set_blocked(env: Env, blocked: bool) {
        env.storage().instance().set(&symbol_short!("ON"), &blocked);
    }

    pub fn mint(env: Env, to: Address, amount: i128) {
        let cur: i128 = env.storage().persistent().get(&to).unwrap_or(0);
        env.storage().persistent().set(&to, &(cur + amount));
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage().persistent().get(&id).unwrap_or(0)
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let blocked_on: bool = env.storage().instance().get(&symbol_short!("ON")).unwrap_or(true);
        let blk: Address = env.storage().instance().get(&symbol_short!("BLK")).unwrap();
        if blocked_on && to == blk {
            panic!("recipient missing trustline or frozen");
        }
        let from_bal: i128 = env.storage().persistent().get(&from).unwrap_or(0);
        assert!(from_bal >= amount, "insufficient balance");
        env.storage().persistent().set(&from, &(from_bal - amount));
        let to_bal: i128 = env.storage().persistent().get(&to).unwrap_or(0);
        env.storage().persistent().set(&to, &(to_bal + amount));
    }
}

fn make_muxed_address(env: &Env, contract: &Address, mux_id: u64) -> MuxedAddress {
    let c_str = contract.to_string();
    let mut c_buf = [0u8; 56];
    c_str.copy_into_slice(&mut c_buf);
    let w_bytes = mux_contract_strkey(&c_buf, mux_id).unwrap();
    MuxedAddress::from_string_bytes(&Bytes::from_slice(env, &w_bytes))
}

fn setup_treasury() -> (
    Env,
    Address,
    Address,
    Address,
    Address,
    Address,
    MuxPayTreasuryClient<'static>,
    Address,
    Address,
) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_797_500_000);
    env.ledger().set_sequence_number(500_000);

    let owner = Address::generate(&env);
    let factory = Address::generate(&env);
    let cctp_adapter = Address::generate(&env);
    let admin = Address::generate(&env);

    // Setup OracleGuard with live-shaped Reflector + RedStone mocks
    let oracle_id = env.register(OracleGuard, (&admin,));
    let oracle = OracleGuardClient::new(&env, &oracle_id);
    let refl = env.register(TestReflector, ());
    let reds = env.register(TestRedStone, ());
    oracle.configure_pair(&PairConfig {
        pair_id: symbol_short!("XLM_USD"),
        feeds: vec![
            &env,
            FeedSource::ReflectorSep40(refl, symbol_short!("XLM"), 14),
            FeedSource::RedStoneMultiFeed(reds, String::from_str(&env, "XLM"), 8),
        ],
        min_quorum: 2,
        max_age_secs: 900,
        max_future_drift_secs: 60,
        max_deviation_bps: 500,
        is_chaos_sandbox: false,
        enabled: true,
    });

    // Setup Testnet-style USDC and XLM SACs
    let usdc_admin = Address::generate(&env);
    let usdc_sac = env.register_stellar_asset_contract_v2(usdc_admin.clone());
    let usdc_id = usdc_sac.address();

    let xlm_admin = Address::generate(&env);
    let xlm_sac = env.register_stellar_asset_contract_v2(xlm_admin.clone());
    let xlm_id = xlm_sac.address();

    let treasury_id = env.register(
        MuxPayTreasury,
        (&owner, &factory, &oracle_id, &cctp_adapter),
    );
    let treasury = MuxPayTreasuryClient::new(&env, &treasury_id);

    // Allowlist USDC & XLM
    treasury.set_allowed_asset(&AllowedAsset {
        asset: usdc_id.clone(),
        code: symbol_short!("USDC"),
        issuer_hash: BytesN::from_array(&env, &[1u8; 32]),
        decimals: 7,
        oracle_pair_id: None,
        allow_clawback: false,
        enabled: true,
    });
    treasury.set_allowed_asset(&AllowedAsset {
        asset: xlm_id.clone(),
        code: symbol_short!("XLM"),
        issuer_hash: BytesN::from_array(&env, &[0u8; 32]),
        decimals: 7,
        oracle_pair_id: Some(symbol_short!("XLM_USD")),
        allow_clawback: false,
        enabled: true,
    });

    let merchant_wallet = Address::generate(&env);
    let tax_wallet = Address::generate(&env);
    let fee_wallet = Address::generate(&env);

    // Rule 1: 85% merchant / 10% tax / 5% platform fee
    treasury.upsert_split_rule(
        &1,
        &vec![
            &env,
            SplitLeg {
                recipient: merchant_wallet.clone(),
                bps: 8500,
            },
            SplitLeg {
                recipient: tax_wallet.clone(),
                bps: 1000,
            },
            SplitLeg {
                recipient: fee_wallet.clone(),
                bps: 500,
            },
        ],
        &true,
    );

    (
        env,
        owner,
        cctp_adapter,
        merchant_wallet,
        tax_wallet,
        fee_wallet,
        treasury,
        usdc_id,
        xlm_id,
    )
}

#[test]
fn rail_a_atomic_invoice_settlement_and_oracle_fx() {
    let (env, _owner, _cctp, merchant, tax, fee, treasury, usdc_id, xlm_id) = setup_treasury();
    let payer = Address::generate(&env);

    // Create $12.00 USDC invoice (7 dec = 120_000_000) allowing XLM FX settlement
    let mux_id = treasury.create_invoice(&1, &1042, &usdc_id, &120_000_000, &true, &0);
    let w_addr = make_muxed_address(&env, &treasury.address, mux_id);

    // Mint 200 XLM to payer; at $0.12/XLM, $12.00 == exactly 100.0000000 XLM (1_000_000_000 stroops)
    token::StellarAssetClient::new(&env, &xlm_id).mint(&payer, &2_000_000_000);

    let receipt = treasury.settle_muxed(&payer, &w_addr, &xlm_id, &1_050_000_000);
    assert_eq!(receipt.gross_amount, 1_000_000_000);
    assert_eq!(receipt.credited_invoice_amount, 120_000_000);
    assert_eq!(receipt.escrowed_legs, 0);

    let xlm_client = token::Client::new(&env, &xlm_id);
    assert_eq!(xlm_client.balance(&merchant), 850_000_000);
    assert_eq!(xlm_client.balance(&tax), 100_000_000);
    assert_eq!(xlm_client.balance(&fee), 50_000_000);
    assert_eq!(treasury.get_invoice(&mux_id).status, InvoiceStatus::Paid);
}

#[test]
fn rail_a_zero_gas_virtual_account_requires_no_preregistration() {
    let (env, _owner, _cctp, merchant, tax, fee, treasury, usdc_id, _xlm_id) = setup_treasury();
    let payer = Address::generate(&env);
    token::StellarAssetClient::new(&env, &usdc_id).mint(&payer, &500_000_000);

    // Entity #999999 was NEVER registered on-chain; bit-packed MuxId routes it to SplitRule #1!
    let mux_id = MuxId::new(MuxKind::VirtualAccount, 1, 999_999)
        .unwrap()
        .encode()
        .unwrap();
    let w_addr = make_muxed_address(&env, &treasury.address, mux_id);

    let receipt = treasury.settle_muxed(&payer, &w_addr, &usdc_id, &100_000_000);
    assert_eq!(receipt.gross_amount, 100_000_000);

    let usdc = token::Client::new(&env, &usdc_id);
    assert_eq!(usdc.balance(&merchant), 85_000_000);
    assert_eq!(usdc.balance(&tax), 10_000_000);
    assert_eq!(usdc.balance(&fee), 5_000_000);
}

#[test]
fn rail_b_direct_deposit_supports_partial_overpay_solvency_and_replay_guard() {
    let (env, owner, _cctp, merchant, tax, fee, treasury, usdc_id, _xlm_id) = setup_treasury();
    let mux_id = treasury.create_invoice(&1, &77, &usdc_id, &100_000_000, &false, &0);
    let w_addr = make_muxed_address(&env, &treasury.address, mux_id);

    // Customer sends raw SAC transfer of 40 USDC directly to treasury contract
    token::StellarAssetClient::new(&env, &usdc_id).mint(&treasury.address, &40_000_000);

    let tx_ref_1 = BytesN::from_array(&env, &[0xAAu8; 32]);
    let r1 = treasury.reconcile_direct_deposit(&owner, &tx_ref_1, &w_addr, &usdc_id, &40_000_000);
    assert_eq!(r1.credited_invoice_amount, 40_000_000);
    assert_eq!(
        treasury.get_invoice(&mux_id).status,
        InvoiceStatus::PartiallyPaid
    );

    // Replay MUST fail
    assert_eq!(
        treasury.try_reconcile_direct_deposit(&owner, &tx_ref_1, &w_addr, &usdc_id, &40_000_000),
        Err(Ok(TreasuryError::DepositAlreadyClaimed))
    );

    // Claiming unbacked funds MUST fail solvency check
    let tx_ref_bad = BytesN::from_array(&env, &[0xBBu8; 32]);
    assert_eq!(
        treasury.try_reconcile_direct_deposit(&owner, &tx_ref_bad, &w_addr, &usdc_id, &1),
        Err(Ok(TreasuryError::InsufficientUnallocatedBalance))
    );

    // Customer sends remaining 60 USDC + 10 USDC surplus (70 USDC total)
    token::StellarAssetClient::new(&env, &usdc_id).mint(&treasury.address, &70_000_000);
    let tx_ref_2 = BytesN::from_array(&env, &[0xCCu8; 32]);
    let r2 = treasury.reconcile_direct_deposit(&owner, &tx_ref_2, &w_addr, &usdc_id, &70_000_000);
    assert_eq!(r2.credited_invoice_amount, 60_000_000);
    assert_eq!(treasury.get_invoice(&mux_id).status, InvoiceStatus::Paid);

    // All 110 USDC cleanly split (85 / 10 / 5)
    let usdc = token::Client::new(&env, &usdc_id);
    assert_eq!(usdc.balance(&merchant), 93_500_000);
    assert_eq!(usdc.balance(&tax), 11_000_000);
    assert_eq!(usdc.balance(&fee), 5_500_000);
}

#[test]
fn push_with_pull_escrow_survives_broken_split_recipient_and_protects_solvency() {
    let (env, owner, _cctp, merchant, tax, fee, treasury, _usdc_id, _xlm_id) = setup_treasury();

    let tok_id = env.register(SelectiveFailToken, ());
    let tok = SelectiveFailTokenClient::new(&env, &tok_id);
    tok.init(&tax); // tax wallet has no trustline / rejects transfers!

    treasury.set_allowed_asset(&AllowedAsset {
        asset: tok_id.clone(),
        code: symbol_short!("TUSD"),
        issuer_hash: BytesN::from_array(&env, &[9u8; 32]),
        decimals: 7,
        oracle_pair_id: None,
        allow_clawback: false,
        enabled: true,
    });

    let payer = Address::generate(&env);
    tok.mint(&payer, &100_000_000);

    let mux_id = MuxId::new(MuxKind::VirtualAccount, 1, 55)
        .unwrap()
        .encode()
        .unwrap();
    let w_addr = make_muxed_address(&env, &treasury.address, mux_id);

    // Settlement MUST SUCCEED even though `tax` transfer panics!
    let receipt = treasury.settle_muxed(&payer, &w_addr, &tok_id, &100_000_000);
    assert_eq!(receipt.escrowed_legs, 1);
    assert_eq!(tok.balance(&merchant), 85_000_000);
    assert_eq!(tok.balance(&fee), 5_000_000);
    assert_eq!(tok.balance(&tax), 0);
    assert_eq!(treasury.get_claimable_split(&tax, &tok_id), 10_000_000);
    assert_eq!(treasury.get_accounted_balance(&tok_id), 10_000_000);

    // CRITICAL: Rail B reconciliation MUST NOT steal the escrowed 10M balance!
    let tx_ref = BytesN::from_array(&env, &[0xDDu8; 32]);
    assert_eq!(
        treasury.try_reconcile_direct_deposit(&owner, &tx_ref, &w_addr, &tok_id, &10_000_000),
        Err(Ok(TreasuryError::InsufficientUnallocatedBalance))
    );

    // Tax wallet opens trustline -> claims its 10M cleanly!
    tok.set_blocked(&false);
    let claimed = treasury.claim_escrowed_split(&tax, &tok_id);
    assert_eq!(claimed, 10_000_000);
    assert_eq!(tok.balance(&tax), 10_000_000);
    assert_eq!(treasury.get_claimable_split(&tax, &tok_id), 0);
    assert_eq!(treasury.get_accounted_balance(&tok_id), 0);
}
