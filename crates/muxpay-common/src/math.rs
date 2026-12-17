use soroban_sdk::{Env, Vec, U256};

use crate::errors::MuxCommonError;

/// 100.00% expressed in basis points.
pub const BPS_DENOMINATOR: u32 = 10_000;

/// Maximum recipients allowed per split rule (strictly bounded against DoS / CPU exhaustion).
pub const MAX_SPLIT_RECIPIENTS: u32 = 8;

/// Canonical fixed-point price scale (`1e18`).
pub const PRICE_SCALE: i128 = 1_000_000_000_000_000_000;

/// Maximum supported decimal exponent for scaling into `1e18`.
pub const MAX_SUPPORTED_DECIMALS: u32 = 36;

/// Compute `10^exp` safely as `i128`.
pub fn checked_pow10_i128(exp: u32) -> Result<i128, MuxCommonError> {
    if exp > 38 {
        return Err(MuxCommonError::UnsupportedDecimals);
    }
    let mut acc: i128 = 1;
    let mut i = 0u32;
    while i < exp {
        acc = acc.checked_mul(10).ok_or(MuxCommonError::MathOverflow)?;
        i += 1;
    }
    Ok(acc)
}

/// Convert a positive Soroban `U256` price into `i128`, rejecting zero or values > `i128::MAX`.
pub fn u256_to_positive_i128(val: &U256) -> Result<i128, MuxCommonError> {
    let bytes = val.to_be_bytes();
    if bytes.len() != 32 {
        return Err(MuxCommonError::U256OutOfRange);
    }
    let mut arr = [0u8; 32];
    bytes.copy_into_slice(&mut arr);
    // Upper 16 bytes MUST all be zero for value to fit in u128.
    let mut i = 0usize;
    while i < 16 {
        if arr[i] != 0 {
            return Err(MuxCommonError::U256OutOfRange);
        }
        i += 1;
    }
    // Sign bit of i128 (MSB of byte 16) MUST be zero.
    if (arr[16] & 0x80) != 0 {
        return Err(MuxCommonError::U256OutOfRange);
    }
    let low = u128::from_be_bytes([
        arr[16], arr[17], arr[18], arr[19], arr[20], arr[21], arr[22], arr[23], arr[24], arr[25],
        arr[26], arr[27], arr[28], arr[29], arr[30], arr[31],
    ]);
    let signed = i128::try_from(low).map_err(|_| MuxCommonError::U256OutOfRange)?;
    if signed <= 0 {
        return Err(MuxCommonError::U256OutOfRange);
    }
    Ok(signed)
}

/// Normalize a strictly positive price from `src_decimals` into canonical `1e18` precision.
pub fn scale_to_1e18(raw_price: i128, src_decimals: u32) -> Result<i128, MuxCommonError> {
    if raw_price <= 0 {
        return Err(MuxCommonError::InvalidPriceInput);
    }
    if src_decimals > MAX_SUPPORTED_DECIMALS {
        return Err(MuxCommonError::UnsupportedDecimals);
    }
    if src_decimals == 18 {
        return Ok(raw_price);
    }
    if src_decimals < 18 {
        let factor = checked_pow10_i128(18 - src_decimals)?;
        raw_price
            .checked_mul(factor)
            .ok_or(MuxCommonError::MathOverflow)
    } else {
        let divisor = checked_pow10_i128(src_decimals - 18)?;
        let scaled = raw_price
            .checked_div(divisor)
            .ok_or(MuxCommonError::MathOverflow)?;
        if scaled <= 0 {
            return Err(MuxCommonError::InvalidPriceInput);
        }
        Ok(scaled)
    }
}

/// Compute `ceil((usd_amount * 10^pay_decimals * 1e18) / (usd_scale * price_1e18))`
/// using exact `U256` intermediate math so large settlements never overflow `i128`.
///
/// - `target_usd_amount`: invoice amount in USD base units (e.g., 7-decimal USD stroops).
/// - `usd_decimals`: decimals of `target_usd_amount` (typically 7 to match Stellar USDC).
/// - `asset_price_usd_1e18`: price of 1 whole unit of payment asset in USD, scaled to `1e18`.
/// - `pay_asset_decimals`: decimals of the payment asset (7 for Stellar XLM/USDC SAC).
pub fn quote_asset_amount_for_usd(
    env: &Env,
    target_usd_amount: i128,
    usd_decimals: u32,
    asset_price_usd_1e18: i128,
    pay_asset_decimals: u32,
) -> Result<i128, MuxCommonError> {
    if target_usd_amount <= 0 {
        return Err(MuxCommonError::InvalidAmount);
    }
    if asset_price_usd_1e18 <= 0 {
        return Err(MuxCommonError::InvalidPriceInput);
    }
    if usd_decimals > 18 || pay_asset_decimals > 18 {
        return Err(MuxCommonError::UnsupportedDecimals);
    }

    let usd_u = U256::from_u128(
        env,
        u128::try_from(target_usd_amount).map_err(|_| MuxCommonError::MathOverflow)?,
    );
    let price_scale_u = U256::from_u128(env, PRICE_SCALE as u128);
    let price_u = U256::from_u128(
        env,
        u128::try_from(asset_price_usd_1e18).map_err(|_| MuxCommonError::MathOverflow)?,
    );

    let pay_pow = checked_pow10_i128(pay_asset_decimals)? as u128;
    let usd_pow = checked_pow10_i128(usd_decimals)? as u128;

    let numerator = usd_u
        .mul(&price_scale_u)
        .mul(&U256::from_u128(env, pay_pow));
    let denominator = price_u.mul(&U256::from_u128(env, usd_pow));

    // Ceil division: (numerator + denominator - 1) / denominator so merchant is never shortchanged 1 stroop.
    let one = U256::from_u32(env, 1);
    let rounded_num = numerator.add(&denominator).sub(&one);
    let quoted = rounded_num.div(&denominator);

    u256_to_positive_i128(&quoted)
}

/// Split `gross` across `bps_weights` with strict conservation (`sum(payouts) == gross`).
///
/// Rules:
/// - `gross > 0`
/// - `1 <= bps_weights.len() <= MAX_SPLIT_RECIPIENTS`
/// - Every weight `> 0`, `sum(bps_weights) == 10_000`
/// - Rounding remainder (dust) is deterministically assigned to recipient index `0`.
pub fn compute_splits(
    env: &Env,
    gross: i128,
    bps_weights: &Vec<u32>,
) -> Result<Vec<i128>, MuxCommonError> {
    if gross <= 0 {
        return Err(MuxCommonError::InvalidAmount);
    }
    let count = bps_weights.len();
    if count == 0 || count > MAX_SPLIT_RECIPIENTS {
        return Err(MuxCommonError::InvalidSplitRule);
    }

    let mut bps_sum: u32 = 0;
    for i in 0..count {
        let w = bps_weights.get(i).ok_or(MuxCommonError::InvalidSplitRule)?;
        if w == 0 {
            return Err(MuxCommonError::InvalidSplitRule);
        }
        bps_sum = bps_sum
            .checked_add(w)
            .ok_or(MuxCommonError::InvalidSplitRule)?;
    }
    if bps_sum != BPS_DENOMINATOR {
        return Err(MuxCommonError::InvalidSplitRule);
    }

    let gross_u = U256::from_u128(
        env,
        u128::try_from(gross).map_err(|_| MuxCommonError::MathOverflow)?,
    );
    let denom_u = U256::from_u32(env, BPS_DENOMINATOR);

    let mut shares: Vec<i128> = Vec::new(env);
    let mut allocated: i128 = 0;

    for i in 0..count {
        let w = bps_weights.get(i).ok_or(MuxCommonError::InvalidSplitRule)?;
        let raw_share_u = gross_u.mul(&U256::from_u32(env, w)).div(&denom_u);
        // Share may legitimately be 0 for tiny gross amounts before dust allocation.
        let raw_share_bytes = raw_share_u.to_be_bytes();
        if raw_share_bytes.len() != 32 {
            return Err(MuxCommonError::MathOverflow);
        }
        let mut share_bytes = [0u8; 32];
        raw_share_bytes.copy_into_slice(&mut share_bytes);
        let share_u128 = u128::from_be_bytes([
            share_bytes[16],
            share_bytes[17],
            share_bytes[18],
            share_bytes[19],
            share_bytes[20],
            share_bytes[21],
            share_bytes[22],
            share_bytes[23],
            share_bytes[24],
            share_bytes[25],
            share_bytes[26],
            share_bytes[27],
            share_bytes[28],
            share_bytes[29],
            share_bytes[30],
            share_bytes[31],
        ]);
        let share = i128::try_from(share_u128).map_err(|_| MuxCommonError::MathOverflow)?;
        allocated = allocated
            .checked_add(share)
            .ok_or(MuxCommonError::MathOverflow)?;
        shares.push_back(share);
    }

    let dust = gross
        .checked_sub(allocated)
        .ok_or(MuxCommonError::MathOverflow)?;
    if dust > 0 {
        let first = shares.get(0).ok_or(MuxCommonError::InvalidSplitRule)?;
        let updated_first = first.checked_add(dust).ok_or(MuxCommonError::MathOverflow)?;
        shares.set(0, updated_first);
    }

    Ok(shares)
}

/// Compute the median of a non-empty bounded slice of strictly positive `i128` prices (max 16 feeds).
/// For even lengths, returns the exact integer midpoint `a + (b - a) / 2` (overflow-free).
pub fn compute_median_i128(prices: &[i128]) -> Result<i128, MuxCommonError> {
    let n = prices.len();
    if n == 0 || n > 16 {
        return Err(MuxCommonError::InvalidPriceInput);
    }

    let mut buf = [0i128; 16];
    let mut i = 0usize;
    while i < n {
        if prices[i] <= 0 {
            return Err(MuxCommonError::InvalidPriceInput);
        }
        buf[i] = prices[i];
        i += 1;
    }

    // Insertion sort on <= 16 elements (deterministic, zero allocation).
    let mut a = 1usize;
    while a < n {
        let key = buf[a];
        let mut b = a;
        while b > 0 && buf[b - 1] > key {
            buf[b] = buf[b - 1];
            b -= 1;
        }
        buf[b] = key;
        a += 1;
    }

    if n % 2 == 1 {
        Ok(buf[n / 2])
    } else {
        let lo = buf[(n / 2) - 1];
        let hi = buf[n / 2];
        let half_diff = hi
            .checked_sub(lo)
            .ok_or(MuxCommonError::MathOverflow)?
            / 2;
        lo.checked_add(half_diff).ok_or(MuxCommonError::MathOverflow)
    }
}

/// Compute absolute deviation in basis points between `price` and `reference` (`median`), rounded up.
/// Uses `U256` to avoid overflow on `1e18`-scaled prices.
pub fn deviation_bps(env: &Env, price: i128, reference: i128) -> Result<u32, MuxCommonError> {
    if price <= 0 || reference <= 0 {
        return Err(MuxCommonError::InvalidPriceInput);
    }
    let diff = if price >= reference {
        price
            .checked_sub(reference)
            .ok_or(MuxCommonError::MathOverflow)?
    } else {
        reference
            .checked_sub(price)
            .ok_or(MuxCommonError::MathOverflow)?
    };
    if diff == 0 {
        return Ok(0);
    }

    let diff_u = U256::from_u128(env, diff as u128);
    let ref_u = U256::from_u128(env, reference as u128);
    let bps_u = U256::from_u32(env, BPS_DENOMINATOR);
    let one = U256::from_u32(env, 1);

    // Ceil((diff * 10_000) / reference) so borderline violations are strictly caught.
    let num = diff_u.mul(&bps_u).add(&ref_u).sub(&one);
    let res = num.div(&ref_u);

    let val_i128 = u256_to_positive_i128(&res)?;
    u32::try_from(val_i128).map_err(|_| MuxCommonError::MathOverflow)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn split_assigns_dust_to_primary_recipient() {
        let env = Env::default();
        let mut weights = Vec::new(&env);
        weights.push_back(3334);
        weights.push_back(3333);
        weights.push_back(3333);

        let payouts = compute_splits(&env, 100, &weights).unwrap();
        assert_eq!(payouts.get(0).unwrap(), 34);
        assert_eq!(payouts.get(1).unwrap(), 33);
        assert_eq!(payouts.get(2).unwrap(), 33);
    }

    #[test]
    fn quote_asset_rounds_up_favoring_merchant() {
        let env = Env::default();
        // $10.00 USD (7 dec = 100_000_000) at XLM = $0.12 (1.2e17) -> 83.33333333... XLM -> ceil = 833_333_334 stroops
        let quoted = quote_asset_amount_for_usd(
            &env,
            100_000_000,
            7,
            120_000_000_000_000_000,
            7,
        )
        .unwrap();
        assert_eq!(quoted, 833_333_334);
    }

    #[test]
    fn median_and_deviation_work_for_odd_and_even() {
        let env = Env::default();
        assert_eq!(compute_median_i128(&[300, 100, 200]).unwrap(), 200);
        assert_eq!(compute_median_i128(&[100, 200]).unwrap(), 150);
        assert_eq!(deviation_bps(&env, 115, 100).unwrap(), 1500);
        assert_eq!(deviation_bps(&env, 100, 100).unwrap(), 0);
    }

    proptest! {
        #[test]
        fn prop_split_conservation(
            gross in 1i128..=1_000_000_000_000_000_000i128,
            w0 in 1u32..=9998u32,
            w1_frac in 1u32..=9999u32,
        ) {
            let env = Env::default();
            let remaining = BPS_DENOMINATOR - w0;
            let w1 = (w1_frac % remaining).max(1);
            let w2 = remaining - w1;
            let mut weights = Vec::new(&env);
            weights.push_back(w0);
            weights.push_back(w1);
            if w2 > 0 {
                weights.push_back(w2);
            }
            let payouts = compute_splits(&env, gross, &weights).unwrap();
            let mut sum = 0i128;
            for i in 0..payouts.len() {
                let p = payouts.get(i).unwrap();
                prop_assert!(p >= 0);
                sum += p;
            }
            prop_assert_eq!(sum, gross);
        }

        #[test]
        fn prop_median_within_min_max(
            a in 1i128..=10_000_000_000_000_000_000i128,
            b in 1i128..=10_000_000_000_000_000_000i128,
            c in 1i128..=10_000_000_000_000_000_000i128,
        ) {
            let m = compute_median_i128(&[a, b, c]).unwrap();
            let lo = a.min(b).min(c);
            let hi = a.max(b).max(c);
            prop_assert!(m >= lo && m <= hi);
        }
    }
}
