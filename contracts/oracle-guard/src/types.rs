use soroban_sdk::{contracttype, Address, String, Symbol, Vec};

/// Maximum oracle feeds aggregated per pair (strictly bounded against CPU DoS).
pub const MAX_FEEDS_PER_PAIR: u32 = 8;

/// Supported external oracle feed adapters.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FeedSource {
    /// Reflector SEP-40 compatible oracle returning `i128` price & timestamp in SECONDS.
    ReflectorSep40(Address, Symbol, u32),
    /// RedStone Multi-Feed adapter (`read_price_data_for_feed(String)`) returning `U256` price & timestamp in MILLISECONDS.
    RedStoneMultiFeed(Address, String, u32),
    /// Isolated Testnet Chaos Lab feed (only permitted on `is_chaos_sandbox == true` pairs).
    ChaosSandbox(u32),
}

/// Configuration for a guarded price pair (e.g., `XLM_USD`, `USDC_USD`, `CHAOS_XLM`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PairConfig {
    pub pair_id: Symbol,
    pub feeds: Vec<FeedSource>,
    pub min_quorum: u32,
    pub max_age_secs: u64,
    pub max_future_drift_secs: u64,
    pub max_deviation_bps: u32,
    pub is_chaos_sandbox: bool,
    pub enabled: bool,
}

/// Mutable state for a Chaos Lab simulated feed slot.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChaosFeedState {
    pub price_1e18: i128,
    pub timestamp_secs: u64,
    pub enabled: bool,
}

/// Telemetry for an individual feed sample inside an inspection report.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FeedSampleStatus {
    Valid = 0,
    CallFailed = 1,
    InvalidPrice = 2,
    Stale = 3,
    FutureTimestamp = 4,
    Disabled = 5,
}

/// Per-feed diagnostic reading returned by `inspect_pair`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedObservation {
    pub feed_index: u32,
    pub price_1e18: i128,
    pub timestamp_secs: u64,
    pub status: FeedSampleStatus,
}

/// Overall pair health classification.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum GuardStatus {
    Healthy = 0,
    InsufficientQuorum = 1,
    DeviationBreached = 2,
    PairDisabled = 3,
}

/// Verified price quote returned to money-moving contracts.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardedQuote {
    pub pair_id: Symbol,
    pub median_price_1e18: i128,
    pub max_observed_deviation_bps: u32,
    pub valid_feed_count: u32,
    pub oldest_timestamp_secs: u64,
    pub ledger_timestamp_secs: u64,
}

/// Complete diagnostic report returned by `inspect_pair` and `record_circuit_breaker`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleHealthReport {
    pub pair_id: Symbol,
    pub status: GuardStatus,
    pub median_price_1e18: i128,
    pub max_observed_deviation_bps: u32,
    pub valid_feed_count: u32,
    pub oldest_timestamp_secs: u64,
    pub ledger_timestamp_secs: u64,
    pub observations: Vec<FeedObservation>,
}

/// Storage keys for `OracleGuard`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Paused,
    Pair(Symbol),
    ChaosState(Symbol, u32),
}
