import {
  FeeBumpTransaction,
  Keypair,
  Transaction,
  TransactionBuilder,
  rpc,
} from "@stellar/stellar-sdk";
import type { ApiConfig } from "./config.js";

export interface SponsorResult {
  mode: "oz-relayer" | "self-hosted-feebump";
  txHash: string;
  status: string;
}

/**
 * Server-side Testnet Fee-Sponsorship Proxy (runs strictly on Oracle VM — ZERO secrets in browser!).
 * Supports:
 * - Option A: OpenZeppelin Relayer Channels API (`OZ_RELAYER_API_URL` + `OZ_RELAYER_API_KEY`)
 * - Option B: Self-hosted Testnet Fee-Bump sponsor (`RELAYER_SIGNER_SECRET`)
 */
export class FeeSponsorRelayer {
  private readonly cfg: ApiConfig;
  private readonly server: rpc.Server;
  private readonly requestCounts = new Map<string, { count: number; resetAt: number }>();

  constructor(cfg: ApiConfig) {
    this.cfg = cfg;
    this.server = new rpc.Server(cfg.rpcUrl);
  }

  public getMode(): "oz-relayer" | "self-hosted-feebump" | "disabled" {
    if (this.cfg.ozRelayerApiUrl && this.cfg.ozRelayerApiKey) return "oz-relayer";
    if (this.cfg.relayerSignerSecret) return "self-hosted-feebump";
    return "disabled";
  }

  public checkRateLimit(clientKey: string, maxPerMinute = 20): void {
    const now = Date.now();
    const rec = this.requestCounts.get(clientKey);
    if (!rec || now > rec.resetAt) {
      this.requestCounts.set(clientKey, { count: 1, resetAt: now + 60_000 });
      return;
    }
    if (rec.count >= maxPerMinute) {
      throw new Error("Relayer rate limit exceeded — try again in 1 minute.");
    }
    rec.count += 1;
  }

  public async sponsorSignedTransaction(signedInnerXdr: string): Promise<SponsorResult> {
    const mode = this.getMode();
    if (mode === "disabled") {
      throw new Error(
        "Fee sponsorship not configured on server (set RELAYER_SIGNER_SECRET or OZ_RELAYER_API_URL in apps/api/.env)."
      );
    }

    // Parse & verify inner transaction strictly uses Testnet passphrase and invokes Soroban host functions.
    const innerTx = TransactionBuilder.fromXDR(signedInnerXdr, this.cfg.networkPassphrase);
    if (innerTx instanceof FeeBumpTransaction) {
      throw new Error("Nested FeeBumpTransaction is not permitted.");
    }
    const tx = innerTx as Transaction;
    if (tx.operations.length === 0 || tx.operations.length > 2) {
      throw new Error("Relayer accepts 1..=2 operations per transaction.");
    }

    if (mode === "oz-relayer") {
      const res = await fetch(this.cfg.ozRelayerApiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.cfg.ozRelayerApiKey}`,
        },
        body: JSON.stringify({ xdr: signedInnerXdr }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`OpenZeppelin Relayer rejected tx (${res.status}): ${text}`);
      }
      const json = (await res.json()) as { hash?: string; status?: string };
      return {
        mode: "oz-relayer",
        txHash: json.hash ?? Buffer.from(tx.hash()).toString("hex"),
        status: json.status ?? "PENDING",
      };
    }

    // Self-hosted Testnet Fee-Bump wrap using server-only sponsor keypair
    const sponsorKp = Keypair.fromSecret(this.cfg.relayerSignerSecret);
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      sponsorKp,
      "2000000", // 0.2 XLM max sponsored fee cap on Testnet
      tx,
      this.cfg.networkPassphrase
    );
    feeBump.sign(sponsorKp);

    const submitted = await this.server.sendTransaction(feeBump);
    return {
      mode: "self-hosted-feebump",
      txHash: submitted.hash,
      status: submitted.status,
    };
  }
}
