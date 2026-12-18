#![no_main]

use libfuzzer_sys::fuzz_target;
use muxpay_cctp_adapter::parse_and_validate_cctp_bytes;

fuzz_target!(|data: &[u8]| {
    let tmm = [0x11u8; 32];
    let mint = [0x22u8; 32];
    // Invariant: Arbitrary untrusted CCTP bytes MUST NEVER panic.
    let _ = parse_and_validate_cctp_bytes(data, &tmm, &mint);
});
