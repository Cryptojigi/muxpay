#![no_main]

use libfuzzer_sys::fuzz_target;
use muxpay_common::strkey::{
    decode_contract_strkey, decode_muxed_contract_strkey, encode_muxed_contract_strkey,
};

fuzz_target!(|data: &[u8]| {
    // 1. Arbitrary bytes must never panic in either decoder.
    let _ = decode_muxed_contract_strkey(data);
    let _ = decode_contract_strkey(data);

    // 2. Validly encoded W... strkeys must always round-trip losslessly.
    if data.len() >= 40 {
        let mut contract = [0u8; 32];
        contract.copy_from_slice(&data[0..32]);
        let mux_id = u64::from_be_bytes([
            data[32], data[33], data[34], data[35], data[36], data[37], data[38], data[39],
        ]);
        let w = encode_muxed_contract_strkey(&contract, mux_id);
        let decoded = decode_muxed_contract_strkey(&w).expect("encoded W... must always decode");
        assert_eq!(decoded, (contract, mux_id));
    }
});
