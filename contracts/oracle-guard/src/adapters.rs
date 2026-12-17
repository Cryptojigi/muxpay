use muxpay_common::math::{scale_to_1e18, u256_to_positive_i128};
use soroban_sdk::{
    contracttype, vec, Address, Env, IntoVal, Symbol, Val, U256,
};

use crate::types::{ChaosFeedState, DataKey, FeedSampleStatus, FeedSource};

/// SEP-40 Asset enum matching Reflector Network on-chain XDR specification.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Sep40Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 PriceData struct matching Reflector Network (`timestamp` in SECONDS).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sep40PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// RedStone Multi-Feed `PriceData` struct matching live Testnet `contractspecv0`
/// on `CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`.
///
/// NOTE: `package_timestamp` and `write_timestamp` are in MILLISECONDS.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RedStonePriceData {
    pub package_timestamp: u64,
    pub price: U256,
    pub write_timestamp: u64,
}

/// Normalized feed reading returned by any adapter: `(price_1e18, timestamp_secs)`.
pub struct NormalizedSample {
    pub price_1e18: i128,
    pub timestamp_secs: u64,
}

/// Safely fetch and normalize a price from an external oracle adapter without propagating traps.
pub fn fetch_feed_sample(
    env: &Env,
    pair_id: &Symbol,
    source: &FeedSource,
) -> Result<NormalizedSample, FeedSampleStatus> {
    match source {
        FeedSource::ReflectorSep40(contract, symbol, decimals) => {
            let asset = Sep40Asset::Other(symbol.clone());
            let args: soroban_sdk::Vec<Val> = vec![env, asset.into_val(env)];
            let invoke_res = env.try_invoke_contract::<Option<Sep40PriceData>, soroban_sdk::Error>(
                contract,
                &Symbol::new(env, "lastprice"),
                args,
            );

            let maybe_data = match invoke_res {
                Ok(Ok(opt)) => opt,
                _ => return Err(FeedSampleStatus::CallFailed),
            };

            let data = match maybe_data {
                Some(d) => d,
                None => return Err(FeedSampleStatus::InvalidPrice),
            };

            let scaled = scale_to_1e18(data.price, *decimals)
                .map_err(|_| FeedSampleStatus::InvalidPrice)?;

            Ok(NormalizedSample {
                price_1e18: scaled,
                timestamp_secs: data.timestamp,
            })
        }

        FeedSource::RedStoneMultiFeed(contract, feed_id, decimals) => {
            let args: soroban_sdk::Vec<Val> = vec![env, feed_id.clone().into_val(env)];
            let invoke_res = env.try_invoke_contract::<RedStonePriceData, soroban_sdk::Error>(
                contract,
                &Symbol::new(env, "read_price_data_for_feed"),
                args,
            );

            let data = match invoke_res {
                Ok(Ok(d)) => d,
                _ => return Err(FeedSampleStatus::CallFailed),
            };

            let raw_i128 = u256_to_positive_i128(&data.price)
                .map_err(|_| FeedSampleStatus::InvalidPrice)?;
            let scaled = scale_to_1e18(raw_i128, *decimals)
                .map_err(|_| FeedSampleStatus::InvalidPrice)?;

            // CRITICAL: RedStone `package_timestamp` is in MILLISECONDS; normalize to SECONDS.
            let ts_secs = data.package_timestamp / 1_000;

            Ok(NormalizedSample {
                price_1e18: scaled,
                timestamp_secs: ts_secs,
            })
        }

        FeedSource::ChaosSandbox(slot_id) => {
            let key = DataKey::ChaosState(pair_id.clone(), *slot_id);
            let state: Option<ChaosFeedState> = env.storage().persistent().get(&key);
            let st = match state {
                Some(s) if s.enabled => s,
                _ => return Err(FeedSampleStatus::Disabled),
            };
            if st.price_1e18 <= 0 {
                return Err(FeedSampleStatus::InvalidPrice);
            }
            Ok(NormalizedSample {
                price_1e18: st.price_1e18,
                timestamp_secs: st.timestamp_secs,
            })
        }
    }
}
