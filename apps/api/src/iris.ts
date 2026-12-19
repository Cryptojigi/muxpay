import type { ApiConfig } from "./config.js";

export interface CircleIrisMessage {
  message: string;
  attestation: string;
  status: "pending_confirmations" | "complete" | string;
  eventNonce?: string;
}

interface CircleIrisV2Response {
  messages?: CircleIrisMessage[];
}

export interface TrackedCctpTransfer {
  sourceDomain: number;
  evmTxHash: string;
  status: "polling" | "attested" | "settled" | "failed";
  messageHex?: string;
  attestationHex?: string;
  stellarTxHash?: string;
  error?: string;
  updatedAt: string;
}

/**
 * Polls Circle Sandbox Iris V2 API for EVM Sepolia (0) / Base Sepolia (6) CCTP burn attestations.
 */
export class CircleIrisWorker {
  private readonly cfg: ApiConfig;
  private readonly tracked = new Map<string, TrackedCctpTransfer>();

  constructor(cfg: ApiConfig) {
    this.cfg = cfg;
  }

  public async trackBurn(sourceDomain: number, evmTxHash: string): Promise<TrackedCctpTransfer> {
    const key = `${sourceDomain}:${evmTxHash.toLowerCase()}`;
    const existing = this.tracked.get(key);
    const entry: TrackedCctpTransfer = existing ?? {
      sourceDomain,
      evmTxHash,
      status: "polling",
      updatedAt: new Date().toISOString(),
    };
    this.tracked.set(key, entry);

    const url = `${this.cfg.circleIrisApiUrl.replace(/\/$/, "")}/v2/messages/${sourceDomain}?transactionHash=${encodeURIComponent(evmTxHash)}`;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        entry.updatedAt = new Date().toISOString();
        return entry;
      }
      const data = (await res.json()) as CircleIrisV2Response;
      const msg = data.messages?.[0];
      if (msg && msg.status === "complete" && msg.attestation && msg.attestation !== "PENDING") {
        entry.status = "attested";
        entry.messageHex = msg.message;
        entry.attestationHex = msg.attestation;
      }
      entry.updatedAt = new Date().toISOString();
      return entry;
    } catch (err) {
      entry.error = err instanceof Error ? err.message : String(err);
      entry.updatedAt = new Date().toISOString();
      return entry;
    }
  }

  public listTracked(): TrackedCctpTransfer[] {
    return Array.from(this.tracked.values());
  }
}
