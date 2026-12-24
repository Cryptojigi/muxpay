import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import type { ApiConfig } from "./config.js";
import type { IndexedEvent, NormalizedDirectDeposit } from "./indexer.js";

/**
 * Deterministic 32-byte `tx_ref` for `reconcile_direct_deposit`:
 * `sha256(txHash || ":" || eventId)` — guarantees zero collisions even when
 * a single Stellar transaction contains multiple SAC transfers to the same treasury.
 */
export function computeDirectDepositTxRef(txHash: string, eventId: string): Buffer {
  return crypto
    .createHash("sha256")
    .update(`${txHash.trim()}:${eventId.trim()}`)
    .digest();
}

export interface ReconcileSubmissionInput {
  treasury: string;
  reconcilerPubkey: string;
  txRefBytes: Buffer;
  txRefHex: string;
  wAddress: string;
  assetContractId: string;
  amount: bigint;
}

export interface ReconcileSubmissionResult {
  reconcileTxHash: string;
  ledger?: number;
  alreadyClaimed?: boolean;
}

export interface ReconciledRecord {
  txRefHex: string;
  depositTxHash: string;
  depositEventId: string;
  treasury: string;
  wAddress: string;
  assetContractId: string;
  amount: string;
  status: "reconciled" | "already_claimed" | "failed";
  reconcileTxHash?: string;
  error?: string;
  updatedAt: string;
}

export type ReconcileSubmitter = (
  input: ReconcileSubmissionInput
) => Promise<ReconcileSubmissionResult>;

/** Build exact Soroban ScVal arguments for Trellis treasury `reconcile_direct_deposit`. */
export function buildReconcileDirectDepositArgs(
  input: ReconcileSubmissionInput
): xdr.ScVal[] {
  return [
    Address.fromString(input.reconcilerPubkey).toScVal(),
    xdr.ScVal.scvBytes(input.txRefBytes),
    Address.fromString(input.wAddress).toScVal(),
    Address.fromString(input.assetContractId).toScVal(),
    nativeToScVal(input.amount, { type: "i128" }),
  ];
}

function isDepositAlreadyClaimedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("DepositAlreadyClaimed") ||
    msg.includes("Error(Contract, #219)") ||
    /#219\b/.test(msg)
  );
}

/**
 * Server-side Rail B Auto-Reconciler:
 * Watches indexed CAP-84 SAC `transfer` deposits carrying `to_muxed_id`,
 * verifies the treasury is enabled for auto-reconciliation, and submits
 * `reconcile_direct_deposit` using a dedicated non-owner `RECONCILER_SECRET` keypair.
 *
 * Security & Idempotency:
 * - `RECONCILER_SECRET` holds ZERO owner privileges on the treasury contract.
 * - On-chain solvency (`amount <= live_balance - accounted`) & replay (`DirectDepositClaimed(tx_ref)`)
 *   cap worst-case blast radius.
 * - Persisted state + `DepositAlreadyClaimed` (#219) idempotency prevent duplicate submissions.
 */
export class AutoReconciler {
  private readonly cfg: ApiConfig;
  private readonly enabledTreasuries: Set<string>;
  private readonly reconcilerKeypair: Keypair | null;
  private readonly submitter: ReconcileSubmitter;
  private readonly records = new Map<string, ReconciledRecord>();
  private readonly inFlight = new Set<string>();
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;

  constructor(
    cfg: ApiConfig,
    opts?: {
      submitter?: ReconcileSubmitter;
      reconcilerPubkeyOverride?: string;
      maxAttempts?: number;
      baseBackoffMs?: number;
    }
  ) {
    this.cfg = cfg;
    this.enabledTreasuries = new Set(cfg.reconcileTreasuries);
    this.reconcilerKeypair = cfg.reconcilerSecret
      ? Keypair.fromSecret(cfg.reconcilerSecret)
      : null;
    this.maxAttempts = opts?.maxAttempts ?? 3;
    this.baseBackoffMs = opts?.baseBackoffMs ?? 1_500;
    this.submitter = opts?.submitter ?? ((input) => this.submitOnChain(input));
    this.reconcilerPubkeyOverride = opts?.reconcilerPubkeyOverride ?? null;
    this.loadState();
  }

  private readonly reconcilerPubkeyOverride: string | null;

  public getReconcilerPublicKey(): string | null {
    if (this.reconcilerKeypair) return this.reconcilerKeypair.publicKey();
    return this.reconcilerPubkeyOverride;
  }

  public isEnabled(): boolean {
    return this.getReconcilerPublicKey() !== null && this.enabledTreasuries.size > 0;
  }

  public getStatus() {
    const all = Array.from(this.records.values());
    return {
      enabled: this.isEnabled(),
      reconcilerPublicKey: this.getReconcilerPublicKey(),
      enabledTreasuries: Array.from(this.enabledTreasuries),
      reconciledCount: all.filter(
        (r) => r.status === "reconciled" || r.status === "already_claimed"
      ).length,
      failedCount: all.filter((r) => r.status === "failed").length,
    };
  }

  public listRecords(limit = 50, treasury?: string): ReconciledRecord[] {
    const all = Array.from(this.records.values())
      .filter((r) => (!treasury ? true : r.treasury === treasury))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return all.slice(0, limit);
  }

  public async handleIndexedEvent(evt: IndexedEvent): Promise<ReconciledRecord | null> {
    if (evt.eventKind !== "direct_deposit" || !evt.directDeposit) {
      return null;
    }
    return this.reconcileDeposit(evt.directDeposit, evt.txHash, evt.id);
  }

  public async reconcileDeposit(
    deposit: NormalizedDirectDeposit,
    txHash: string,
    eventId: string
  ): Promise<ReconciledRecord | null> {
    const pubkey = this.getReconcilerPublicKey();
    if (!pubkey || !this.enabledTreasuries.has(deposit.treasury)) {
      return null;
    }
    if (!txHash || !eventId || !deposit.assetContractId) {
      return null;
    }

    const txRefBytes = computeDirectDepositTxRef(txHash, eventId);
    const txRefHex = txRefBytes.toString("hex");

    const existing = this.records.get(txRefHex);
    if (existing && (existing.status === "reconciled" || existing.status === "already_claimed")) {
      return existing;
    }
    if (this.inFlight.has(txRefHex)) {
      return null;
    }

    this.inFlight.add(txRefHex);
    try {
      let lastError = "";
      for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
        try {
          const result = await this.submitter({
            treasury: deposit.treasury,
            reconcilerPubkey: pubkey,
            txRefBytes,
            txRefHex,
            wAddress: deposit.wAddress,
            assetContractId: deposit.assetContractId,
            amount: BigInt(deposit.amount),
          });

          const record: ReconciledRecord = {
            txRefHex,
            depositTxHash: txHash,
            depositEventId: eventId,
            treasury: deposit.treasury,
            wAddress: deposit.wAddress,
            assetContractId: deposit.assetContractId,
            amount: deposit.amount,
            status: result.alreadyClaimed ? "already_claimed" : "reconciled",
            reconcileTxHash: result.reconcileTxHash,
            updatedAt: new Date().toISOString(),
          };
          this.records.set(txRefHex, record);
          this.saveState();
          return record;
        } catch (err) {
          if (isDepositAlreadyClaimedError(err)) {
            const record: ReconciledRecord = {
              txRefHex,
              depositTxHash: txHash,
              depositEventId: eventId,
              treasury: deposit.treasury,
              wAddress: deposit.wAddress,
              assetContractId: deposit.assetContractId,
              amount: deposit.amount,
              status: "already_claimed",
              updatedAt: new Date().toISOString(),
            };
            this.records.set(txRefHex, record);
            this.saveState();
            return record;
          }
          lastError = err instanceof Error ? err.message : String(err);
          if (attempt < this.maxAttempts && this.baseBackoffMs > 0) {
            await new Promise((r) => setTimeout(r, this.baseBackoffMs * attempt));
          }
        }
      }

      const failedRecord: ReconciledRecord = {
        txRefHex,
        depositTxHash: txHash,
        depositEventId: eventId,
        treasury: deposit.treasury,
        wAddress: deposit.wAddress,
        assetContractId: deposit.assetContractId,
        amount: deposit.amount,
        status: "failed",
        error: lastError,
        updatedAt: new Date().toISOString(),
      };
      this.records.set(txRefHex, failedRecord);
      this.saveState();
      return failedRecord;
    } finally {
      this.inFlight.delete(txRefHex);
    }
  }

  private async submitOnChain(
    input: ReconcileSubmissionInput
  ): Promise<ReconcileSubmissionResult> {
    if (!this.reconcilerKeypair) {
      throw new Error("RECONCILER_SECRET is not configured");
    }
    const server = new rpc.Server(this.cfg.rpcUrl);
    const account = await server.getAccount(this.reconcilerKeypair.publicKey());
    const contract = new Contract(input.treasury);
    const args = buildReconcileDirectDepositArgs(input);

    const rawTx = new TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: this.cfg.networkPassphrase,
    })
      .addOperation(contract.call("reconcile_direct_deposit", ...args))
      .setTimeout(60)
      .build();

    const prepared = await server.prepareTransaction(rawTx);
    prepared.sign(this.reconcilerKeypair);
    const sendRes = await server.sendTransaction(prepared);

    if (sendRes.status === "ERROR") {
      throw new Error(
        `Reconcile RPC send error: ${JSON.stringify(sendRes.errorResult ?? sendRes.status)}`
      );
    }

    const hash = sendRes.hash;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1_500));
      const txStatus = await server.getTransaction(hash);
      if (txStatus.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return { reconcileTxHash: hash, ledger: txStatus.ledger };
      }
      if (txStatus.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(`Reconcile tx ${hash} failed on ledger`);
      }
    }
    throw new Error(`Reconcile tx ${hash} confirmation timeout`);
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.cfg.reconcilerStateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.cfg.reconcilerStateFile, "utf8")) as {
        records?: ReconciledRecord[];
      };
      for (const r of raw.records ?? []) {
        this.records.set(r.txRefHex, r);
      }
    } catch {
      // Fresh state
    }
  }

  private saveState(): void {
    try {
      fs.mkdirSync(path.dirname(this.cfg.reconcilerStateFile), { recursive: true });
      fs.writeFileSync(
        this.cfg.reconcilerStateFile,
        JSON.stringify(
          { records: Array.from(this.records.values()).slice(-500) },
          null,
          2
        )
      );
    } catch {
      // Non-fatal persistence failure
    }
  }
}
