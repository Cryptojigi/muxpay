use soroban_sdk::contracterror;

/// Deterministic error codes for `OracleGuard`.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum OracleError {
    AlreadyInitialized = 100,
    NotInitialized = 101,
    Unauthorized = 102,
    ContractPaused = 103,
    PairNotFound = 104,
    InvalidConfig = 105,
    TooManyFeeds = 106,
    InsufficientQuorum = 107,
    DeviationCircuitBreaker = 108,
    StalePrice = 109,
    FutureTimestamp = 110,
    MathOverflow = 111,
    ChaosNotAllowedOnLivePair = 112,
    InvalidAmount = 113,
}
