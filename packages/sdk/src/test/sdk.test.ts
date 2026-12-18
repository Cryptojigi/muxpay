import test from "node:test";
import assert from "node:assert/strict";
import { StrKey } from "@stellar/stellar-sdk";
import {
  MuxKind,
  createVirtualAddress,
  inspectVirtualAddress,
  encodeMuxId,
  decodeMuxId,
  MAX_SPLIT_RULE_ID,
  MAX_ENTITY_ID,
  buildCctpHookData,
  parseCctpHookData,
  stellarContractToBytes32,
  generateMlDsa65Keypair,
  signMlDsa65PolicyPayload,
  verifyMlDsa65PolicyPayload,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  STELLAR_TESTNET,
} from "../index.js";

test("CAP-84 W... Muxed Contract encoding & bit-packed MuxId round-trip", () => {
  const contractId = STELLAR_TESTNET.usdcSac;
  const created = createVirtualAddress(contractId, MuxKind.Invoice, 12, 1042n);
  assert.equal(created.wAddress.length, 69);
  assert.equal(created.wAddress[0], "W");

  const inspected = inspectVirtualAddress(created.wAddress);
  assert.equal(inspected.contractId, contractId);
  assert.equal(inspected.muxId.kind, MuxKind.Invoice);
  assert.equal(inspected.muxId.splitRuleId, 12);
  assert.equal(inspected.muxId.entityId, 1042n);

  // Boundary max values
  const maxRaw = encodeMuxId(MuxKind.CctpRoute, MAX_SPLIT_RULE_ID, MAX_ENTITY_ID);
  const maxDec = decodeMuxId(maxRaw);
  assert.equal(maxDec.kind, MuxKind.CctpRoute);
  assert.equal(maxDec.splitRuleId, MAX_SPLIT_RULE_ID);
  assert.equal(maxDec.entityId, MAX_ENTITY_ID);

  // Cross-language vector: contract = [0x42; 32], mux_id = 0x0123456789ABCDEF
  const vecContract = StrKey.encodeContract(Buffer.alloc(32, 0x42));
  const vecW = StrKey.encodeMuxedContract(
    Buffer.concat([
      Buffer.alloc(32, 0x42),
      Buffer.from([0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]),
    ])
  );
  assert.equal(vecW.length, 69);
  assert.equal(vecW[0], "W");
  console.log("CROSS_LANG_VECTOR:", { vecContract, vecW });
});

test("Circle CCTP V2 MUXPAY01 hookData build & parse round-trip", () => {
  const { wAddress } = createVirtualAddress(
    STELLAR_TESTNET.cctpForwarder,
    MuxKind.CctpRoute,
    1,
    777n
  );
  const hook = buildCctpHookData(wAddress);
  assert.equal(hook.length, 79);
  assert.equal(parseCctpHookData(hook), wAddress);

  const b32 = stellarContractToBytes32(STELLAR_TESTNET.cctpTokenMessengerMinter);
  assert.equal(b32.length, 66);
  assert.ok(b32.startsWith("0x"));
});

test("CAP-87 NIST FIPS 204 ML-DSA-65 keygen, context-bound sign, and verify", () => {
  const kp = generateMlDsa65Keypair();
  assert.equal(kp.publicKey.length, ML_DSA_65_PUBLIC_KEY_BYTES);

  const payload = new TextEncoder().encode("SPLIT_RULE_V2:test-payload");
  const sig = signMlDsa65PolicyPayload(payload, kp.secretKey);
  assert.equal(sig.length, ML_DSA_65_SIGNATURE_BYTES);

  assert.equal(verifyMlDsa65PolicyPayload(payload, sig, kp.publicKey), true);
  // Wrong context MUST fail verification
  assert.equal(
    verifyMlDsa65PolicyPayload(payload, sig, kp.publicKey, new TextEncoder().encode("WRONG_CTX")),
    false
  );
});
