#![no_main]

use libfuzzer_sys::fuzz_target;
use muxpay_common::math::{compute_median_i128, deviation_bps, scale_to_1e18};
use soroban_sdk::Env;

fuzz_target!(|data: &[u8]| {
    if data.len() < 16 {
        return;
    }
    let env = Env::default();
    let count = (data.len() / 8).min(8);
    let mut prices = [0i128; 8];
    let mut n = 0usize;

    for i in 0..count {
        let off = i * 8;
        let v = u64::from_be_bytes([
            data[off],
            data[off + 1],
            data[off + 2],
            data[off + 3],
            data[off + 4],
            data[off + 5],
            data[off + 6],
            data[off + 7],
        ]);
        if v == 0 {
            continue;
        }
        if let Ok(scaled) = scale_to_1e18(i128::from(v), 8) {
            prices[n] = scaled;
            n += 1;
        }
    }

    if n == 0 {
        return;
    }

    let median = compute_median_i128(&prices[..n]).expect("valid positive prices have a median");
    let mut lo = i128::MAX;
    let mut hi = i128::MIN;
    for &p in &prices[..n] {
        lo = lo.min(p);
        hi = hi.max(p);
        let _ = deviation_bps(&env, p, median);
    }
    assert!(median >= lo && median <= hi, "median out of [min, max] bounds");
});
