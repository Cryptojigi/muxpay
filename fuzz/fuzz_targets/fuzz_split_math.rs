#![no_main]

use libfuzzer_sys::fuzz_target;
use muxpay_common::math::{compute_splits, BPS_DENOMINATOR};
use soroban_sdk::{Env, Vec};

fuzz_target!(|data: &[u8]| {
    if data.len() < 18 {
        return;
    }
    let gross_raw = i128::from_be_bytes([
        data[0], data[1], data[2], data[3], data[4], data[5], data[6], data[7], data[8], data[9],
        data[10], data[11], data[12], data[13], data[14], data[15],
    ]);
    let gross = (gross_raw & 0x0FFF_FFFF_FFFF_FFFF_FFFF_FFFF_FFFF) as i128;
    if gross <= 0 {
        return;
    }

    let legs_count = ((data[16] % 8) + 1) as usize;
    let mut raw_weights = [0u32; 8];
    let mut sum: u32 = 0;
    for i in 0..legs_count {
        let b = *data.get(17 + i).unwrap_or(&1) as u32;
        let w = b.max(1);
        raw_weights[i] = w;
        sum += w;
    }

    // Normalize weights to sum exactly to 10_000 BPS.
    let env = Env::default();
    let mut weights: Vec<u32> = Vec::new(&env);
    let mut acc: u32 = 0;
    for i in 0..legs_count {
        let w = if i + 1 == legs_count {
            BPS_DENOMINATOR.saturating_sub(acc)
        } else {
            ((raw_weights[i] as u64 * BPS_DENOMINATOR as u64) / (sum as u64)).max(1) as u32
        };
        if w == 0 || acc + w > BPS_DENOMINATOR {
            return;
        }
        acc += w;
        weights.push_back(w);
    }
    if acc != BPS_DENOMINATOR {
        return;
    }

    let payouts = compute_splits(&env, gross, &weights).expect("valid split must succeed");
    let mut total: i128 = 0;
    for i in 0..payouts.len() {
        let p = payouts.get(i).unwrap();
        assert!(p >= 0);
        total += p;
    }
    assert_eq!(total, gross, "split conservation violated");
});
