use soroban_sdk::{contracttype, Address, BytesN, Symbol, Vec};

/// Upgradeable treasury configuration (NAMED struct -> ScMap for CAP-86 sparse-map v1->v2 compatibility).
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
}

/// One leg of a revenue/tax/fee split rule.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitLeg {
    pub recipient: Address,
    pub bps: u32,
}

/// Named split profile referenced by 12-bit `split_rule_id` inside CAP-84 `MuxId`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitRule {
    pub rule_id: u32,
    pub legs: Vec<SplitLeg>,
    pub active: bool,
}

/// Explicit per-asset safety configuration honoring Stellar issuer & flag verification rules.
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

/// Lifecycle states of a registered on-chain invoice.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum InvoiceStatus {
    Open = 0,
    PartiallyPaid = 1,
    Paid = 2,
    Cancelled = 3,
}

/// Upgradeable invoice record (NAMED struct -> ScMap for CAP-86 sparse-map v1->v2 compatibility).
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
}

/// Settlement receipt returned by `settle_muxed`, `settle_from_cctp`, and `reconcile_direct_deposit`.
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

/// Persistent and instance storage keys (MUST remain identical between v1 and v2!).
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
