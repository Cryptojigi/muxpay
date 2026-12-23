import fs from "node:fs";
import path from "node:path";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  decodeSacDepositEvent,
  type DecodedSacDeposit,
} from "@muxpay/sdk";
import type { ApiConfig } from "./config.js";

export interface NormalizedDirectDeposit {
  treasury: string;
  from: string;
  assetContractId: string;
  assetLabel: string;
  amount: string; // decimal stroops string (JSON-serializable)
  muxIdRaw: string;
  kind: number;
  splitRuleId: number;
  entityId: string;
  wAddress: string;
}

export interface NormalizedSettlement {
  rail: "hosted_checkout" | "direct_w_transfer";
  treasury: string;
  muxIdRaw: string;
  splitRuleId: number;
  assetContractId: string;
  grossAmount: string;
  escrowedLegs: number;
  txRefHex?: string;
}

export interface IndexedEvent {
  id: string;
  ledger: number;
  ledgerCloseTimeMs: number | null;
  ledgerClosedAt: string;
  txHash: string;
  contractId: string;
  /** Target merchant treasury C... ID (equals contractId for treasury events, or decoded SAC recipient for Rail B). */
  treasuryId?: string;
  eventKind: "direct_deposit" | "settlement" | "protocol";
  topicSummary: string[];
  valueJson: unknown;
  rawType: string;
  directDeposit?: NormalizedDirectDeposit;
  settlement?: NormalizedSettlement;
}

export interface RpcEventFilter {
  type: "contract";
  contractIds: string[];
  topics?: string[][];
}

interface RpcResponse<T> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

interface GetEventsResult {
  latestLedger: number;
  events: Array<{
    id: string;
    type: string;
    ledger: number;
    ledgerClosedAt: string;
    contractId?: string;
    txHash?: string;
    topicJson?: unknown[];
    valueJson?: unknown;
  }>;
}

interface GetLedgersResult {
  ledgers?: Array<{
    sequence: number;
    headerXdr?: string;
  }>;
}

type EventListener = (evt: IndexedEvent) => void;

const MAX_CONTRACT_IDS_PER_FILTER = 5;
const MAX_FILTERS_PER_RPC_CALL = 5;

function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Pure filter-batching planner for Soroban RPC `getEvents` / `queryEvents`:
 * - Chunks watched non-SAC contracts into groups of <=5 contractIds (never drops watched treasuries).
 * - Adds topic-filtered SAC filters `["transfer", "*", Address(treasury), "*"]` so only transfers
 *   directed to our watched treasuries are fetched (zero noise from unrelated Testnet XLM transfers).
 * - Splits filter lists into RPC request batches of <=5 filters per call.
 */
export function buildRpcFilterBatches(
  watchedContracts: string[],
  watchedTreasuries: string[],
  sacContractIds: string[]
): RpcEventFilter[][] {
  const filters: RpcEventFilter[] = [];

  const uniqueContracts = Array.from(new Set(watchedContracts)).filter((id) =>
    StrKey.isValidContract(id)
  );
  for (const chunk of chunkArray(uniqueContracts, MAX_CONTRACT_IDS_PER_FILTER)) {
    filters.push({
      type: "contract",
      contractIds: chunk,
    });
  }

  const validSacs = Array.from(new Set(sacContractIds)).filter((id) =>
    StrKey.isValidContract(id)
  );
  const validTreasuries = Array.from(new Set(watchedTreasuries)).filter((id) =>
    StrKey.isValidContract(id)
  );

  if (validSacs.length > 0 && validTreasuries.length > 0) {
    const topicTransfer = xdr.ScVal.scvSymbol("transfer").toXDR("base64");
    for (const sacChunk of chunkArray(validSacs, MAX_CONTRACT_IDS_PER_FILTER)) {
      for (const treasury of validTreasuries) {
        const topicTo = new Address(treasury).toScVal().toXDR("base64");
        filters.push({
          type: "contract",
          contractIds: sacChunk,
          topics: [[topicTransfer, "*", topicTo, "*"]],
        });
      }
    }
  }

  return chunkArray(filters, MAX_FILTERS_PER_RPC_CALL);
}

function parseScMapValue(val: unknown): Record<string, unknown> {
  const rec: Record<string, unknown> = {};
  if (!val || typeof val !== "object" || !("map" in val)) return rec;
  const entries = (val as { map?: Array<{ key?: { symbol?: string }; val?: unknown }> }).map;
  if (!Array.isArray(entries)) return rec;
  for (const e of entries) {
    const k = e?.key?.symbol;
    if (!k || !e.val || typeof e.val !== "object") continue;
    const v = e.val as Record<string, unknown>;
    if ("u64" in v) rec[k] = String(v.u64);
    else if ("u32" in v) rec[k] = Number(v.u32);
    else if ("i128" in v) {
      const i128 = v.i128;
      if (typeof i128 === "string" || typeof i128 === "number") {
        rec[k] = String(i128);
      } else if (i128 && typeof i128 === "object") {
        const hl = i128 as { hi?: string | number; lo?: string | number };
        if (hl.hi !== undefined && hl.lo !== undefined) {
          rec[k] = ((BigInt(hl.hi) << 64n) + BigInt.asUintN(64, BigInt(hl.lo))).toString();
        }
      }
    } else if ("address" in v) rec[k] = String(v.address);
    else if ("bytes" in v) rec[k] = String(v.bytes);
    else if ("symbol" in v) rec[k] = String(v.symbol);
  }
  return rec;
}

function toNormalizedDirectDeposit(dep: DecodedSacDeposit): NormalizedDirectDeposit {
  return {
    treasury: dep.treasury,
    from: dep.from,
    assetContractId: dep.assetContractId,
    assetLabel: dep.assetLabel,
    amount: dep.amount.toString(),
    muxIdRaw: dep.muxId.raw.toString(),
    kind: dep.muxId.kind,
    splitRuleId: dep.muxId.splitRuleId,
    entityId: dep.muxId.entityId.toString(),
    wAddress: dep.wAddress,
  };
}

/**
 * Hybrid Stellar Protocol 30 Event Indexer:
 * - Probes beta `queryEvents` when `STELLAR_EVENTS_RPC_URL` supports it,
 *   and seamlessly falls back to `getEvents` (xdrFormat: "json") on -32601.
 * - Batches all watched contracts (>5 supported) and queries SAC `transfer` events
 *   with strict recipient topic filters so Rail B direct `W...` deposits are caught cleanly.
 * - Decodes true CAP-88 millisecond close times (`closeTimeMs`) from `headerXdr`.
 */
export class HybridEventIndexer {
  private readonly cfg: ApiConfig;
  private watchedContracts = new Set<string>();
  private watchedTreasuries = new Set<string>();
  private sacContracts = new Set<string>();
  private events: IndexedEvent[] = [];
  private seenIds = new Set<string>();
  private lastLedger = 0;
  private useQueryEvents: boolean | null = null;
  private listeners = new Set<EventListener>();
  private ledgerMsCache = new Map<number, number>();
  private timer: NodeJS.Timeout | null = null;

  constructor(cfg: ApiConfig) {
    this.cfg = cfg;
    for (const id of [
      cfg.factoryContractId,
      cfg.oracleGuardContractId,
      cfg.cctpAdapterContractId,
      cfg.demoTreasuryContractId,
      ...cfg.reconcileTreasuries,
    ]) {
      if (id && StrKey.isValidContract(id)) this.watchedContracts.add(id);
    }
    for (const id of [cfg.demoTreasuryContractId, ...cfg.reconcileTreasuries]) {
      if (id && StrKey.isValidContract(id)) this.watchedTreasuries.add(id);
    }
    for (const sac of [cfg.usdcSacId, cfg.xlmSacId]) {
      if (sac && StrKey.isValidContract(sac)) this.sacContracts.add(sac);
    }
    this.loadState();
  }

  public watchContract(contractId: string): void {
    if (!contractId || !StrKey.isValidContract(contractId)) return;
    if (this.sacContracts.has(contractId)) return;
    this.watchedContracts.add(contractId);
    this.watchedTreasuries.add(contractId);
    this.saveState();
  }

  public getWatchedContracts(): string[] {
    return Array.from(this.watchedContracts);
  }

  public getWatchedTreasuries(): string[] {
    return Array.from(this.watchedTreasuries);
  }

  public getRecentEvents(limit = 100, contractId?: string): IndexedEvent[] {
    const filtered = contractId
      ? this.events.filter(
          (e) => e.contractId === contractId || e.treasuryId === contractId
        )
      : this.events;
    return filtered.slice(0, limit);
  }

  public getStatus() {
    return {
      mode: this.useQueryEvents === true ? "queryEvents-beta" : "getEvents-fallback",
      lastLedger: this.lastLedger,
      watchedContracts: this.watchedContracts.size,
      watchedTreasuries: this.watchedTreasuries.size,
      indexedCount: this.events.length,
    };
  }

  public subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public start(intervalMs = 5_000): void {
    if (this.timer) return;
    void this.pollOnce();
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, intervalMs);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async rpcCall<T>(url: string, method: string, params?: unknown): Promise<RpcResponse<T>> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (!res.ok) {
      throw new Error(`RPC HTTP ${res.status} on ${method}`);
    }
    return (await res.json()) as RpcResponse<T>;
  }

  /** Decode true Protocol 30 CAP-88 millisecond close time from a LedgerHeaderHistoryEntry / LedgerHeader XDR. */
  private async fetchLedgerCloseTimeMs(ledger: number): Promise<number | null> {
    const cached = this.ledgerMsCache.get(ledger);
    if (cached !== undefined) return cached;

    try {
      const resp = await this.rpcCall<GetLedgersResult>(this.cfg.rpcUrl, "getLedgers", {
        startLedger: ledger,
        pagination: { limit: 1 },
      });
      const headerXdr = resp.result?.ledgers?.[0]?.headerXdr;
      if (!headerXdr) return null;

      const parsed = xdr.LedgerHeaderHistoryEntry.fromXDR(headerXdr, "base64");
      const scpValue = parsed.header.scpValue;
      // Protocol 30 CAP-88: true millisecond close time lives in `scpValue.ext.signedMsValue.closeTimeMs`.
      const scpExt = scpValue.ext as unknown as {
        type?: string;
        signedMsValue?: { closeTimeMs?: bigint };
      };
      if (scpExt.type === "stellarValueSignedMs" && scpExt.signedMsValue?.closeTimeMs !== undefined) {
        const ms = Number(scpExt.signedMsValue.closeTimeMs);
        this.ledgerMsCache.set(ledger, ms);
        return ms;
      }
      const fallbackMs = Number(scpValue.closeTime) * 1000;
      this.ledgerMsCache.set(ledger, fallbackMs);
      return fallbackMs;
    } catch {
      return null;
    }
  }

  private async fetchEventsForBatch(
    startLedger: number,
    filters: RpcEventFilter[]
  ): Promise<GetEventsResult | undefined> {
    const params = {
      startLedger,
      filters,
      pagination: { limit: 100 },
      xdrFormat: "json",
    };

    if (this.useQueryEvents !== false) {
      const probe = await this.rpcCall<GetEventsResult>(
        this.cfg.eventsRpcUrl,
        "queryEvents",
        params
      );
      if (probe.error?.code === -32601) {
        this.useQueryEvents = false;
      } else if (probe.result) {
        this.useQueryEvents = true;
        return probe.result;
      }
    }

    const fallback = await this.rpcCall<GetEventsResult>(
      this.cfg.rpcUrl,
      "getEvents",
      params
    );
    return fallback.result;
  }

  public async pollOnce(overrideStartLedger?: number): Promise<IndexedEvent[]> {
    const batches = buildRpcFilterBatches(
      Array.from(this.watchedContracts),
      Array.from(this.watchedTreasuries),
      Array.from(this.sacContracts)
    );
    if (batches.length === 0) return [];

    const newlyIndexed: IndexedEvent[] = [];

    try {
      if (overrideStartLedger !== undefined) {
        this.lastLedger = overrideStartLedger;
      } else if (this.lastLedger === 0) {
        const latest = await this.rpcCall<{ sequence: number }>(this.cfg.rpcUrl, "getLatestLedger");
        const seq = latest.result?.sequence ?? 0;
        if (seq > 100) {
          this.lastLedger = seq - 100;
        }
      }

      let maxLatestLedger = this.lastLedger;
      let added = false;

      for (const filters of batches) {
        const result = await this.fetchEventsForBatch(this.lastLedger, filters);
        if (!result) continue;

        if (result.latestLedger && result.latestLedger > maxLatestLedger) {
          maxLatestLedger = result.latestLedger;
        }

        for (const ev of result.events ?? []) {
          if (this.seenIds.has(ev.id)) continue;

          const contractId = ev.contractId ?? "";
          const isSac = this.sacContracts.has(contractId);

          let directDeposit: NormalizedDirectDeposit | undefined;
          let settlement: NormalizedSettlement | undefined;
          let eventKind: IndexedEvent["eventKind"] = "protocol";
          let treasuryId: string | undefined = this.watchedTreasuries.has(contractId)
            ? contractId
            : undefined;

          if (isSac) {
            const decoded = decodeSacDepositEvent(ev);
            // Ignore non-muxed transfers or transfers to unwatched targets
            if (!decoded || !this.watchedTreasuries.has(decoded.treasury)) {
              continue;
            }
            directDeposit = toNormalizedDirectDeposit(decoded);
            eventKind = "direct_deposit";
            treasuryId = decoded.treasury;
          } else {
            const firstTopic = (ev.topicJson?.[0] as { symbol?: string } | undefined)?.symbol;
            const secondTopic = ev.topicJson?.[1] as { u64?: string | number } | undefined;
            const thirdTopic = ev.topicJson?.[2] as
              | { address?: string; bytes?: string }
              | undefined;
            if (firstTopic === "muxed_settled") {
              const fields = parseScMapValue(ev.valueJson);
              const railSym = String(fields.rail ?? "ATOMIC");
              settlement = {
                rail: railSym === "DIRECT" ? "direct_w_transfer" : "hosted_checkout",
                treasury: contractId,
                muxIdRaw: String(secondTopic?.u64 ?? fields.mux_id ?? "0"),
                splitRuleId: Number(fields.split_rule_id ?? 0),
                assetContractId: String(thirdTopic?.address ?? fields.asset ?? ""),
                grossAmount: String(fields.gross_amount ?? fields.amount ?? "0"),
                escrowedLegs: Number(fields.escrowed_legs ?? 0),
              };
              eventKind = "settlement";
              treasuryId = contractId;
            }
          }

          this.seenIds.add(ev.id);
          const closeMs = await this.fetchLedgerCloseTimeMs(ev.ledger);
          const topicSummary = (ev.topicJson ?? []).map((t) =>
            typeof t === "string" ? t : JSON.stringify(t)
          );

          const normalized: IndexedEvent = {
            id: ev.id,
            ledger: ev.ledger,
            ledgerCloseTimeMs: closeMs,
            ledgerClosedAt: ev.ledgerClosedAt,
            txHash: ev.txHash ?? "",
            contractId,
            treasuryId,
            eventKind,
            topicSummary,
            valueJson: ev.valueJson ?? null,
            rawType: ev.type,
            directDeposit,
            settlement,
          };

          this.events.unshift(normalized);
          if (this.events.length > 500) {
            this.events.pop();
          }
          newlyIndexed.push(normalized);
          added = true;
          for (const fn of this.listeners) {
            fn(normalized);
          }
        }
      }

      if (maxLatestLedger > this.lastLedger) {
        this.lastLedger = maxLatestLedger;
      }
      if (added) {
        this.saveState();
      }
    } catch (err) {
      console.error("[HybridEventIndexer] poll error:", err instanceof Error ? err.message : err);
    }

    return newlyIndexed;
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.cfg.stateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.cfg.stateFile, "utf8")) as {
        lastLedger?: number;
        watchedContracts?: string[];
        watchedTreasuries?: string[];
        events?: IndexedEvent[];
      };
      if (raw.lastLedger) this.lastLedger = raw.lastLedger;
      for (const c of raw.watchedContracts ?? []) {
        if (!this.sacContracts.has(c) && StrKey.isValidContract(c)) {
          this.watchedContracts.add(c);
        }
      }
      for (const t of raw.watchedTreasuries ?? []) {
        if (StrKey.isValidContract(t)) {
          this.watchedTreasuries.add(t);
          this.watchedContracts.add(t);
        }
      }
      this.events = raw.events ?? [];
      for (const e of this.events) this.seenIds.add(e.id);
    } catch {
      // Fresh start if state file doesn't exist or is unreadable.
    }
  }

  private saveState(): void {
    try {
      fs.mkdirSync(path.dirname(this.cfg.stateFile), { recursive: true });
      fs.writeFileSync(
        this.cfg.stateFile,
        JSON.stringify(
          {
            lastLedger: this.lastLedger,
            watchedContracts: Array.from(this.watchedContracts),
            watchedTreasuries: Array.from(this.watchedTreasuries),
            events: this.events.slice(0, 200),
          },
          null,
          2
        )
      );
    } catch {
      // Non-fatal persistence error.
    }
  }
}
