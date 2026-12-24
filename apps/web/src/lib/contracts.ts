import {
  Address,
  Asset,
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
  createVirtualAddress,
  decodeMuxId,
  decodeSacDepositEvent,
} from "@trellis/sdk";

const DEMO_TREASURY_DEFAULT =
  process.env.NEXT_PUBLIC_DEMO_TREASURY_CONTRACT_ID ||
  "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ";

export const TRELLIS_CONFIG = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001",
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL || STELLAR_TESTNET.rpcUrl,
  horizonUrl:
    process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL || STELLAR_TESTNET.horizonUrl,
  networkPassphrase:
    process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ||
    STELLAR_TESTNET.networkPassphrase,
  oracleGuardId:
    process.env.NEXT_PUBLIC_ORACLE_GUARD_CONTRACT_ID ||
    "CB5TP4F2U3CPG62ZKXRWZEEETPFGOWWW6SCNBAD2MRGXQMW5V2H5OJS3",
  factoryId:
    process.env.NEXT_PUBLIC_FACTORY_CONTRACT_ID ||
    "CCYMKTH7RI5CKELOHANWQ5OS5VX6FYFMEO3POQLWQJZNPDOFK524AAKF",
  cctpAdapterId:
    process.env.NEXT_PUBLIC_CCTP_ADAPTER_CONTRACT_ID ||
    "CBULRX6DYI42LAHRN2AVCHTZEQ2PZ4547DAFCUKTIZOVZKKU4MSAVBCV",
  demoTreasuryId: DEMO_TREASURY_DEFAULT,
  /** Historical settled Invoice #1042 proof on Testnet. */
  demoVirtualAddress:
    "WBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEEAABAAAAAAAECKRR2",
  /** Open reusable Virtual Account (#1001, Split Rule #1) on Demo Treasury that ANY wallet can pay live! */
  demoPayableVirtualAccount: createVirtualAddress(
    DEMO_TREASURY_DEFAULT,
    MuxKind.VirtualAccount,
    1,
    1001n
  ).wAddress,
  usdcSacId:
    process.env.NEXT_PUBLIC_USDC_SAC_ID || STELLAR_TESTNET.usdcSac,
  xlmSacId:
    process.env.NEXT_PUBLIC_XLM_SAC_ID || STELLAR_TESTNET.xlmSac,
} as const;

export const MUXPAY_CONFIG = TRELLIS_CONFIG;

export const VERIFIED_TESTNET_TXS = [
  {
    id: "railb_transfer",
    label: "Plain CLI XLM Transfer directly to W… Virtual Account #1001 (Zero Memo, No Checkout)",
    protocol: "Protocol 30 · CAP-84 Direct",
    hash: "c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff",
  },
  {
    id: "railb_reconcile",
    label: "Auto-Reconcile & Split of Direct W… Deposit (3 XLM → 2.40 / 0.45 / 0.15)",
    protocol: "Rail B · Non-Owner Reconciler",
    hash: "57250f59aa4906469a04b7c392d9989ba562557e4d9f0c5bace12281b8567e61",
  },
  {
    id: "railb_set_reconciler",
    label: "Dedicated Non-Owner Reconciler Appointed on Demo Treasury",
    protocol: "Access Control · Least Privilege",
    hash: "b838607c3c19a006e23e7eb1a89cd212ffdaa30f1cfa0bb8ec4249693887ef14",
  },
  {
    id: "varial_checkout",
    label: "Live Varial Browser Checkout (5 XLM CAP-84 Virtual Account 3-Way Split)",
    protocol: "Protocol 30 · Hosted Checkout",
    hash: "91489d96137a0e257af57d3946636262a5b701e749c29e6aa405759775dfc973",
  },
  {
    id: "cap84",
    label: "CAP-84 W… Atomic 3-Way Split (10 XLM → 8.5 / 1.0 / 0.5)",
    protocol: "Protocol 30 · CAP-84",
    hash: "5e172e838850777a134c4ddb4fe65c25d16b519e19bd51cf7ef3aab494a5e4e0",
  },
  {
    id: "cap87",
    label: "CAP-87 NIST FIPS 204 ML-DSA-65 Verified Policy Update",
    protocol: "Protocol 30 · CAP-87",
    hash: "ce0ee0274d5993ce9a58ab2068c8e20b8308968dd712300ddb318ec6c8fd484c",
  },
  {
    id: "cap85",
    label: "CAP-85 Atomic Fleet Upgrade (v1 → v2) + CAP-86 Sparse Read",
    protocol: "Protocol 28 · CAP-85/86",
    hash: "02e25ae78358a1c6f44a3e1afae25022b8fd78232fe967007556d7476f0412bc",
  },
  {
    id: "chaos",
    label: "OracleGuard CircuitBreakerTripped (10,981 bps deviation blocked)",
    protocol: "Multi-Oracle · Chaos Lab",
    hash: "f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820",
  },
  {
    id: "cctp",
    label: "Trellis CCTP Adapter Deployed (Circle CCTP Domain 27 — Prepared & Unit-Tested)",
    protocol: "Circle CCTP V2",
    hash: "191255e1f9a9e5e9c60157925056c2848742d4a8ee0b4224dade4b9b157ae5a0",
  },
] as const;

export function stellarExpertTxUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

export function stellarExpertContractUrl(id: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${id}`;
}

export function shortAddr(addr: string, head = 6, tail = 5): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

const dummyPub = Keypair.random().publicKey();
const dummyAccount = {
  accountId: () => dummyPub,
  sequenceNumber: () => "0",
  incrementSequenceNumber: () => {},
};

export async function simulateContractRead(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<unknown> {
  const server = new rpc.Server(TRELLIS_CONFIG.rpcUrl);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase: TRELLIS_CONFIG.networkPassphrase,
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

export interface LiveLedgerTelemetry {
  sequence: number;
  protocolVersion: number;
  closeTimeMs: number;
}

/** Query live Stellar Protocol 30 Testnet ledger sequence & CAP-88 millisecond closeTimeMs. */
export async function fetchLiveLedgerTelemetry(): Promise<LiveLedgerTelemetry> {
  const latestRes = await fetch(TRELLIS_CONFIG.rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
  });
  const latestJson = (await latestRes.json()) as {
    result: { sequence: number; protocolVersion: number };
  };
  const seq = latestJson.result.sequence;
  let closeTimeMs = Date.now();

  try {
    const ledRes = await fetch(TRELLIS_CONFIG.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "getLedgers",
        params: { startLedger: seq, pagination: { limit: 1 } },
      }),
    });
    const ledJson = (await ledRes.json()) as {
      result?: { ledgers?: Array<{ headerXdr?: string }> };
    };
    const headerXdr = ledJson.result?.ledgers?.[0]?.headerXdr;
    if (headerXdr) {
      const parsed = xdr.LedgerHeaderHistoryEntry.fromXDR(headerXdr, "base64");
      const scpExt = parsed.header.scpValue.ext as unknown as {
        type?: string;
        signedMsValue?: { closeTimeMs?: bigint };
      };
      if (
        scpExt.type === "stellarValueSignedMs" &&
        scpExt.signedMsValue?.closeTimeMs !== undefined
      ) {
        closeTimeMs = Number(scpExt.signedMsValue.closeTimeMs);
      } else {
        closeTimeMs = Number(parsed.header.scpValue.closeTime) * 1000;
      }
    }
  } catch {
    // Keep Date.now() fallback if getLedgers is lagging 1 ledger behind.
  }

  return {
    sequence: seq,
    protocolVersion: latestJson.result.protocolVersion,
    closeTimeMs,
  };
}

export interface LiveOraclePairRow {
  pairId: "XLM_USD" | "USDC_USD";
  reflectorUsd: number | null;
  redstoneUsd: number | null;
  medianUsd: number | null;
  deviationBps: number | null;
  validFeeds: number;
  oldestTimestampSecs: number;
  healthy: boolean;
}

export async function fetchLiveOraclePairs(): Promise<LiveOraclePairRow[]> {
  const pairs: Array<"XLM_USD" | "USDC_USD"> = ["XLM_USD", "USDC_USD"];
  return Promise.all(
    pairs.map(async (pairId) => {
      try {
        const report = (await simulateContractRead(
          TRELLIS_CONFIG.oracleGuardId,
          "inspect_pair",
          [xdr.ScVal.scvSymbol(pairId)]
        )) as {
          status: number;
          median_price_1e18: bigint;
          max_observed_deviation_bps: number;
          valid_feed_count: number;
          oldest_timestamp_secs: bigint;
          observations: Array<{ feed_index: number; price_1e18: bigint; status: number }>;
        };
        const obs0 = report.observations.find((o) => o.feed_index === 0);
        const obs1 = report.observations.find((o) => o.feed_index === 1);
        return {
          pairId,
          reflectorUsd: obs0 ? Number(obs0.price_1e18) / 1e18 : null,
          redstoneUsd: obs1 ? Number(obs1.price_1e18) / 1e18 : null,
          medianUsd: Number(report.median_price_1e18) / 1e18,
          deviationBps: Number(report.max_observed_deviation_bps),
          validFeeds: Number(report.valid_feed_count),
          oldestTimestampSecs: Number(report.oldest_timestamp_secs),
          healthy: Number(report.status) === 0,
        };
      } catch {
        return {
          pairId,
          reflectorUsd: null,
          redstoneUsd: null,
          medianUsd: null,
          deviationBps: null,
          validFeeds: 0,
          oldestTimestampSecs: 0,
          healthy: false,
        };
      }
    })
  );
}

export interface AssetFlagsResult {
  code: string;
  issuer: string | null;
  sacContractId: string;
  authRequired: boolean;
  authRevocable: boolean;
  authClawbackEnabled: boolean;
  risk: "LOW" | "CAUTION" | "HIGH";
}

export async function fetchHorizonAssetFlags(
  code: string,
  issuer: string | null
): Promise<AssetFlagsResult> {
  if (code.toUpperCase() === "XLM" && !issuer) {
    return {
      code: "XLM",
      issuer: null,
      sacContractId: Asset.native().contractId(TRELLIS_CONFIG.networkPassphrase),
      authRequired: false,
      authRevocable: false,
      authClawbackEnabled: false,
      risk: "LOW",
    };
  }
  const res = await fetch(`${TRELLIS_CONFIG.horizonUrl}/accounts/${issuer}`);
  if (!res.ok) throw new Error(`Horizon lookup failed (${res.status})`);
  const data = (await res.json()) as {
    flags?: {
      auth_required?: boolean;
      auth_revocable?: boolean;
      auth_clawback_enabled?: boolean;
    };
  };
  const f = data.flags ?? {};
  const authRequired = Boolean(f.auth_required);
  const authRevocable = Boolean(f.auth_revocable);
  const authClawbackEnabled = Boolean(f.auth_clawback_enabled);
  const sacContractId = new Asset(code, issuer!).contractId(
    TRELLIS_CONFIG.networkPassphrase
  );
  return {
    code,
    issuer,
    sacContractId,
    authRequired,
    authRevocable,
    authClawbackEnabled,
    risk: authClawbackEnabled
      ? "HIGH"
      : authRequired || authRevocable
        ? "CAUTION"
        : "LOW",
  };
}

export interface WalletBalances {
  xlm: number;
  usdc: number;
  funded: boolean;
}

/** Fetch live XLM & USDC balances for a Stellar Testnet account directly from Horizon. */
export async function fetchWalletBalances(
  address: string
): Promise<WalletBalances> {
  const res = await fetch(`${TRELLIS_CONFIG.horizonUrl}/accounts/${address}`);
  if (res.status === 404) {
    return { xlm: 0, usdc: 0, funded: false };
  }
  if (!res.ok) {
    throw new Error(`Horizon balance lookup failed (${res.status})`);
  }
  const data = (await res.json()) as {
    balances?: Array<{
      asset_type: string;
      asset_code?: string;
      balance: string;
    }>;
  };
  let xlm = 0;
  let usdc = 0;
  for (const b of data.balances ?? []) {
    if (b.asset_type === "native") {
      xlm = Number(b.balance) || 0;
    } else if (b.asset_code === "USDC") {
      usdc += Number(b.balance) || 0;
    }
  }
  return { xlm, usdc, funded: true };
}

export interface ClaimableEscrowBalances {
  xlm: number;
  usdc: number;
}

/** Fetch any escrowed split payouts waiting for `recipient` inside `treasuryId`. */
export async function fetchClaimableEscrow(
  treasuryId: string,
  recipient: string
): Promise<ClaimableEscrowBalances> {
  const [xlmRaw, usdcRaw] = await Promise.all([
    simulateContractRead(treasuryId, "get_claimable_split", [
      Address.fromString(recipient).toScVal(),
      Address.fromString(TRELLIS_CONFIG.xlmSacId).toScVal(),
    ]).catch(() => 0n) as Promise<bigint>,
    simulateContractRead(treasuryId, "get_claimable_split", [
      Address.fromString(recipient).toScVal(),
      Address.fromString(TRELLIS_CONFIG.usdcSacId).toScVal(),
    ]).catch(() => 0n) as Promise<bigint>,
  ]);
  return {
    xlm: Number(xlmRaw ?? 0n) / 1e7,
    usdc: Number(usdcRaw ?? 0n) / 1e7,
  };
}

export interface LivePaymentEvent {
  id: string;
  txHash: string;
  /** For Rail B direct W... transfers that have been auto-reconciled, the on-chain split tx hash. */
  splitTxHash?: string;
  ledger: number;
  closedAt: string;
  assetCode: "XLM" | "USDC" | "TOKEN";
  grossAmount: number;
  payer: string;
  splitRuleId: number;
  entityId: string;
  kindLabel: string;
  rail: string;
  sourceLabel: "Direct transfer" | "Hosted checkout";
  statusLabel: "Detected → Split" | "Detected" | "Settled";
  escrowedLegs: number;
}

type JsonScVal = {
  symbol?: string;
  u64?: string | number;
  u32?: number;
  i128?: string | number;
  address?: string;
  bytes?: string;
  string?: string;
  map?: Array<{ key: JsonScVal; val: JsonScVal }>;
};

const KIND_SHORT: Record<MuxKind, string> = {
  [MuxKind.Invoice]: "Invoice",
  [MuxKind.VirtualAccount]: "Account",
  [MuxKind.EscrowBucket]: "Escrow",
  [MuxKind.CctpRoute]: "CCTP Route",
};

async function sha256HexBrowser(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Query live payments for a treasury directly from Stellar Protocol 30 Testnet RPC:
 * - Rail A (`muxed_settled` via Hosted Checkout)
 * - Rail B (topic-filtered SAC `transfer` directly to a `W...` address, matched with
 *   `direct_deposit_reconciled` via deterministic `sha256(txHash:eventId)` `tx_ref`).
 */
export async function fetchLiveTreasuryPayments(
  treasuryId: string,
  latestLedger: number
): Promise<LivePaymentEvent[]> {
  const topicTransfer = xdr.ScVal.scvSymbol("transfer").toXDR("base64");
  const topicToTreasury = Address.fromString(treasuryId).toScVal().toXDR("base64");

  const querySlice = async (startLedger: number, endLedger?: number) => {
    const params: Record<string, unknown> = {
      startLedger,
      filters: [
        { type: "contract", contractIds: [treasuryId] },
        {
          type: "contract",
          contractIds: [TRELLIS_CONFIG.xlmSacId, TRELLIS_CONFIG.usdcSacId],
          topics: [[topicTransfer, "*", topicToTreasury, "*"]],
        },
      ],
      pagination: { limit: 100 },
      xdrFormat: "json",
    };
    if (endLedger !== undefined && endLedger > startLedger) {
      params.endLedger = endLedger;
    }

    const res = await fetch(TRELLIS_CONFIG.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "getEvents",
        params,
      }),
    });
    return (await res.json()) as {
      result?: {
        events?: Array<{
          id: string;
          ledger: number;
          ledgerClosedAt: string;
          contractId?: string;
          txHash?: string;
          topicJson?: JsonScVal[];
          valueJson?: JsonScVal;
        }>;
      };
      error?: { message?: string };
    };
  };

  // Public Soroban Testnet RPC caps a single getEvents scan at 10,000 ledgers.
  // Query two contiguous 8,500-ledger windows in parallel (~24h total) so the
  // most recent ledgers up to `latestLedger` are NEVER blind-spotted.
  const recentStart = Math.max(1, latestLedger - 8_500);
  const olderStart = Math.max(1, latestLedger - 17_000);
  const [recentJson, olderJson] = await Promise.all([
    querySlice(recentStart),
    olderStart < recentStart
      ? querySlice(olderStart, recentStart).catch(() => ({ result: { events: [] } }))
      : Promise.resolve({ result: { events: [] } }),
  ]);

  const seenEventIds = new Set<string>();
  const events: Array<{
    id: string;
    ledger: number;
    ledgerClosedAt: string;
    contractId?: string;
    txHash?: string;
    topicJson?: JsonScVal[];
    valueJson?: JsonScVal;
  }> = [];
  for (const ev of [
    ...(olderJson.result?.events ?? []),
    ...(recentJson.result?.events ?? []),
  ]) {
    if (seenEventIds.has(ev.id)) continue;
    seenEventIds.add(ev.id);
    events.push(ev);
  }

  // Map reconciled `tx_ref` hex -> split transaction details
  const reconciledByTxRef = new Map<
    string,
    { txHash: string; ledger: number; escrowedLegs: number }
  >();
  const reconciledTxHashes = new Set<string>();

  for (const ev of events) {
    if (ev.contractId !== treasuryId) continue;
    const topic0 = ev.topicJson?.[0]?.symbol;
    if (topic0 === "direct_deposit_reconciled") {
      const entries = ev.valueJson?.map ?? [];
      const txRefHex = (
        ev.topicJson?.[2]?.bytes ??
        entries.find((e) => e.key.symbol === "tx_ref")?.val?.bytes
      )?.toLowerCase();
      if (txRefHex && ev.txHash) {
        reconciledByTxRef.set(txRefHex, {
          txHash: ev.txHash,
          ledger: ev.ledger,
          escrowedLegs: 0,
        });
        reconciledTxHashes.add(ev.txHash);
      }
    }
  }

  const parsed: LivePaymentEvent[] = [];

  // 1. Parse Rail B direct SAC transfers carrying `to_muxed_id`
  const matchedReconcileTxs = new Set<string>();
  for (const ev of events) {
    if (
      ev.contractId !== TRELLIS_CONFIG.xlmSacId &&
      ev.contractId !== TRELLIS_CONFIG.usdcSacId
    ) {
      continue;
    }
    const decoded = decodeSacDepositEvent(ev);
    if (!decoded || decoded.treasury !== treasuryId) continue;

    const txRefHex = await sha256HexBrowser(`${decoded.txHash}:${decoded.eventId}`);
    const splitMatch = reconciledByTxRef.get(txRefHex);
    if (splitMatch) {
      matchedReconcileTxs.add(splitMatch.txHash);
    }

    const assetCode: "XLM" | "USDC" | "TOKEN" =
      decoded.assetContractId === TRELLIS_CONFIG.xlmSacId
        ? "XLM"
        : decoded.assetContractId === TRELLIS_CONFIG.usdcSacId
          ? "USDC"
          : "TOKEN";

    parsed.push({
      id: ev.id,
      txHash: decoded.txHash,
      splitTxHash: splitMatch?.txHash,
      ledger: decoded.ledger,
      closedAt: decoded.ledgerClosedAt,
      assetCode,
      grossAmount: Number(decoded.amount) / 1e7,
      payer: decoded.from,
      splitRuleId: decoded.muxId.splitRuleId,
      entityId: decoded.muxId.entityId.toString(),
      kindLabel: KIND_SHORT[decoded.muxId.kind] ?? "Account",
      rail: "DIRECT",
      sourceLabel: "Direct transfer",
      statusLabel: splitMatch ? "Detected → Split" : "Detected",
      escrowedLegs: splitMatch?.escrowedLegs ?? 0,
    });
  }

  // 2. Parse Treasury `muxed_settled` events (Rail A Hosted Checkout + any Rail B whose raw transfer fell outside window)
  for (const ev of events) {
    if (ev.contractId !== treasuryId) continue;
    const topic0 = ev.topicJson?.[0]?.symbol;
    if (topic0 !== "muxed_settled") continue;

    const entries = ev.valueJson?.map ?? [];
    const getVal = (k: string) =>
      entries.find((e) => e.key.symbol === k)?.val;

    const rail = getVal("rail")?.symbol ?? "ATOMIC";
    if (rail === "DIRECT" && ev.txHash && matchedReconcileTxs.has(ev.txHash)) {
      // Already merged into the Rail B direct-transfer row with both tx hashes
      continue;
    }

    const muxRawStr = ev.topicJson?.[1]?.u64;
    const assetAddr = ev.topicJson?.[2]?.address ?? "";
    const grossStroops = Number(getVal("gross_amount")?.i128 ?? 0);
    const payer = getVal("payer")?.address ?? "Unknown";
    const splitRuleId = Number(getVal("split_rule_id")?.u32 ?? 0);
    const escrowedLegs = Number(getVal("escrowed_legs")?.u32 ?? 0);

    let entityId = "0";
    let kindLabel = "Account";
    if (muxRawStr !== undefined) {
      try {
        const decoded = decodeMuxId(BigInt(muxRawStr));
        entityId = decoded.entityId.toString();
        kindLabel = KIND_SHORT[decoded.kind] ?? "Account";
      } catch {
        entityId = String(muxRawStr);
      }
    }

    const assetCode: "XLM" | "USDC" | "TOKEN" =
      assetAddr === TRELLIS_CONFIG.xlmSacId
        ? "XLM"
        : assetAddr === TRELLIS_CONFIG.usdcSacId
          ? "USDC"
          : "TOKEN";

    const isDirect = rail === "DIRECT" || (ev.txHash ? reconciledTxHashes.has(ev.txHash) : false);

    parsed.push({
      id: ev.id,
      txHash: ev.txHash ?? "",
      ledger: ev.ledger,
      closedAt: ev.ledgerClosedAt,
      assetCode,
      grossAmount: grossStroops / 1e7,
      payer,
      splitRuleId,
      entityId,
      kindLabel,
      rail,
      sourceLabel: isDirect ? "Direct transfer" : "Hosted checkout",
      statusLabel: isDirect ? "Detected → Split" : "Settled",
      escrowedLegs,
    });
  }

  return parsed.sort((a, b) => b.ledger - a.ledger);
}
