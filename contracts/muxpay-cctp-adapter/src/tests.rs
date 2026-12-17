#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use muxpay_common::mux_id::{MuxId, MuxKind};
use muxpay_common::strkey::{decode_contract_strkey, mux_contract_strkey};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::Address as _,
    token, Address, Bytes, Env, MuxedAddress,
};

use crate::{
    parse_and_validate_cctp_bytes, CctpError, MuxPayCctpAdapter, MuxPayCctpAdapterClient,
    CCTP_BURN_MESSAGE_VERSION, CCTP_MESSAGE_VERSION, HOOK_MAGIC, MIN_CCTP_MESSAGE_LEN,
    OFFSET_BURN_VERSION, OFFSET_DEST_DOMAIN, OFFSET_HOOK_DATA, OFFSET_MINT_RECIPIENT,
    OFFSET_MSG_RECIPIENT, OFFSET_SOURCE_DOMAIN, STELLAR_CCTP_DOMAIN,
};

#[contract]
pub struct MockFactory;

#[contractimpl]
impl MockFactory {
    pub fn set_registered(env: Env, treasury: Address, ok: bool) {
        env.storage().persistent().set(&treasury, &ok);
    }

    pub fn is_registered_treasury(env: Env, treasury: Address) -> bool {
        env.storage().persistent().get(&treasury).unwrap_or(false)
    }
}

#[contract]
pub struct MockMessageTransmitter;

#[contractimpl]
impl MockMessageTransmitter {
    pub fn configure(env: Env, usdc: Address, mint_amount: i128) {
        env.storage().instance().set(&symbol_short!("U"), &usdc);
        env.storage()
            .instance()
            .set(&symbol_short!("A"), &mint_amount);
    }

    pub fn receive_message(
        env: Env,
        caller: Address,
        _message: Bytes,
        _attestation: Bytes,
    ) -> bool {
        caller.require_auth();
        let usdc: Address = env.storage().instance().get(&symbol_short!("U")).unwrap();
        let amt: i128 = env.storage().instance().get(&symbol_short!("A")).unwrap();
        token::StellarAssetClient::new(&env, &usdc).mint(&caller, &amt);
        true
    }
}

#[contract]
pub struct MockTreasuryReceiver;

#[contractimpl]
impl MockTreasuryReceiver {
    pub fn settle_from_cctp(
        env: Env,
        to_muxed: MuxedAddress,
        asset: Address,
        amount: i128,
    ) -> i128 {
        assert_eq!(to_muxed.address(), env.current_contract_address());
        let adapter: Address = env.storage().instance().get(&symbol_short!("ADP")).unwrap();
        adapter.require_auth();
        // Pull minted USDC from adapter using the adapter's explicit `authorize_as_current_contract`!
        let sac = token::Client::new(&env, &asset);
        sac.transfer(&adapter, env.current_contract_address(), &amount);
        env.storage().instance().set(&symbol_short!("GOT"), &amount);
        amount
    }

    pub fn set_adapter(env: Env, adapter: Address) {
        env.storage().instance().set(&symbol_short!("ADP"), &adapter);
    }

    pub fn got(env: Env) -> i128 {
        env.storage().instance().get(&symbol_short!("GOT")).unwrap_or(0)
    }
}

fn addr_hash(addr: &Address) -> [u8; 32] {
    let s = addr.to_string();
    let mut buf = [0u8; 56];
    s.copy_into_slice(&mut buf);
    decode_contract_strkey(&buf).unwrap()
}

fn build_valid_cctp_v2_message(
    source_domain: u32,
    tmm_hash: &[u8; 32],
    mint_recipient_hash: &[u8; 32],
    w_strkey: &[u8; 69],
) -> [u8; MIN_CCTP_MESSAGE_LEN as usize] {
    let mut raw = [0u8; MIN_CCTP_MESSAGE_LEN as usize];
    raw[0..4].copy_from_slice(&CCTP_MESSAGE_VERSION.to_be_bytes());
    raw[OFFSET_SOURCE_DOMAIN as usize..OFFSET_SOURCE_DOMAIN as usize + 4]
        .copy_from_slice(&source_domain.to_be_bytes());
    raw[OFFSET_DEST_DOMAIN as usize..OFFSET_DEST_DOMAIN as usize + 4]
        .copy_from_slice(&STELLAR_CCTP_DOMAIN.to_be_bytes());
    raw[OFFSET_MSG_RECIPIENT as usize..OFFSET_MSG_RECIPIENT as usize + 32]
        .copy_from_slice(tmm_hash);
    raw[OFFSET_BURN_VERSION as usize..OFFSET_BURN_VERSION as usize + 4]
        .copy_from_slice(&CCTP_BURN_MESSAGE_VERSION.to_be_bytes());
    raw[OFFSET_MINT_RECIPIENT as usize..OFFSET_MINT_RECIPIENT as usize + 32]
        .copy_from_slice(mint_recipient_hash);

    let h = OFFSET_HOOK_DATA as usize;
    raw[h..h + 8].copy_from_slice(HOOK_MAGIC);
    raw[h + 8..h + 10].copy_from_slice(&(69u16).to_be_bytes());
    raw[h + 10..h + 79].copy_from_slice(w_strkey);
    raw
}

#[test]
fn parses_valid_cctp_v2_and_rejects_malformed_hookdata_without_panic() {
    let tmm = [0x11u8; 32];
    let mint = [0x22u8; 32];
    let env = Env::default();
    let dummy_treasury = env.register(MockTreasuryReceiver, ());
    let c_str = dummy_treasury.to_string();
    let mut c_buf = [0u8; 56];
    c_str.copy_into_slice(&mut c_buf);
    let mux_id = MuxId::new(MuxKind::CctpRoute, 1, 42)
        .unwrap()
        .encode()
        .unwrap();
    let w_bytes = mux_contract_strkey(&c_buf, mux_id).unwrap();

    let msg = build_valid_cctp_v2_message(6, &tmm, &mint, &w_bytes);
    let (dom, parsed_w) = parse_and_validate_cctp_bytes(&msg, &tmm, &mint).unwrap();
    assert_eq!(dom, 6);
    assert_eq!(parsed_w, w_bytes);

    // Corrupt W... checksum -> clean typed error, zero panic!
    let mut bad_w = msg;
    bad_w[MIN_CCTP_MESSAGE_LEN as usize - 2] ^= 0x01;
    assert_eq!(
        parse_and_validate_cctp_bytes(&bad_w, &tmm, &mint),
        Err(CctpError::InvalidMuxedStrkey)
    );

    // Wrong destination domain -> clean error
    let mut bad_dom = msg;
    bad_dom[8..12].copy_from_slice(&0u32.to_be_bytes());
    assert_eq!(
        parse_and_validate_cctp_bytes(&bad_dom, &tmm, &mint),
        Err(CctpError::InvalidDestinationDomain)
    );
}

#[test]
fn end_to_end_receive_and_settle_atomic_mint_and_pull() {
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();

    let admin = Address::generate(&env);
    let usdc_admin = Address::generate(&env);
    let usdc_id = env.register_stellar_asset_contract_v2(usdc_admin).address();

    let factory_id = env.register(MockFactory, ());
    let mt_id = env.register(MockMessageTransmitter, ());
    let tmm_id = env.register(MockFactory, ()); // arbitrary C... contract as TokenMessengerMinter
    let treasury_id = env.register(MockTreasuryReceiver, ());

    MockFactoryClient::new(&env, &factory_id).set_registered(&treasury_id, &true);
    MockMessageTransmitterClient::new(&env, &mt_id).configure(&usdc_id, &250_000_000);

    let adapter_id = env.register(
        MuxPayCctpAdapter,
        (&admin, &mt_id, &tmm_id, &usdc_id, &factory_id),
    );
    let adapter = MuxPayCctpAdapterClient::new(&env, &adapter_id);
    MockTreasuryReceiverClient::new(&env, &treasury_id).set_adapter(&adapter_id);

    let c_str = treasury_id.to_string();
    let mut c_buf = [0u8; 56];
    c_str.copy_into_slice(&mut c_buf);
    let mux_id = MuxId::new(MuxKind::CctpRoute, 1, 777)
        .unwrap()
        .encode()
        .unwrap();
    let w_bytes = mux_contract_strkey(&c_buf, mux_id).unwrap();

    let raw_msg = build_valid_cctp_v2_message(
        6, // Base Sepolia
        &addr_hash(&tmm_id),
        &addr_hash(&adapter_id),
        &w_bytes,
    );
    let minted = adapter.receive_and_settle(
        &Bytes::from_slice(&env, &raw_msg),
        &Bytes::from_slice(&env, &[0xAB; 65]),
    );
    assert_eq!(minted, 250_000_000);
    assert_eq!(MockTreasuryReceiverClient::new(&env, &treasury_id).got(), 250_000_000);
    assert_eq!(token::Client::new(&env, &usdc_id).balance(&treasury_id), 250_000_000);
    assert_eq!(token::Client::new(&env, &usdc_id).balance(&adapter_id), 0);
}
