#![no_std]

#[cfg(test)]
mod tests;

use muxpay_common::strkey::{
    decode_contract_strkey, validate_muxed_contract_strkey, MUXED_CONTRACT_STRKEY_LEN,
};
use muxpay_common::ttl::bump_instance;
use soroban_sdk::auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, vec, Address, Bytes,
    BytesN, Env, IntoVal, MuxedAddress, Symbol, Val, Vec,
};

/// Verified Stellar Circle CCTP Domain ID (`27`).
pub const STELLAR_CCTP_DOMAIN: u32 = 27;

/// Verified CCTP V2 `MessageV2` version (`1`).
pub const CCTP_MESSAGE_VERSION: u32 = 1;

/// Verified CCTP V2 `BurnMessageV2` version (`1`).
pub const CCTP_BURN_MESSAGE_VERSION: u32 = 1;

/// Verified global byte offsets from live Testnet Base Sepolia -> Stellar Domain 27 tx `2bd8c24a...`.
pub const OFFSET_MSG_VERSION: u32 = 0;
pub const OFFSET_SOURCE_DOMAIN: u32 = 4;
pub const OFFSET_DEST_DOMAIN: u32 = 8;
pub const OFFSET_MSG_RECIPIENT: u32 = 76;
pub const OFFSET_BURN_VERSION: u32 = 148;
pub const OFFSET_MINT_RECIPIENT: u32 = 184;
pub const OFFSET_HOOK_DATA: u32 = 376;

/// Canonical MuxPay CCTP `hookData` prefix: `b"MUXPAY01"` (8B) + `u16_be(69)` (2B) + 69B `W...`.
pub const HOOK_MAGIC: &[u8; 8] = b"MUXPAY01";
pub const HOOK_HEADER_LEN: u32 = 10;
pub const HOOK_TOTAL_LEN: u32 = HOOK_HEADER_LEN + (MUXED_CONTRACT_STRKEY_LEN as u32); // 79 bytes
pub const MIN_CCTP_MESSAGE_LEN: u32 = OFFSET_HOOK_DATA + HOOK_TOTAL_LEN; // 455 bytes

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum CctpError {
    AlreadyInitialized = 400,
    NotInitialized = 401,
    Unauthorized = 402,
    Paused = 403,
    MessageTooShort = 404,
    InvalidMessageVersion = 405,
    InvalidDestinationDomain = 406,
    InvalidTokenMessengerRecipient = 407,
    InvalidBurnMessageVersion = 408,
    InvalidMintRecipient = 409,
    InvalidHookMagic = 410,
    InvalidHookLength = 411,
    InvalidMuxedStrkey = 412,
    UnregisteredTreasury = 413,
    MessageTransmitterFailed = 414,
    ZeroMintedAmount = 415,
    TreasurySettlementFailed = 416,
    MathOverflow = 417,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CctpAdapterConfig {
    pub admin: Address,
    pub message_transmitter: Address,
    pub token_messenger_minter_hash: BytesN<32>,
    pub self_contract_hash: BytesN<32>,
    pub usdc_sac: Address,
    pub factory: Address,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ParsedCctpRoute {
    pub source_domain: u32,
    pub w_strkey: Bytes,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CctpSettled {
    #[topic]
    pub source_domain: u32,
    #[topic]
    pub target_treasury: Address,
    pub mux_id: u64,
    pub minted_usdc: i128,
}

/// Pure, panic-free CCTP V2 message & offset-376 `MUXPAY01` `hookData` parser.
/// Designed to be directly fuzz-tested (`fuzz_cctp_hookdata_parser`) with zero panics.
pub fn parse_and_validate_cctp_bytes(
    raw: &[u8],
    expected_token_messenger_hash: &[u8; 32],
    expected_mint_recipient_hash: &[u8; 32],
) -> Result<(u32, [u8; MUXED_CONTRACT_STRKEY_LEN]), CctpError> {
    if raw.len() < (MIN_CCTP_MESSAGE_LEN as usize) {
        return Err(CctpError::MessageTooShort);
    }

    let msg_ver = u32::from_be_bytes([raw[0], raw[1], raw[2], raw[3]]);
    if msg_ver != CCTP_MESSAGE_VERSION {
        return Err(CctpError::InvalidMessageVersion);
    }

    let source_domain = u32::from_be_bytes([raw[4], raw[5], raw[6], raw[7]]);
    let dest_domain = u32::from_be_bytes([raw[8], raw[9], raw[10], raw[11]]);
    if dest_domain != STELLAR_CCTP_DOMAIN {
        return Err(CctpError::InvalidDestinationDomain);
    }

    let msg_recipient = &raw[OFFSET_MSG_RECIPIENT as usize..(OFFSET_MSG_RECIPIENT as usize + 32)];
    if msg_recipient != expected_token_messenger_hash {
        return Err(CctpError::InvalidTokenMessengerRecipient);
    }

    let burn_off = OFFSET_BURN_VERSION as usize;
    let burn_ver = u32::from_be_bytes([
        raw[burn_off],
        raw[burn_off + 1],
        raw[burn_off + 2],
        raw[burn_off + 3],
    ]);
    if burn_ver != CCTP_BURN_MESSAGE_VERSION {
        return Err(CctpError::InvalidBurnMessageVersion);
    }

    let mint_off = OFFSET_MINT_RECIPIENT as usize;
    let mint_recipient = &raw[mint_off..mint_off + 32];
    if mint_recipient != expected_mint_recipient_hash {
        return Err(CctpError::InvalidMintRecipient);
    }

    let hook_off = OFFSET_HOOK_DATA as usize;
    let hook = &raw[hook_off..];
    if hook.len() < (HOOK_TOTAL_LEN as usize) {
        return Err(CctpError::InvalidHookLength);
    }
    if &hook[0..8] != HOOK_MAGIC {
        return Err(CctpError::InvalidHookMagic);
    }
    let w_len = u16::from_be_bytes([hook[8], hook[9]]) as usize;
    if w_len != MUXED_CONTRACT_STRKEY_LEN || hook.len() < 10 + w_len {
        return Err(CctpError::InvalidHookLength);
    }

    let w_slice = &hook[10..10 + MUXED_CONTRACT_STRKEY_LEN];
    validate_muxed_contract_strkey(w_slice).map_err(|_| CctpError::InvalidMuxedStrkey)?;

    let mut w_arr = [0u8; MUXED_CONTRACT_STRKEY_LEN];
    w_arr.copy_from_slice(w_slice);
    Ok((source_domain, w_arr))
}

#[contract]
pub struct MuxPayCctpAdapter;

#[contractimpl]
impl MuxPayCctpAdapter {
    /// Initialize `MuxPayCctpAdapter` with verified Circle Domain 27 Testnet contracts.
    pub fn __constructor(
        env: Env,
        admin: Address,
        message_transmitter: Address,
        token_messenger_minter: Address,
        usdc_sac: Address,
        factory: Address,
    ) -> Result<(), CctpError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(CctpError::AlreadyInitialized);
        }
        admin.require_auth();

        let tmm_hash = Self::address_to_contract_hash(&env, &token_messenger_minter)?;
        let self_hash = Self::address_to_contract_hash(&env, &env.current_contract_address())?;

        let cfg = CctpAdapterConfig {
            admin,
            message_transmitter,
            token_messenger_minter_hash: tmm_hash,
            self_contract_hash: self_hash,
            usdc_sac,
            factory,
            paused: false,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Emergency pause toggle (admin-only).
    pub fn set_paused(env: Env, paused: bool) -> Result<(), CctpError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        cfg.paused = paused;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// Update factory address if redeployed (admin-only).
    pub fn set_factory(env: Env, factory: Address) -> Result<(), CctpError> {
        let mut cfg = Self::load_config(&env)?;
        cfg.admin.require_auth();
        cfg.factory = factory;
        env.storage().instance().set(&DataKey::Config, &cfg);
        bump_instance(&env);
        Ok(())
    }

    /// **1-Tx Cross-Chain Settlement:**
    /// 1. Validates CCTP V2 header + `BurnMessageV2` + pure-Rust panic-free `W...` strkey at offset `376`.
    /// 2. Verifies target treasury is officially registered in `MuxPayFactory`.
    /// 3. Invokes Circle `MessageTransmitter.receive_message(&self, &message, &attestation)` (verified 3-arg ABI).
    /// 4. Measures exact minted USDC SAC delta (`after - before`) and settles target `W...` treasury atomically!
    pub fn receive_and_settle(
        env: Env,
        message: Bytes,
        attestation: Bytes,
    ) -> Result<i128, CctpError> {
        let cfg = Self::load_config(&env)?;
        if cfg.paused {
            return Err(CctpError::Paused);
        }

        let (source_domain, w_arr) = Self::parse_message_onchain(&message, &cfg)?;
        let w_bytes = Bytes::from_slice(&env, &w_arr);

        // Safe: `validate_muxed_contract_strkey` already guaranteed valid 69-byte CAP-84 `W...` StrKey!
        let to_muxed = MuxedAddress::from_string_bytes(&w_bytes);
        let target_treasury = to_muxed.address();
        let mux_id = to_muxed.id().ok_or(CctpError::InvalidMuxedStrkey)?;

        // Verify target treasury belongs to our MuxPayFactory fleet.
        let reg_args: Vec<Val> = vec![&env, target_treasury.clone().into_val(&env)];
        let is_reg = env.try_invoke_contract::<bool, soroban_sdk::Error>(
            &cfg.factory,
            &Symbol::new(&env, "is_registered_treasury"),
            reg_args,
        );
        match is_reg {
            Ok(Ok(true)) => {}
            _ => return Err(CctpError::UnregisteredTreasury),
        }

        let self_addr = env.current_contract_address();
        let usdc = token::Client::new(&env, &cfg.usdc_sac);
        let balance_before = usdc.balance(&self_addr);

        // Invoke Circle CCTP Domain 27 `MessageTransmitter.receive_message(caller, message, attestation)` (3 args!)
        let rx_args: Vec<Val> = vec![
            &env,
            self_addr.clone().into_val(&env),
            message.into_val(&env),
            attestation.into_val(&env),
        ];
        let rx_res = env.try_invoke_contract::<bool, soroban_sdk::Error>(
            &cfg.message_transmitter,
            &Symbol::new(&env, "receive_message"),
            rx_args,
        );
        match rx_res {
            Ok(Ok(true)) => {}
            _ => return Err(CctpError::MessageTransmitterFailed),
        }

        let balance_after = usdc.balance(&self_addr);
        let minted = balance_after
            .checked_sub(balance_before)
            .ok_or(CctpError::MathOverflow)?;
        if minted <= 0 {
            return Err(CctpError::ZeroMintedAmount);
        }

        // Explicitly authorize `target_treasury` to pull exactly `minted` USDC from this adapter
        // (Soroban least-privilege auth tree for cross-contract sub-invocation).
        let transfer_auth = InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: cfg.usdc_sac.clone(),
                fn_name: Symbol::new(&env, "transfer"),
                args: vec![
                    &env,
                    self_addr.clone().into_val(&env),
                    target_treasury.clone().into_val(&env),
                    minted.into_val(&env),
                ],
            },
            sub_invocations: vec![&env],
        });
        env.authorize_as_current_contract(vec![&env, transfer_auth]);

        // Execute atomic virtual-account split on `target_treasury`!
        let settle_args: Vec<Val> = vec![
            &env,
            to_muxed.into_val(&env),
            cfg.usdc_sac.clone().into_val(&env),
            minted.into_val(&env),
        ];
        let settle_res = env.try_invoke_contract::<Val, soroban_sdk::Error>(
            &target_treasury,
            &Symbol::new(&env, "settle_from_cctp"),
            settle_args,
        );
        if !matches!(settle_res, Ok(Ok(_))) {
            return Err(CctpError::TreasurySettlementFailed);
        }

        bump_instance(&env);

        CctpSettled {
            source_domain,
            target_treasury,
            mux_id,
            minted_usdc: minted,
        }
        .publish(&env);

        Ok(minted)
    }

    /// Pure on-chain validation helper for pre-flight dry-runs.
    pub fn preview_route(env: Env, message: Bytes) -> Result<ParsedCctpRoute, CctpError> {
        let cfg = Self::load_config(&env)?;
        let (source_domain, w_arr) = Self::parse_message_onchain(&message, &cfg)?;
        Ok(ParsedCctpRoute {
            source_domain,
            w_strkey: Bytes::from_slice(&env, &w_arr),
        })
    }

    pub fn config(env: Env) -> Result<CctpAdapterConfig, CctpError> {
        Self::load_config(&env)
    }

    fn load_config(env: &Env) -> Result<CctpAdapterConfig, CctpError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(CctpError::NotInitialized)
    }

    fn address_to_contract_hash(env: &Env, addr: &Address) -> Result<BytesN<32>, CctpError> {
        let s = addr.to_string();
        if s.len() != 56 {
            return Err(CctpError::InvalidMintRecipient);
        }
        let mut buf = [0u8; 56];
        s.copy_into_slice(&mut buf);
        let hash = decode_contract_strkey(&buf).map_err(|_| CctpError::InvalidMintRecipient)?;
        Ok(BytesN::from_array(env, &hash))
    }

    fn parse_message_onchain(
        message: &Bytes,
        cfg: &CctpAdapterConfig,
    ) -> Result<(u32, [u8; MUXED_CONTRACT_STRKEY_LEN]), CctpError> {
        if message.len() < MIN_CCTP_MESSAGE_LEN {
            return Err(CctpError::MessageTooShort);
        }
        // Only the first `MIN_CCTP_MESSAGE_LEN` (455) bytes are needed to validate header + BurnMessageV2 + 79B hookData.
        let mut buf = [0u8; MIN_CCTP_MESSAGE_LEN as usize];
        message
            .slice(0..MIN_CCTP_MESSAGE_LEN)
            .copy_into_slice(&mut buf);
        let tmm = cfg.token_messenger_minter_hash.to_array();
        let self_h = cfg.self_contract_hash.to_array();
        parse_and_validate_cctp_bytes(&buf, &tmm, &self_h)
    }
}
