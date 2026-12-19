import fs from "node:fs";
import path from "node:path";
import { xdr } from "@stellar/stellar-sdk";
import type { ApiConfig } from "./config.js";

export interface IndexedEvent {
  id: string;
  ledger: number;
  ledgerCloseTimeMs: number | null;
  ledgerClosedAt: string;
  txHash: string;
  contractId: string;
  topicSummary: string[];
  valueJson: unknown;
  rawType: string;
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

/**
 * Hybrid Stellar Protocol 30 Event Indexer:
 * - Probes beta `queryEvents` when `STELLAR_EVENTS_RPC_URL` supports it,
 *   and seamlessly falls back to `getEvents` (xdrFormat: "json") on -32601.
 * - Decodes true CAP-88 millisecond close times (`closeTimeMs`) from `headerXdr`.
 */
export class HybridEventIndexer {
  private readonly cfg: ApiConfig;
  private watchedContracts = new Set<string>();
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
      cfg.usdcSacId,
      cfg.xlmSacId,
    ]) {
      if (id) this.watchedContracts.add(id);
    }
    this.loadState();
  }

  public watchContract(contractId: string): void {
    if (!contractId) return;
    this.watchedContracts.add(contractId);
    this.saveState();
  }

  public getWatchedContracts(): string[] {
    return Array.from(this.watchedContracts);
  }

  public getRecentEvents(limit = 100, contractId?: string): IndexedEvent[] {
    const filtered = contractId
      ? this.events.filter((e) => e.contractId === contractId)
      : this.events;
    return filtered.slice(0, limit);
  }

  public getStatus() {
    return {
      mode: this.useQueryEvents === true ? "queryEvents-beta" : "getEvents-fallback",
      lastLedger: this.lastLedger,
      watchedContracts: this.watchedContracts.size,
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

  public async pollOnce(): Promise<void> {
    if (this.watchedContracts.size === 0) return;
    try {
      if (this.lastLedger === 0) {
        const latest = await this.rpcCall<{ sequence: number }>(this.cfg.rpcUrl, "getLatestLedger");
        const seq = latest.result?.sequence ?? 0;
        if (seq > 20) {
          this.lastLedger = seq - 20;
        }
      }

      const contractIds = Array.from(this.watchedContracts).slice(0, 5);
      const params = {
        startLedger: this.lastLedger,
        filters: [{ type: "contract", contractIds }],
        pagination: { limit: 100 },
        xdrFormat: "json",
      };

      let result: GetEventsResult | undefined;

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
          result = probe.result;
        }
      }

      if (!result) {
        const fallback = await this.rpcCall<GetEventsResult>(
          this.cfg.rpcUrl,
          "getEvents",
          params
        );
        result = fallback.result;
      }

      if (!result) return;

      let added = false;
      for (const ev of result.events ?? []) {
        if (this.seenIds.has(ev.id)) continue;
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
          contractId: ev.contractId ?? "",
          topicSummary,
          valueJson: ev.valueJson ?? null,
          rawType: ev.type,
        };

        this.events.unshift(normalized);
        if (this.events.length > 500) {
          this.events.pop();
        }
        added = true;
        for (const fn of this.listeners) {
          fn(normalized);
        }
      }

      if (result.latestLedger && result.latestLedger > this.lastLedger) {
        this.lastLedger = result.latestLedger;
      }
      if (added) {
        this.saveState();
      }
    } catch (err) {
      console.error("[HybridEventIndexer] poll error:", err instanceof Error ? err.message : err);
    }
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.cfg.stateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.cfg.stateFile, "utf8")) as {
        lastLedger?: number;
        watchedContracts?: string[];
        events?: IndexedEvent[];
      };
      if (raw.lastLedger) this.lastLedger = raw.lastLedger;
      for (const c of raw.watchedContracts ?? []) this.watchedContracts.add(c);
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
