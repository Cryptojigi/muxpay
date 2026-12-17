use soroban_sdk::contracterror;

/// Deterministic error codes for `MuxPayTreasury` (v1 & v2).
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
    /// Reserved for v2 Post-Quantum ML-DSA-65 policy guard.
    PostQuantumAuthRequired = 223,
    PostQuantumNotConfigured = 224,
    InvalidPostQuantumNonce = 225,
}
