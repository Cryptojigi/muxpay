import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  TRELLIS_WEBHOOK_SIGNATURE_HEADER,
  buildWebhookRegistrationMessage,
  verifyWebhookSignature,
} from "@trellis/sdk";
import { loadConfig } from "../config.js";
import { inspectAssetSafety } from "../horizon.js";
import { buildRpcFilterBatches, type IndexedEvent } from "../indexer.js";
import { getLiveOracleSnapshots } from "../oracles.js";
import {
  AutoReconciler,
  buildReconcileDirectDepositArgs,
  computeDirectDepositTxRef,
  type ReconcileSubmissionInput,
} from "../reconciler.js";
import {
  WebhookDispatcher,
  assertSafeWebhookUrl,
  isBlockedIpAddress,
} from "../webhooks.js";

test("HybridEventIndexer filter batcher handles >5 watched contracts and emits topic-filtered SAC queries", () => {
  const mkContract = (fill: number) => StrKey.encodeContract(Buffer.alloc(32, fill));
  const contracts = [1, 2, 3, 4, 5, 6, 7, 8].map(mkContract);
  const treasuries = [10, 11, 12, 13, 14].map(mkContract);
  const sacs = [20, 21].map(mkContract);

  const batches = buildRpcFilterBatches(contracts, treasuries, sacs);
  // 2 contract chunks (5 + 3) + 5 topic-filtered SAC filters = 7 filters -> 2 RPC batches (5 + 2)
  assert.equal(batches.length, 2);
  assert.equal(batches[0]?.length, 5);
  assert.equal(batches[1]?.length, 2);

  // Verify ZERO watched contracts were truncated
  const coveredContracts = batches
    .flat()
    .filter((f) => !f.topics)
    .flatMap((f) => f.contractIds);
  assert.deepEqual(new Set(coveredContracts), new Set(contracts));

  // Verify every watched treasury gets a dedicated topic-filtered SAC filter ["transfer", "*", Address(t), "*"]
  const sacFilters = batches.flat().filter((f) => Array.isArray(f.topics));
  assert.equal(sacFilters.length, treasuries.length);
  for (const sf of sacFilters) {
    assert.deepEqual(sf.contractIds, sacs);
    assert.equal(sf.topics?.[0]?.length, 4);
    assert.equal(sf.topics?.[0]?.[1], "*");
    assert.equal(sf.topics?.[0]?.[3], "*");
  }
});

test("AutoReconciler builds deterministic tx_ref, deduplicates retries, and treats DepositAlreadyClaimed (#219) as success", async () => {
  const tmpState = path.join(os.tmpdir(), `trellis-reconciler-test-${Date.now()}.json`);
  const cfg = {
    ...loadConfig(),
    reconcilerSecret: "",
    reconcileTreasuries: ["CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ"],
    reconcilerStateFile: tmpState,
  };
  const reconcilerPub = Keypair.random().publicKey();
  const submitted: ReconcileSubmissionInput[] = [];

  const reconciler = new AutoReconciler(cfg, {
    reconcilerPubkeyOverride: reconcilerPub,
    baseBackoffMs: 0,
    submitter: async (input) => {
      submitted.push(input);
      // Verify Soroban ScVal args compile cleanly without throwing
      const args = buildReconcileDirectDepositArgs(input);
      assert.equal(args.length, 5);
      return { reconcileTxHash: "mock_reconcile_tx_hash_01", ledger: 6403550 };
    },
  });

  const sampleEvent: IndexedEvent = {
    id: "0027502926159323136-0000000000",
    ledger: 6403524,
    ledgerCloseTimeMs: 1798041278000,
    ledgerClosedAt: "2026-12-23T15:54:38Z",
    txHash: "c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff",
    contractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    treasuryId: "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ",
    eventKind: "direct_deposit",
    topicSummary: ["transfer"],
    valueJson: null,
    rawType: "contract",
    directDeposit: {
      treasury: "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ",
      from: "GAVJYC3LVL7ZFJECYWDNPNKTXGKHURNOFHJWMZFSBXOKH7R5NWXEX37N",
      assetContractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      assetLabel: "XLM",
      amount: "30000000",
      muxIdRaw: "1153202979583558633",
      kind: 1,
      splitRuleId: 1,
      entityId: "1001",
      wAddress: "WBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEEEABAAAAAAAD5H2OO",
    },
  };

  // First call submits once with exact deterministic tx_ref
  const r1 = await reconciler.handleIndexedEvent(sampleEvent);
  assert.equal(r1?.status, "reconciled");
  assert.equal(submitted.length, 1);
  assert.equal(
    submitted[0]?.txRefHex,
    computeDirectDepositTxRef(sampleEvent.txHash, sampleEvent.id).toString("hex")
  );
  assert.equal(submitted[0]?.amount, 30_000_000n);

  // Duplicate event MUST NOT submit a second time
  const r2 = await reconciler.handleIndexedEvent(sampleEvent);
  assert.equal(r2?.status, "reconciled");
  assert.equal(submitted.length, 1);

  // DepositAlreadyClaimed (#219) on a fresh event MUST resolve cleanly as already_claimed
  const alreadyClaimedReconciler = new AutoReconciler(
    { ...cfg, reconcilerStateFile: `${tmpState}.2` },
    {
      reconcilerPubkeyOverride: reconcilerPub,
      baseBackoffMs: 0,
      submitter: async () => {
        throw new Error("HostError: Error(Contract, #219)");
      },
    }
  );
  const r3 = await alreadyClaimedReconciler.handleIndexedEvent({
    ...sampleEvent,
    id: "0027502926159323136-0000000001",
  });
  assert.equal(r3?.status, "already_claimed");

  fs.rmSync(tmpState, { force: true });
  fs.rmSync(`${tmpState}.2`, { force: true });
});

test("WebhookDispatcher enforces owner SEP-53 signature, resolved-IP SSRF guard, per-endpoint secrets, and live HMAC delivery", async () => {
  // 1. SSRF IP range checks
  assert.equal(isBlockedIpAddress("127.0.0.1"), true);
  assert.equal(isBlockedIpAddress("169.254.169.254"), true);
  assert.equal(isBlockedIpAddress("10.0.0.12"), true);
  assert.equal(isBlockedIpAddress("192.168.1.4"), true);
  assert.equal(isBlockedIpAddress("::1"), true);
  assert.equal(isBlockedIpAddress("::ffff:127.0.0.1"), true);
  assert.equal(isBlockedIpAddress("93.184.216.34"), false);

  await assert.rejects(() => assertSafeWebhookUrl("http://example.com/hook", false), /https/);
  await assert.rejects(() => assertSafeWebhookUrl("https://169.254.169.254/latest", false), /blocked/);
  await assert.rejects(() => assertSafeWebhookUrl("https://127.0.0.1/hook", false), /blocked/);

  // 2. Spin up local ephemeral webhook receiver
  let receivedBody = "";
  let receivedSig = "";
  const receiver = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on("end", () => {
      receivedBody = Buffer.concat(chunks).toString("utf8");
      receivedSig = String(req.headers[TRELLIS_WEBHOOK_SIGNATURE_HEADER] ?? "");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ received: true }));
    });
  });

  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  const addr = receiver.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const hookUrl = `http://127.0.0.1:${port}/trellis-hook`;

  const tmpWebhooks = path.join(os.tmpdir(), `trellis-webhooks-test-${Date.now()}.json`);
  const ownerKp = Keypair.random();
  const attackerKp = Keypair.random();
  const treasuryId = "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ";

  const dispatcher = new WebhookDispatcher(
    {
      ...loadConfig(),
      allowLocalWebhooks: true,
      webhooksStateFile: tmpWebhooks,
    },
    {
      baseBackoffMs: 0,
      ownerLookup: async () => ownerKp.publicKey(),
    }
  );

  try {
    const ts = Math.floor(Date.now() / 1000);
    const msg = buildWebhookRegistrationMessage({ treasuryId, url: hookUrl, timestamp: ts });
    const sep53Hash = crypto.createHash("sha256").update(`Stellar Signed Message:\n${msg}`, "utf8").digest();

    // Non-owner MUST be rejected
    await assert.rejects(
      () =>
        dispatcher.registerEndpoint({
          treasuryId,
          url: hookUrl,
          ownerAddress: attackerKp.publicKey(),
          timestamp: ts,
          signature: Buffer.from(attackerKp.sign(sep53Hash)).toString("base64"),
        }),
      /not the on-chain owner/i
    );

    // Real owner registration succeeds and returns per-endpoint whsec_ secret ONCE
    const { endpoint, secret } = await dispatcher.registerEndpoint({
      treasuryId,
      url: hookUrl,
      ownerAddress: ownerKp.publicKey(),
      timestamp: ts,
      signature: Buffer.from(ownerKp.sign(sep53Hash)).toString("base64"),
    });
    assert.ok(secret.startsWith("whsec_"));
    assert.equal(endpoint.treasuryId, treasuryId);

    // Public list MUST NEVER expose the signing secret
    const listed = dispatcher.listEndpoints(treasuryId);
    assert.equal(listed.length, 1);
    assert.equal("secret" in (listed[0] as unknown as Record<string, unknown>), false);

    // Dispatch live indexed direct deposit -> receiver gets valid HMAC-SHA256 signature
    const logs = await dispatcher.handleIndexedEvent({
      id: "0027502926159323136-0000000000",
      ledger: 6403524,
      ledgerCloseTimeMs: Date.now(),
      ledgerClosedAt: new Date().toISOString(),
      txHash: "c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff",
      contractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      treasuryId,
      eventKind: "direct_deposit",
      topicSummary: ["transfer"],
      valueJson: null,
      rawType: "contract",
      directDeposit: {
        treasury: treasuryId,
        from: "GAVJYC3LVL7ZFJECYWDNPNKTXGKHURNOFHJWMZFSBXOKH7R5NWXEX37N",
        assetContractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
        assetLabel: "XLM",
        amount: "30000000",
        muxIdRaw: "1153202979583558633",
        kind: 1,
        splitRuleId: 1,
        entityId: "1001",
        wAddress: "WBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEEEABAAAAAAAD5H2OO",
      },
    });

    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.status, "delivered");
    assert.equal(logs[0]?.httpCode, 200);
    assert.ok(receivedBody.includes("\"deposit.detected\""));
    assert.equal(await verifyWebhookSignature(receivedBody, receivedSig, secret), true);
  } finally {
    await new Promise<void>((resolve) => receiver.close(() => resolve()));
    fs.rmSync(tmpWebhooks, { force: true });
  }
});

test("Horizon Asset Safety Inspector verifies native XLM & live Testnet USDC flags", async () => {
  const cfg = loadConfig();

  const xlm = await inspectAssetSafety(cfg.horizonUrl, cfg.networkPassphrase, "XLM", null);
  assert.equal(xlm.isNative, true);
  assert.equal(xlm.riskLevel, "LOW");
  assert.equal(xlm.sacContractId, "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");

  // Official Circle Testnet USDC issuer
  const usdcIssuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
  const usdc = await inspectAssetSafety(cfg.horizonUrl, cfg.networkPassphrase, "USDC", usdcIssuer);
  assert.equal(usdc.sacContractId, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  assert.equal(typeof usdc.flags.authClawbackEnabled, "boolean");
  console.log("LIVE_USDC_SAFETY:", { sac: usdc.sacContractId, flags: usdc.flags, risk: usdc.riskLevel });
});

test("Live Multi-Oracle telemetry returns live Reflector + RedStone XLM/USD & USDC/USD quorum", async () => {
  const cfg = loadConfig();
  const snaps = await getLiveOracleSnapshots(cfg);
  assert.equal(snaps.length, 2);
  for (const s of snaps) {
    assert.equal(s.quorumMet, true, `Expected 2-provider quorum for ${s.pair}`);
    assert.ok(s.medianUsd !== null && s.medianUsd > 0);
    assert.ok(s.spreadBps !== null && s.spreadBps < 500);
  }
  console.log("LIVE_ORACLE_SNAPSHOTS:", snaps);
});
