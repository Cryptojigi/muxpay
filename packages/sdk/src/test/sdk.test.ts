import test from "node:test";
import assert from "node:assert/strict";
import { StrKey } from "@stellar/stellar-sdk";
import {
  MuxKind,
  createVirtualAddress,
  decodeSacDepositEvent,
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
  TRELLIS_PQ_CONTEXT_STRING,
  MUXPAY_PQ_CONTEXT_STRING,
  TRELLIS_CCTP_HOOK_MAGIC,
  MUXPAY_CCTP_HOOK_MAGIC,
  TRELLIS_WEBHOOK_SIGNATURE_HEADER,
  MUXPAY_WEBHOOK_SIGNATURE_HEADER,
  buildWebhookRegistrationMessage,
  buildLegacyWebhookRegistrationMessage,
  signWebhookPayload,
  verifyWebhookSignature,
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

test("CAP-84 Rail B SAC transfer event decoder parses real Protocol 30 Testnet event (Ledger #6403524)", () => {
  // Exact RPC xdrFormat:"json" event from live Testnet tx c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff
  const realEvent = {
    id: "0027502926159323136-0000000000",
    ledger: 6403524,
    ledgerClosedAt: "2026-12-23T15:54:38Z",
    txHash: "c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff",
    contractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    topicJson: [
      { symbol: "transfer" },
      { address: "GAVJYC3LVL7ZFJECYWDNPNKTXGKHURNOFHJWMZFSBXOKH7R5NWXEX37N" },
      { address: "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ" },
      { string: "native" },
    ],
    valueJson: {
      map: [
        { key: { symbol: "amount" }, val: { i128: "30000000" } },
        { key: { symbol: "to_muxed_id" }, val: { u64: "1153202979583558633" } },
      ],
    },
  };

  const decoded = decodeSacDepositEvent(realEvent);
  assert.ok(decoded !== null);
  assert.equal(decoded.treasury, "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ");
  assert.equal(decoded.assetLabel, "XLM");
  assert.equal(decoded.amount, 30_000_000n);
  assert.equal(decoded.muxId.kind, MuxKind.VirtualAccount);
  assert.equal(decoded.muxId.splitRuleId, 1);
  assert.equal(decoded.muxId.entityId, 1001n);
  assert.equal(
    decoded.wAddress,
    "WBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEEEABAAAAAAAD5H2OO"
  );

  // Plain non-muxed transfer (no to_muxed_id) MUST return null
  const nonMuxed = decodeSacDepositEvent({
    ...realEvent,
    valueJson: { i128: "30000000" },
  });
  assert.equal(nonMuxed, null);
});

test("Webhook HMAC-SHA256 signing & constant-time verification rejects tampered or expired payloads", async () => {
  const secret = "whsec_unit_test_secret_0123456789abcdef";
  const body = JSON.stringify({ id: "evt_1", type: "payment.settled", amount: "30000000" });
  const ts = 1_798_041_500;

  const header = await signWebhookPayload(body, secret, ts);
  assert.match(header, /^t=\d+,v1=[0-9a-f]{64}$/);

  // Valid within 5-minute window
  assert.equal(
    await verifyWebhookSignature(body, header, secret, { nowUnixSeconds: ts + 60 }),
    true
  );

  // Tampered body MUST fail
  assert.equal(
    await verifyWebhookSignature(body.replace("30000000", "99999999"), header, secret, {
      nowUnixSeconds: ts + 60,
    }),
    false
  );

  // Wrong secret MUST fail
  assert.equal(
    await verifyWebhookSignature(body, header, "whsec_wrong_secret", {
      nowUnixSeconds: ts + 60,
    }),
    false
  );

  // Expired (> 300s) MUST fail
  assert.equal(
    await verifyWebhookSignature(body, header, secret, { nowUnixSeconds: ts + 301 }),
    false
  );
});

test("Trellis rebrand exports preserve on-chain wire constants and legacy aliases", () => {
  assert.equal(TRELLIS_PQ_CONTEXT_STRING, "MUXPAY_PQ_V2");
  assert.equal(MUXPAY_PQ_CONTEXT_STRING, TRELLIS_PQ_CONTEXT_STRING);
  assert.equal(TRELLIS_CCTP_HOOK_MAGIC, "MUXPAY01");
  assert.equal(MUXPAY_CCTP_HOOK_MAGIC, TRELLIS_CCTP_HOOK_MAGIC);
  assert.equal(TRELLIS_WEBHOOK_SIGNATURE_HEADER, "x-trellis-signature");
  assert.equal(MUXPAY_WEBHOOK_SIGNATURE_HEADER, "x-muxpay-signature");

  const params = {
    treasuryId: "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ",
    url: "https://example.com/webhooks/trellis",
    timestamp: 1798041500,
  };
  assert.ok(buildWebhookRegistrationMessage(params).startsWith("Trellis Webhook Registration\n"));
  assert.ok(buildLegacyWebhookRegistrationMessage(params).startsWith("MuxPay Webhook Registration\n"));
});
