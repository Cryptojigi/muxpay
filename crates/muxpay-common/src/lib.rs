#![no_std]

pub mod errors;
pub mod math;
pub mod mux_id;
pub mod strkey;
pub mod ttl;

pub use errors::MuxCommonError;
pub use math::{
    compute_median_i128, compute_splits, deviation_bps, quote_asset_amount_for_usd, scale_to_1e18,
    BPS_DENOMINATOR, MAX_SPLIT_RECIPIENTS, PRICE_SCALE,
};
pub use mux_id::{MuxId, MuxKind, MAX_ENTITY_ID, MAX_SPLIT_RULE_ID};
pub use strkey::{
    decode_contract_strkey, decode_muxed_contract_strkey, encode_muxed_contract_strkey,
    mux_contract_strkey, validate_muxed_contract_strkey, CONTRACT_STRKEY_LEN,
    MUXED_CONTRACT_STRKEY_LEN, MUXED_CONTRACT_VERSION_BYTE,
};
pub use ttl::{
    bump_instance, bump_persistent, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD,
    PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD,
};
