use soroban_sdk::contracttype;

use crate::errors::MuxCommonError;

/// Maximum 12-bit split rule ID (`0..=4095`).
pub const MAX_SPLIT_RULE_ID: u16 = 0x0FFF;

/// Maximum 48-bit entity ID (`0..=281_474_976_710_655`).
pub const MAX_ENTITY_ID: u64 = 0x0000_FFFF_FFFF_FFFF;

const KIND_SHIFT: u32 = 60;
const SPLIT_RULE_SHIFT: u32 = 48;
const SPLIT_RULE_MASK: u64 = 0x0FFF;
const ENTITY_ID_MASK: u64 = 0x0000_FFFF_FFFF_FFFF;

/// Semantic kind encoded in the top 4 bits (`63..60`) of a CAP-84 `u64` mux ID.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum MuxKind {
    /// Fixed-amount invoice expecting exact/threshold settlement.
    Invoice = 0,
    /// Open-ended virtual deposit account (customer/tenant bucket).
    VirtualAccount = 1,
    /// Dedicated escrow sub-account bucket.
    EscrowBucket = 2,
    /// Cross-chain Circle CCTP incoming route.
    CctpRoute = 3,
}

impl MuxKind {
    pub fn from_u8(val: u8) -> Result<Self, MuxCommonError> {
        match val {
            0 => Ok(Self::Invoice),
            1 => Ok(Self::VirtualAccount),
            2 => Ok(Self::EscrowBucket),
            3 => Ok(Self::CctpRoute),
            _ => Err(MuxCommonError::InvalidMuxKind),
        }
    }

    pub const fn as_u8(self) -> u8 {
        match self {
            Self::Invoice => 0,
            Self::VirtualAccount => 1,
            Self::EscrowBucket => 2,
            Self::CctpRoute => 3,
        }
    }
}

/// Bit-packed CAP-84 `u64` identifier:
/// `[63..60: MuxKind (4b)] | [59..48: split_rule_id (12b)] | [47..0: entity_id (48b)]`.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub struct MuxId {
    pub kind: MuxKind,
    pub split_rule_id: u32,
    pub entity_id: u64,
}

impl MuxId {
    /// Construct and validate a `MuxId`.
    pub fn new(kind: MuxKind, split_rule_id: u16, entity_id: u64) -> Result<Self, MuxCommonError> {
        if split_rule_id > MAX_SPLIT_RULE_ID {
            return Err(MuxCommonError::SplitRuleIdOutOfRange);
        }
        if entity_id > MAX_ENTITY_ID {
            return Err(MuxCommonError::EntityIdOutOfRange);
        }
        Ok(Self {
            kind,
            split_rule_id: u32::from(split_rule_id),
            entity_id,
        })
    }

    /// Encode into canonical CAP-84 `u64` mux ID.
    pub fn encode(&self) -> Result<u64, MuxCommonError> {
        if self.split_rule_id > u32::from(MAX_SPLIT_RULE_ID) {
            return Err(MuxCommonError::SplitRuleIdOutOfRange);
        }
        if self.entity_id > MAX_ENTITY_ID {
            return Err(MuxCommonError::EntityIdOutOfRange);
        }
        let kind_bits = u64::from(self.kind.as_u8()) << KIND_SHIFT;
        let rule_bits = u64::from(self.split_rule_id) << SPLIT_RULE_SHIFT;
        Ok(kind_bits | rule_bits | (self.entity_id & ENTITY_ID_MASK))
    }

    /// Decode from a CAP-84 `u64` mux ID.
    pub fn decode(raw: u64) -> Result<Self, MuxCommonError> {
        let kind_raw = ((raw >> KIND_SHIFT) & 0x0F) as u8;
        let kind = MuxKind::from_u8(kind_raw)?;
        let split_rule_id = ((raw >> SPLIT_RULE_SHIFT) & SPLIT_RULE_MASK) as u32;
        let entity_id = raw & ENTITY_ID_MASK;
        Ok(Self {
            kind,
            split_rule_id,
            entity_id,
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn roundtrip_boundaries() {
        for kind in [
            MuxKind::Invoice,
            MuxKind::VirtualAccount,
            MuxKind::EscrowBucket,
            MuxKind::CctpRoute,
        ] {
            let max_id = MuxId::new(kind, MAX_SPLIT_RULE_ID, MAX_ENTITY_ID).unwrap();
            let raw = max_id.encode().unwrap();
            assert_eq!(MuxId::decode(raw).unwrap(), max_id);

            let zero_id = MuxId::new(kind, 0, 0).unwrap();
            let raw_zero = zero_id.encode().unwrap();
            assert_eq!(MuxId::decode(raw_zero).unwrap(), zero_id);
        }
    }

    #[test]
    fn rejects_out_of_range_inputs() {
        assert_eq!(
            MuxId::new(MuxKind::Invoice, MAX_SPLIT_RULE_ID + 1, 1),
            Err(MuxCommonError::SplitRuleIdOutOfRange)
        );
        assert_eq!(
            MuxId::new(MuxKind::Invoice, 1, MAX_ENTITY_ID + 1),
            Err(MuxCommonError::EntityIdOutOfRange)
        );
        // Unknown kind discriminant (15) in top 4 bits
        let bad_raw = 0xF000_0000_0000_0001u64;
        assert_eq!(MuxId::decode(bad_raw), Err(MuxCommonError::InvalidMuxKind));
    }

    proptest! {
        #[test]
        fn prop_mux_id_roundtrip(
            kind_idx in 0u8..4u8,
            split_rule_id in 0u16..=MAX_SPLIT_RULE_ID,
            entity_id in 0u64..=MAX_ENTITY_ID,
        ) {
            let kind = MuxKind::from_u8(kind_idx).unwrap();
            let id = MuxId::new(kind, split_rule_id, entity_id).unwrap();
            let encoded = id.encode().unwrap();
            let decoded = MuxId::decode(encoded).unwrap();
            prop_assert_eq!(decoded, id);
        }
    }
}
