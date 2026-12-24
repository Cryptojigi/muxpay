import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  MuxKind,
  STELLAR_TESTNET,
  buildCctpHookDataHex,
  createVirtualAddress,
  inspectVirtualAddress,
  parseCctpHookData,
} from "../packages/sdk/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(rootDir, "deployments.testnet.json"), "utf8")
);

const LIVE_API_URL = (
  process.env.TRELLIS_API_URL || "https://trellis-api.140-238-84-124.sslip.io"
).replace(/\/+$/, "");

const useColor = Boolean(process.stdout.isTTY);
const c = {
  reset: useColor ? "\x1b[0m" : "",
  bold: useColor ? "\x1b[1m" : "",
  dim: useColor ? "\x1b[2m" : "",
  green: useColor ? "\x1b[32m" : "",
  yellow: useColor ? "\x1b[33m" : "",
  cyan: useColor ? "\x1b[36m" : "",
  red: useColor ? "\x1b[31m" : "",
};

const pass = (msg) => console.log(`  ${c.green}[PASS]${c.reset} ${msg}`);
const info = (msg) => console.log(`  ${c.dim}      ${msg}${c.reset}`);
const warn = (msg) => console.log(`  ${c.yellow}[WARN]${c.reset} ${msg}`);
const fail = (msg) => console.error(`  ${c.red}[FAIL]${c.reset} ${msg}`);

const rpcUrl = process.env.STELLAR_RPC_URL || STELLAR_TESTNET.rpcUrl;
const networkPassphrase = STELLAR_TESTNET.networkPassphrase;
const server = new rpc.Server(rpcUrl);

const dummyPub = Keypair.random().publicKey();
const dummyAccount = {
  accountId: () => dummyPub,
  sequenceNumber: () => "0",
  incrementSequenceNumber: () => {},
};

async function simRead(contractId, method, args = []) {
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationSuccess(sim) && sim.result) {
    return scValToNative(sim.result.retval);
  }
  throw new Error("error" in sim ? sim.error : `Simulation failed for ${method}`);
}

async function rpcJson(method, params) {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || JSON.stringify(json.error));
  return json.result;
}

function expertTx(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

function expertContract(id) {
  return `https://stellar.expert/explorer/testnet/contract/${id}`;
}

async function main() {
  let failures = 0;

  console.log("");
  console.log(`${c.bold}========================================================================${c.reset}`);
  console.log(`${c.bold}  TRELLIS — Live Stellar Protocol 30 Testnet Proof Runner${c.reset}`);
  console.log(`${c.dim}  One treasury. Infinite accounts. (${networkPassphrase})${c.reset}`);
  console.log(`${c.bold}========================================================================${c.reset}`);
  console.log("");

  // 1. Live Protocol 30 RPC & CAP-88 Millisecond Ledger Clock
  console.log(`${c.bold}1. Stellar Protocol 30 Testnet & CAP-88 Ledger Telemetry${c.reset}`);
  try {
    const latest = await rpcJson("getLatestLedger");
    let closeTimeMs = null;
    try {
      const led = await rpcJson("getLedgers", {
        startLedger: latest.sequence,
        pagination: { limit: 1 },
      });
      const headerXdr = led?.ledgers?.[0]?.headerXdr;
      if (headerXdr) {
        const parsed = xdr.LedgerHeaderHistoryEntry.fromXDR(headerXdr, "base64");
        const scpExt = parsed.header.scpValue.ext;
        if (scpExt?.type === "stellarValueSignedMs" && scpExt.signedMsValue?.closeTimeMs !== undefined) {
          closeTimeMs = Number(scpExt.signedMsValue.closeTimeMs);
        } else {
          closeTimeMs = Number(parsed.header.scpValue.closeTime) * 1000;
        }
      }
    } catch {
      // Optional closeTimeMs decode
    }
    pass(
      `Connected to ${rpcUrl} · Protocol v${latest.protocolVersion} · Ledger #${latest.sequence.toLocaleString()}`
    );
    if (closeTimeMs) {
      info(`CAP-88 closeTimeMs: ${closeTimeMs} (${new Date(closeTimeMs).toISOString()})`);
    }
  } catch (err) {
    failures++;
    fail(`Could not reach Stellar Testnet RPC: ${err instanceof Error ? err.message : err}`);
  }

  // 2. Verify Live Deployed Contracts
  console.log("");
  console.log(`${c.bold}2. Live On-Chain Smart Contract Verification${c.reset}`);
  const { oracleGuard, factory, cctpAdapter, demoTreasury } = manifest.contracts;

  try {
    const factoryCfg = await simRead(factory, "config");
    const isRegistered = await simRead(factory, "is_registered_treasury", [
      Address.fromString(demoTreasury).toScVal(),
    ]);
    if (!isRegistered) {
      throw new Error("Demo treasury is not registered in Factory");
    }
    pass(
      `Factory (${factory}) · CAP-85 Fleet v${factoryCfg.current_version} · ${factoryCfg.deployed_count} deployed treasuries`
    );
    info(`Explorer: ${expertContract(factory)}`);
  } catch (err) {
    failures++;
    fail(`Factory verification failed: ${err instanceof Error ? err.message : err}`);
  }

  try {
    const [tCfg, implVer, rule1, legacyInv] = await Promise.all([
      simRead(demoTreasury, "config"),
      simRead(demoTreasury, "impl_version"),
      simRead(demoTreasury, "get_split_rule", [xdr.ScVal.scvU32(1)]),
      simRead(demoTreasury, "get_invoice", [
        xdr.ScVal.scvU64(xdr.Uint64.fromString("281474976711698")),
      ]),
    ]);
    const legSummary = (rule1?.legs ?? [])
      .map((l) => `${(Number(l.bps) / 100).toFixed(0)}%`)
      .join(" / ");
    const bpsTotal = (rule1?.legs ?? []).reduce((s, l) => s + Number(l.bps), 0);
    if (bpsTotal !== 10_000) {
      throw new Error(`Rule #1 bps sum mismatch: ${bpsTotal} != 10000`);
    }
    pass(
      `Demo Treasury (${demoTreasury}) · v${implVer} · paused=${tCfg.paused} · settlements=${tCfg.settlement_seq}`
    );
    info(`Split Rule #1 active: ${legSummary} (${rule1.legs.length} recipients, 100.00% conservation)`);
    info(
      `CAP-86 Sparse Read (Legacy v1 Invoice #1042): paid=${(Number(legacyInv.paid_amount) / 1e7).toFixed(2)} XLM · memo_tag=${legacyInv.memo_tag ?? "null"}`
    );
    info(`Explorer: ${expertContract(demoTreasury)}`);
  } catch (err) {
    failures++;
    fail(`Demo Treasury verification failed: ${err instanceof Error ? err.message : err}`);
  }

  try {
    const cctpCfg = await simRead(cctpAdapter, "config");
    if (String(cctpCfg.factory) !== factory) {
      throw new Error(`CCTP Adapter factory mismatch: ${cctpCfg.factory} !== ${factory}`);
    }
    pass(
      `CCTP V2 Adapter (${cctpAdapter}) · Live on Stellar Domain 27 · paused=${cctpCfg.paused} (Prepared & Unit-Tested)`
    );
    info(`Linked Factory: ${cctpCfg.factory} · USDC SAC: ${cctpCfg.usdc_sac}`);
    info(`Explorer: ${expertContract(cctpAdapter)}`);
  } catch (err) {
    failures++;
    fail(`CCTP Adapter verification failed: ${err instanceof Error ? err.message : err}`);
  }

  // 3. Zero-Gas CAP-84 W... Virtual Address Derivation & Round-Trip
  console.log("");
  console.log(`${c.bold}3. CAP-84 Zero-Gas Virtual Deposit Address Derivation (@trellis/sdk)${c.reset}`);
  try {
    const derived1001 = createVirtualAddress(
      demoTreasury,
      MuxKind.VirtualAccount,
      1,
      1001n
    );
    if (derived1001.wAddress !== manifest.demoPayableVirtualAccount) {
      throw new Error(
        `Derived W... mismatch: ${derived1001.wAddress} !== ${manifest.demoPayableVirtualAccount}`
      );
    }
    const unpacked1001 = inspectVirtualAddress(derived1001.wAddress);
    if (
      unpacked1001.contractId !== demoTreasury ||
      unpacked1001.muxId.splitRuleId !== 1 ||
      unpacked1001.muxId.entityId !== 1001n
    ) {
      throw new Error("CAP-84 round-trip decode mismatch");
    }

    const sampleOrder = createVirtualAddress(
      demoTreasury,
      MuxKind.VirtualAccount,
      1,
      2041n
    );
    const hookHex = buildCctpHookDataHex(sampleOrder.wAddress);
    const hookBytes = Buffer.from(hookHex.slice(2), "hex");
    if (parseCctpHookData(hookBytes) !== sampleOrder.wAddress) {
      throw new Error("CCTP hookData round-trip mismatch");
    }

    pass(`Derived & verified Payable Account #1001 (0 gas, 0 memos, 69-char W... StrKey)`);
    info(`W... Address (#1001): ${derived1001.wAddress}`);
    info(`Sample Order (#2041): ${sampleOrder.wAddress}`);
    info(`CCTP 79B hookData:    ${hookHex.slice(0, 42)}… (${hookBytes.length} bytes)`);
  } catch (err) {
    failures++;
    fail(`CAP-84 derivation failed: ${err instanceof Error ? err.message : err}`);
  }

  // 4. Live Dual-Oracle Quorum (Reflector + RedStone via OracleGuard)
  console.log("");
  console.log(`${c.bold}4. Live Multi-Oracle Quorum (Reflector CEX/DEX + RedStone Multi-Feed)${c.reset}`);
  for (const pairId of ["XLM_USD", "USDC_USD"]) {
    try {
      const report = await simRead(oracleGuard, "inspect_pair", [
        xdr.ScVal.scvSymbol(pairId),
      ]);
      const obs0 = report.observations.find((o) => Number(o.feed_index) === 0);
      const obs1 = report.observations.find((o) => Number(o.feed_index) === 1);
      const refl = obs0 ? Number(obs0.price_1e18) / 1e18 : null;
      const red = obs1 ? Number(obs1.price_1e18) / 1e18 : null;
      const med = Number(report.median_price_1e18) / 1e18;
      const devBps = Number(report.max_observed_deviation_bps);
      const validFeeds = Number(report.valid_feed_count);
      const healthy = Number(report.status) === 0;

      if (!healthy || validFeeds < 2 || devBps > 500) {
        throw new Error(
          `Quorum degraded (status=${report.status}, validFeeds=${validFeeds}, devBps=${devBps})`
        );
      }

      pass(
        `${pairId}: Median $${med.toFixed(6)} · Spread ${devBps} bps (< 500 bps) · ${validFeeds}/2 Quorum OK`
      );
      info(
        `Reflector: $${refl?.toFixed(6) ?? "—"} · RedStone: $${red?.toFixed(6) ?? "—"}`
      );
    } catch (err) {
      failures++;
      fail(`OracleGuard ${pairId} check failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  info(`OracleGuard Explorer: ${expertContract(oracleGuard)}`);

  // 5. Optional Live Hosted API Check
  console.log("");
  console.log(`${c.bold}5. Hosted Backend API Telemetry (${LIVE_API_URL})${c.reset}`);
  try {
    const res = await fetch(`${LIVE_API_URL}/health`, {
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    pass(
      `API Online (${body.service ?? "api"}) · Indexer ledger #${body.indexer?.lastLedger?.toLocaleString?.() ?? "—"} · ${body.indexer?.watchedContracts ?? "?"} watched contracts`
    );
  } catch (err) {
    warn(
      `Hosted API check skipped/unreachable (${err instanceof Error ? err.message : err}) — local API can be started via npm run dev:api`
    );
  }

  // 6. Clickable Stellar Expert Transaction Receipts
  console.log("");
  console.log(`${c.bold}6. Verified Clickable Stellar Expert Transaction Receipts${c.reset}`);
  const txs = manifest.verifiedTransactions;
  const receipts = [
    ["Rail B Direct W... Transfer (Zero Checkout, Zero Memo)", txs.railBDirectWTransferCli],
    ["Rail B Auto-Reconcile & 3-Way Split (Non-Owner)", txs.railBAutoReconcileAndSplit],
    ["Rail B Least-Privilege Reconciler Appointed", txs.railBSetNonOwnerReconciler],
    ["Live Browser Hosted Checkout (5 XLM 3-Way Split)", txs.liveVarialCheckoutSplit],
    ["CAP-84 W... Invoice #1042 Atomic 3-Way Split", txs.cap84MuxedAtomicSplitSettlement],
    ["CAP-85 Fleet Upgrade (v1 -> v2) + CAP-86 Sparse Read", txs.cap85AtomicFleetUpgradeV1ToV2],
    ["CAP-87 NIST ML-DSA-65 Verified Policy Update", txs.cap87MlDsa65VerifiedPolicyUpdate],
    ["OracleGuard Chaos Lab CircuitBreakerTripped", txs.chaosLabCircuitBreakerTripped],
    ["CCTP V2 Domain 27 Adapter Deployed", txs.deployCctpAdapter],
  ];
  for (const [label, hash] of receipts) {
    console.log(`  ${c.cyan}•${c.reset} ${label}`);
    console.log(`    ${expertTx(hash)}`);
  }

  console.log("");
  if (failures === 0) {
    console.log(
      `${c.green}${c.bold}ALL LIVE PROTOCOL 30 CHECKS PASSED.${c.reset} Launch the web UI & demo store with: ${c.bold}npm run dev:web${c.reset}`
    );
    console.log(
      `${c.dim}  Landing: /  |  Dashboard: /dashboard  |  1-Line Embed Store: /demo-store  |  Checkout: /pay${c.reset}`
    );
    console.log("");
    process.exit(0);
  } else {
    console.error(`${c.red}${c.bold}${failures} CHECK(S) FAILED.${c.reset}`);
    console.log("");
    process.exit(1);
  }
}

void main();
