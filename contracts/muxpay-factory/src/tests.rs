#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

extern crate std;

use ml_dsa::{Keypair, MlDsa65, SigningKey};
use muxpay_treasury_v1::types::{AllowedAsset, SplitLeg};
use muxpay_treasury_v1::MuxPayTreasuryClient as TreasuryV1Client;
use muxpay_treasury_v2::errors::TreasuryError as TreasuryV2Error;
use muxpay_treasury_v2::types::SplitLeg as SplitLegV2;
use muxpay_treasury_v2::{MuxPayTreasuryV2Client as TreasuryV2Client, PQ_CONTEXT_BYTES};
use soroban_sdk::{
    symbol_short,
    testutils::Address as _,
    vec, Address, BytesN, Env, String,
};

use crate::{MuxPayFactory, MuxPayFactoryClient};

fn load_compiled_wasm(filename: &str) -> std::vec::Vec<u8> {
    let mut candidates = std::vec::Vec::new();
    if let Ok(target_dir) = std::env::var("CARGO_TARGET_DIR") {
        candidates.push(
            std::path::PathBuf::from(target_dir)
                .join("wasm32v1-none/release")
                .join(filename),
        );
    }
    candidates.push(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join("target")
            .join("wasm32v1-none/release")
            .join(filename),
    );
    candidates.push(
        std::path::PathBuf::from("target")
            .join("wasm32v1-none/release")
            .join(filename),
    );
    if let Ok(home) = std::env::var("HOME") {
        candidates.push(
            std::path::PathBuf::from(home)
                .join(".cache/muxpay-target/wasm32v1-none/release")
                .join(filename),
        );
    }

    for path in &candidates {
        if let Ok(bytes) = std::fs::read(path) {
            return bytes;
        }
    }

    panic!(
        "Failed to read compiled Wasm {:?} (checked {:?}) — run `bash scripts/build-wasm.sh` first.",
        filename, candidates
    );
}

#[test]
fn full_wasm_cap85_fleet_upgrade_cap86_sparse_migration_and_cap87_ml_dsa_65() {
    let env = Env::default();
    env.mock_all_auths();

    // 1. Upload REAL compiled Protocol 30 Wasm binaries (`v1` and `v2`)
    let v1_wasm = load_compiled_wasm("muxpay_treasury_v1.wasm");
    let v2_wasm = load_compiled_wasm("muxpay_treasury_v2.wasm");
    let v1_hash = env.deployer().upload_contract_wasm(v1_wasm.as_slice());
    let v2_hash = env.deployer().upload_contract_wasm(v2_wasm.as_slice());

    let admin = Address::generate(&env);
    let oracle_guard = Address::generate(&env);
    let cctp_adapter = Address::generate(&env);

    // 2. Deploy MuxPayFactory with CAP-85 Shared Executable Beacon pointing to v1
    let factory_id = env.register(
        MuxPayFactory,
        (
            &admin,
            &oracle_guard,
            &cctp_adapter,
            &String::from_str(&env, "treasury_stable"),
            &v1_hash,
        ),
    );
    let factory = MuxPayFactoryClient::new(&env, &factory_id);

    // 3. Deploy TWO separate merchant treasuries pointing to the single shared CAP-85 beacon
    let merchant_a = Address::generate(&env);
    let merchant_b = Address::generate(&env);
    let treasury_a_id = factory.create_treasury(&merchant_a, &BytesN::from_array(&env, &[1u8; 32]));
    let treasury_b_id = factory.create_treasury(&merchant_b, &BytesN::from_array(&env, &[2u8; 32]));

    assert!(factory.is_registered_treasury(&treasury_a_id));
    assert!(factory.is_registered_treasury(&treasury_b_id));

    let ta_v1 = TreasuryV1Client::new(&env, &treasury_a_id);
    let tb_v1 = TreasuryV1Client::new(&env, &treasury_b_id);
    assert_eq!(ta_v1.impl_version(), 1);
    assert_eq!(tb_v1.impl_version(), 1);

    // 4. Write v1 state (split rule + allowed asset + Invoice #1042) on Treasury A
    let usdc_id = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let dest_1 = Address::generate(&env);
    let dest_2 = Address::generate(&env);

    ta_v1.set_allowed_asset(&AllowedAsset {
        asset: usdc_id.clone(),
        code: symbol_short!("USDC"),
        issuer_hash: BytesN::from_array(&env, &[7u8; 32]),
        decimals: 7,
        oracle_pair_id: None,
        allow_clawback: false,
        enabled: true,
    });
    ta_v1.upsert_split_rule(
        &1,
        &vec![
            &env,
            SplitLeg {
                recipient: dest_1.clone(),
                bps: 9000,
            },
            SplitLeg {
                recipient: dest_2.clone(),
                bps: 1000,
            },
        ],
        &true,
    );
    let legacy_mux_id = ta_v1.create_invoice(&1, &1042, &usdc_id, &500_000_000, &false, &0);

    // 5. CAP-85 ATOMIC FLEET UPGRADE (1 single tx upgrades BOTH Treasury A and Treasury B to v2!)
    factory.upgrade_fleet(&v2_hash, &2);
    assert_eq!(factory.config().current_version, 2);

    let ta_v2 = TreasuryV2Client::new(&env, &treasury_a_id);
    let tb_v2 = TreasuryV2Client::new(&env, &treasury_b_id);
    assert_eq!(ta_v2.impl_version(), 2);
    assert_eq!(tb_v2.impl_version(), 2);

    // 6. CAP-86 SPARSE-MAP ZERO-MIGRATION PROOF:
    // Legacy v1 Config & InvoiceRecord unpack cleanly under v2 with new Option<T> fields == None!
    let evolved_cfg = ta_v2.config();
    assert_eq!(evolved_cfg.owner, merchant_a);
    assert_eq!(evolved_cfg.pq_public_key, None);
    assert_eq!(evolved_cfg.pq_nonce, None);

    let evolved_inv = ta_v2.get_invoice(&legacy_mux_id);
    assert_eq!(evolved_inv.expected_amount, 500_000_000);
    assert_eq!(evolved_inv.memo_tag, None);

    // 7. CAP-87 NIST FIPS 204 ML-DSA-65 POST-QUANTUM POLICY GUARD PROOF:
    let seed = [0x42u8; 32].into();
    let ssk = SigningKey::<MlDsa65>::from_seed(&seed);
    let vk_encoded = ssk.verifying_key().encode();
    let mut vk_arr = [0u8; 1952];
    vk_arr.copy_from_slice(vk_encoded.as_slice());
    let pk_bytes = BytesN::from_array(&env, &vk_arr);

    let initial_nonce = ta_v2.enable_pq_guard(&pk_bytes, &1_000_000_000);
    assert_eq!(initial_nonce, 0);

    // Classical split-rule mutation MUST now be rejected!
    let new_legs = vec![
        &env,
        SplitLegV2 {
            recipient: dest_1.clone(),
            bps: 8000,
        },
        SplitLegV2 {
            recipient: dest_2.clone(),
            bps: 2000,
        },
    ];
    assert_eq!(
        ta_v2.try_upsert_split_rule(&1, &new_legs, &true),
        Err(Ok(TreasuryV2Error::PostQuantumAuthRequired))
    );

    // Sign the canonical payload with FIPS 204 ML-DSA-65 + mandatory 4th-arg context `MUXPAY_PQ_V2`
    let payload_soroban = ta_v2.pq_split_rule_payload(&1, &new_legs, &true, &0);
    let mut payload_vec = std::vec![0u8; payload_soroban.len() as usize];
    payload_soroban.copy_into_slice(&mut payload_vec);

    let sig = ssk
        .expanded_key()
        .sign_deterministic(&payload_vec, PQ_CONTEXT_BYTES)
        .expect("ml-dsa-65 deterministic sign");
    let sig_encoded = sig.encode();
    let mut sig_arr = [0u8; 3309];
    sig_arr.copy_from_slice(sig_encoded.as_slice());
    let sig_bytes = BytesN::from_array(&env, &sig_arr);

    // Native Stellar Core Protocol 30 CAP-87 `ml_dsa_65_verify` accepts the signature!
    let next_nonce = ta_v2.upsert_split_rule_pq(&1, &new_legs, &true, &0, &sig_bytes);
    assert_eq!(next_nonce, 1);
    assert_eq!(ta_v2.get_split_rule(&1).legs.get(0).unwrap().bps, 8000);

    // Replay of nonce 0 MUST fail!
    assert_eq!(
        ta_v2.try_upsert_split_rule_pq(&1, &new_legs, &true, &0, &sig_bytes),
        Err(Ok(TreasuryV2Error::InvalidPostQuantumNonce))
    );
}
