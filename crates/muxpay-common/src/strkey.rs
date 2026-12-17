use crate::errors::MuxCommonError;

/// Canonical CAP-84 `W...` muxed contract StrKey length in ASCII bytes:
/// 1 version byte + 32 contract hash bytes + 8 u64 mux ID bytes + 2 CRC16 bytes = 43 bytes -> 69 Base32 chars.
pub const MUXED_CONTRACT_STRKEY_LEN: usize = 69;

/// Standard `C...` Soroban contract StrKey length in ASCII bytes:
/// 1 version byte + 32 contract hash bytes + 2 CRC16 bytes = 35 bytes -> 56 Base32 chars.
pub const CONTRACT_STRKEY_LEN: usize = 56;

/// Standard `C...` contract version byte (`C` = Base32 index 2 -> `2 << 3 = 16 = 0x10`).
pub const CONTRACT_VERSION_BYTE: u8 = 2u8 << 3;

/// CAP-84 version byte for muxed contract (`W` = Base32 index 22 -> `22 << 3 = 176 = 0xB0`).
pub const MUXED_CONTRACT_VERSION_BYTE: u8 = 22u8 << 3;

const BASE32_ALPHABET: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RAW_CONTRACT_STRKEY_BYTES: usize = 35; // 1 version + 32 contract + 2 crc16
const RAW_STRKEY_BYTES: usize = 43; // 1 version + 32 contract + 8 id + 2 crc16
const PAYLOAD_WITH_VERSION_LEN: usize = 41; // 1 + 32 + 8

/// Decode a single RFC 4648 Base32 uppercase character without panicking.
#[inline]
const fn decode_base32_char(ch: u8) -> Option<u8> {
    match ch {
        b'A'..=b'Z' => Some(ch - b'A'),
        b'2'..=b'7' => Some(ch - b'2' + 26),
        _ => None,
    }
}

/// Compute CRC16-XMODEM (poly 0x1021, init 0x0000) used by Stellar SEP-23 / CAP-84 StrKey.
pub fn crc16_xmodem(data: &[u8]) -> u16 {
    let mut crc: u16 = 0x0000;
    let mut i = 0usize;
    while i < data.len() {
        crc ^= u16::from(data[i]) << 8;
        let mut bit = 0u8;
        while bit < 8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
            bit += 1;
        }
        i += 1;
    }
    crc
}

/// Panic-free pure-Rust decoder and validator for CAP-84 `W...` muxed contract StrKey bytes.
///
/// Validates:
/// 1. Exact length == 69 ASCII bytes
/// 2. Leading character == `'W'`
/// 3. Strict uppercase RFC 4648 Base32 alphabet with zero trailing padding bit
/// 4. Version byte == `0xB0` (`MUXED_CONTRACT_VERSION_BYTE`)
/// 5. Exact little-endian CRC16-XMODEM checksum match
///
/// Returns `(contract_hash_32_bytes, mux_id_u64)` on success.
pub fn decode_muxed_contract_strkey(input: &[u8]) -> Result<([u8; 32], u64), MuxCommonError> {
    if input.len() != MUXED_CONTRACT_STRKEY_LEN {
        return Err(MuxCommonError::InvalidStrkeyLength);
    }
    if input[0] != b'W' {
        return Err(MuxCommonError::InvalidStrkeyEncoding);
    }

    let mut raw = [0u8; RAW_STRKEY_BYTES];
    let mut bit_buf: u32 = 0;
    let mut bit_count: u32 = 0;
    let mut out_idx: usize = 0;

    let mut idx = 0usize;
    while idx < MUXED_CONTRACT_STRKEY_LEN {
        let val = decode_base32_char(input[idx]).ok_or(MuxCommonError::InvalidStrkeyEncoding)?;
        bit_buf = (bit_buf << 5) | u32::from(val);
        bit_count += 5;
        if bit_count >= 8 {
            bit_count -= 8;
            if out_idx < RAW_STRKEY_BYTES {
                raw[out_idx] = ((bit_buf >> bit_count) & 0xFF) as u8;
                out_idx += 1;
            }
        }
        idx += 1;
    }

    // 69 * 5 = 345 bits; 43 * 8 = 344 bits -> exactly 1 trailing padding bit that MUST be 0.
    if out_idx != RAW_STRKEY_BYTES || bit_count != 1 || (bit_buf & 0x01) != 0 {
        return Err(MuxCommonError::InvalidStrkeyEncoding);
    }

    if raw[0] != MUXED_CONTRACT_VERSION_BYTE {
        return Err(MuxCommonError::InvalidStrkeyVersion);
    }

    let expected_crc = crc16_xmodem(&raw[..PAYLOAD_WITH_VERSION_LEN]);
    let provided_crc = u16::from_le_bytes([raw[41], raw[42]]);
    if expected_crc != provided_crc {
        return Err(MuxCommonError::InvalidStrkeyChecksum);
    }

    let mut contract_hash = [0u8; 32];
    contract_hash.copy_from_slice(&raw[1..33]);

    let mux_id = u64::from_be_bytes([
        raw[33], raw[34], raw[35], raw[36], raw[37], raw[38], raw[39], raw[40],
    ]);

    Ok((contract_hash, mux_id))
}

/// Panic-free validation gate to call strictly BEFORE `MuxedAddress::from_string_bytes`.
pub fn validate_muxed_contract_strkey(input: &[u8]) -> Result<(), MuxCommonError> {
    decode_muxed_contract_strkey(input).map(|_| ())
}

/// Pure-Rust decoder for standard 56-char `C...` Soroban contract StrKey -> 32-byte contract hash.
pub fn decode_contract_strkey(input: &[u8]) -> Result<[u8; 32], MuxCommonError> {
    if input.len() != CONTRACT_STRKEY_LEN {
        return Err(MuxCommonError::InvalidStrkeyLength);
    }
    if input[0] != b'C' {
        return Err(MuxCommonError::InvalidStrkeyEncoding);
    }

    let mut raw = [0u8; RAW_CONTRACT_STRKEY_BYTES];
    let mut bit_buf: u32 = 0;
    let mut bit_count: u32 = 0;
    let mut out_idx: usize = 0;

    let mut idx = 0usize;
    while idx < CONTRACT_STRKEY_LEN {
        let val = decode_base32_char(input[idx]).ok_or(MuxCommonError::InvalidStrkeyEncoding)?;
        bit_buf = (bit_buf << 5) | u32::from(val);
        bit_count += 5;
        if bit_count >= 8 {
            bit_count -= 8;
            if out_idx < RAW_CONTRACT_STRKEY_BYTES {
                raw[out_idx] = ((bit_buf >> bit_count) & 0xFF) as u8;
                out_idx += 1;
            }
        }
        idx += 1;
    }

    // 56 * 5 = 280 bits == 35 * 8 = 280 bits exactly.
    if out_idx != RAW_CONTRACT_STRKEY_BYTES || bit_count != 0 {
        return Err(MuxCommonError::InvalidStrkeyEncoding);
    }
    if raw[0] != CONTRACT_VERSION_BYTE {
        return Err(MuxCommonError::InvalidStrkeyVersion);
    }

    let expected_crc = crc16_xmodem(&raw[..33]);
    let provided_crc = u16::from_le_bytes([raw[33], raw[34]]);
    if expected_crc != provided_crc {
        return Err(MuxCommonError::InvalidStrkeyChecksum);
    }

    let mut contract_hash = [0u8; 32];
    contract_hash.copy_from_slice(&raw[1..33]);
    Ok(contract_hash)
}

/// Pure-Rust encoder producing a canonical 69-char CAP-84 `W...` muxed contract StrKey.
pub fn encode_muxed_contract_strkey(contract_hash: &[u8; 32], mux_id: u64) -> [u8; 69] {
    let mut raw = [0u8; RAW_STRKEY_BYTES];
    raw[0] = MUXED_CONTRACT_VERSION_BYTE;
    raw[1..33].copy_from_slice(contract_hash);
    raw[33..41].copy_from_slice(&mux_id.to_be_bytes());
    let crc = crc16_xmodem(&raw[..PAYLOAD_WITH_VERSION_LEN]).to_le_bytes();
    raw[41] = crc[0];
    raw[42] = crc[1];

    let mut out = [0u8; MUXED_CONTRACT_STRKEY_LEN];
    let mut bit_buf: u32 = 0;
    let mut bit_count: u32 = 0;
    let mut out_idx = 0usize;

    let mut i = 0usize;
    while i < RAW_STRKEY_BYTES {
        bit_buf = (bit_buf << 8) | u32::from(raw[i]);
        bit_count += 8;
        while bit_count >= 5 {
            bit_count -= 5;
            out[out_idx] = BASE32_ALPHABET[((bit_buf >> bit_count) & 0x1F) as usize];
            out_idx += 1;
        }
        i += 1;
    }
    out[out_idx] = BASE32_ALPHABET[((bit_buf << (5 - bit_count)) & 0x1F) as usize];
    out
}

/// Build a `W...` StrKey directly from a `C...` StrKey byte slice and `u64` mux ID.
pub fn mux_contract_strkey(c_strkey: &[u8], mux_id: u64) -> Result<[u8; 69], MuxCommonError> {
    let hash = decode_contract_strkey(c_strkey)?;
    Ok(encode_muxed_contract_strkey(&hash, mux_id))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn valid_w_strkey_roundtrips_and_rejects_bitflips() {
        let contract = [0x42u8; 32];
        let mux_id = 0x0123_4567_89AB_CDEFu64;
        let encoded = encode_muxed_contract_strkey(&contract, mux_id);
        assert_eq!(encoded[0], b'W');
        // Exact cross-language test vector generated by @stellar/stellar-sdk@17.4.0!
        assert_eq!(
            &encoded,
            b"WBBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEAJDIVTYTK6N574NI"
        );
        // Verify C... contract strkey cross-language match too!
        assert_eq!(
            decode_contract_strkey(b"CBBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEE5XW")
                .unwrap(),
            contract
        );

        let (dec_hash, dec_id) = decode_muxed_contract_strkey(&encoded).unwrap();
        assert_eq!(dec_hash, contract);
        assert_eq!(dec_id, mux_id);

        // Corrupt checksum byte
        let mut bad_crc = encoded;
        bad_crc[67] = if bad_crc[67] == b'A' { b'B' } else { b'A' };
        assert_eq!(
            decode_muxed_contract_strkey(&bad_crc),
            Err(MuxCommonError::InvalidStrkeyChecksum)
        );

        // Wrong prefix ('M' instead of 'W')
        let mut bad_prefix = encoded;
        bad_prefix[0] = b'M';
        assert_eq!(
            decode_muxed_contract_strkey(&bad_prefix),
            Err(MuxCommonError::InvalidStrkeyEncoding)
        );

        // Wrong length
        assert_eq!(
            decode_muxed_contract_strkey(&encoded[..68]),
            Err(MuxCommonError::InvalidStrkeyLength)
        );
    }

    proptest! {
        #[test]
        fn prop_never_panics_on_arbitrary_bytes(data in proptest::collection::vec(any::<u8>(), 0..128)) {
            let _ = decode_muxed_contract_strkey(&data);
        }

        #[test]
        fn prop_valid_w_strkey_roundtrip(contract in any::<[u8; 32]>(), mux_id in any::<u64>()) {
            let encoded = encode_muxed_contract_strkey(&contract, mux_id);
            let decoded = decode_muxed_contract_strkey(&encoded).unwrap();
            prop_assert_eq!(decoded, (contract, mux_id));
        }
    }
}
