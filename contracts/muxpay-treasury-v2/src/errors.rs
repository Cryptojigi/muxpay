use soroban_sdk::contracterror;

/// Identical error discriminants to `muxpay-treasury-v1` (with v2 PQ variants active).
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TreasuryError {
    AlreadyInitialized = 200,
    NotInitialized = 201,
    Unauthorized = 202,
    ContractPaused = 203,
    InvalidMuxTarget = 204,
    MissingMuxId = 205,
    InvalidMuxId = 206,
    InvalidSplitRule = 207,
    SplitRuleNotFound = 208,
    SplitRuleInactive = 209,
    AssetNotAllowed = 210,
    InvoiceAlreadyExists = 211,
    InvoiceNotFound = 212,
    InvoiceNotPayable = 213,
    InvoiceExpired = 214,
    SlippageExceeded = 215,
    OracleFxNotAllowed = 216,
    OracleQuoteFailed = 217,
    InvalidAmount = 218,
    DepositAlreadyClaimed = 219,
    InsufficientUnallocatedBalance = 220,
    NothingToClaim = 221,
    MathOverflow = 222,
    PostQuantumAuthRequired = 223,
    PostQuantumNotConfigured = 224,
    InvalidPostQuantumNonce = 225,
}
