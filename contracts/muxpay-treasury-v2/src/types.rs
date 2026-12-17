use soroban_sdk::{contracttype, Address, BytesN, String, Symbol, Vec};

/// CAP-86 Sparse-Map Evolved `TreasuryConfig` (v2).
///
/// All v1 fields retain exact names & types so Protocol 28 `sparse_map_unpack_to_slice`
/// seamlessly reads v1 storage entries and populates the new `Option<T>` v2 fields as `None`
/// with ZERO data migration.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TreasuryConfig {
    pub owner: Address,
    pub factory: Address,
    pub oracle_guard: Address,
    pub cctp_adapter: Address,
    pub reconciler: Address,
    pub paused: bool,
    pub settlement_seq: u64,
    pub version: u32,
    /// NEW in v2 (CAP-86 sparse Option): NIST FIPS 204 ML-DSA-65 public key (1,952 bytes).
    pub pq_public_key: Option<BytesN<1952>>,
    /// NEW in v2 (CAP-86 sparse Option): High-value threshold for PQ policy enforcement.
    pub pq_threshold: Option<i128>,
    /// NEW in v2 (CAP-86 sparse Option): Monotonic anti-replay nonce for ML-DSA-65 approvals.
    pub pq_nonce: Option<u64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitLeg {
    pub recipient: Address,
    pub bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitRule {
    pub rule_id: u32,
    pub legs: Vec<SplitLeg>,
    pub active: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AllowedAsset {
    pub asset: Address,
    pub code: Symbol,
    pub issuer_hash: BytesN<32>,
    pub decimals: u32,
    pub oracle_pair_id: Option<Symbol>,
    pub allow_clawback: bool,
    pub enabled: bool,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum InvoiceStatus {
    Open = 0,
    PartiallyPaid = 1,
    Paid = 2,
    Cancelled = 3,
}

/// CAP-86 Sparse-Map Evolved `InvoiceRecord` (v2).
/// Legacy v1 invoices unpack cleanly with `memo_tag == None`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceRecord {
    pub mux_id: u64,
    pub split_rule_id: u32,
    pub expected_asset: Address,
    pub expected_amount: i128,
    pub paid_amount: i128,
    pub allow_oracle_fx: bool,
    pub status: InvoiceStatus,
    pub created_ledger: u32,
    pub expires_at_secs: u64,
    pub settled_ledger: u32,
    /// NEW in v2 (CAP-86 sparse Option): Optional merchant accounting label.
    pub memo_tag: Option<String>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SettlementReceipt {
    pub settlement_seq: u64,
    pub ledger_sequence: u32,
    pub mux_id: u64,
    pub split_rule_id: u32,
    pub asset: Address,
    pub gross_amount: i128,
    pub credited_invoice_amount: i128,
    pub escrowed_legs: u32,
}

/// Storage keys MUST remain 100% identical to v1 for atomic CAP-85 beacon upgrade compatibility.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    SplitRule(u32),
    AllowedAsset(Address),
    Invoice(u64),
    AccountedBalance(Address),
    ClaimableSplit(Address, Address),
    DirectDepositClaimed(BytesN<32>),
}
