use soroban_sdk::contracterror;

/// Shared deterministic error codes across MuxPay crates and contracts.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum MuxCommonError {
    /// Numeric overflow, underflow, or division by zero.
    MathOverflow = 1,
    /// Provided amount must be strictly positive.
    InvalidAmount = 2,
    /// Split rule has invalid recipient count, zero weight, or BPS sum != 10_000.
    InvalidSplitRule = 3,
    /// MuxKind discriminant outside supported range.
    InvalidMuxKind = 4,
    /// Split rule ID exceeds 12-bit maximum (4095).
    SplitRuleIdOutOfRange = 5,
    /// Entity ID exceeds 48-bit maximum.
    EntityIdOutOfRange = 6,
    /// StrKey byte slice length != 69 bytes.
    InvalidStrkeyLength = 7,
    /// StrKey does not begin with 'W' or has invalid Base32 characters / non-zero trailing pad bits.
    InvalidStrkeyEncoding = 8,
    /// StrKey decoded version byte does not match CAP-84 muxed contract (0xB0).
    InvalidStrkeyVersion = 9,
    /// StrKey CRC16-XMODEM checksum mismatch.
    InvalidStrkeyChecksum = 10,
    /// Empty or invalid price set passed to median/deviation calculation.
    InvalidPriceInput = 11,
    /// U256 value exceeds positive i128 range or is zero.
    U256OutOfRange = 12,
    /// Decimals exceed supported scaling bound (max 36).
    UnsupportedDecimals = 13,
}
