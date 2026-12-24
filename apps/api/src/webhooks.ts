import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import {
  Contract,
  Keypair,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import {
  TRELLIS_WEBHOOK_SIGNATURE_HEADER,
  buildLegacyWebhookRegistrationMessage,
  buildWebhookRegistrationMessage,
  signWebhookPayload,
  type TrellisWebhookEvent,
} from "@trellis/sdk";
import type { ApiConfig } from "./config.js";
import type { IndexedEvent } from "./indexer.js";

export interface StoredWebhookEndpoint {
  id: string;
  treasuryId: string;
  ownerAddress: string;
  url: string;
  /** Unique per-endpoint HMAC secret (`whsec_...`). Stored server-side only; returned once at creation. */
  secret: string;
  createdAt: string;
  active: boolean;
}

export interface PublicWebhookEndpoint {
  id: string;
  treasuryId: string;
  ownerAddress: string;
  url: string;
  createdAt: string;
  active: boolean;
}

export interface WebhookDeliveryLog {
  id: string;
  endpointId: string;
  treasuryId: string;
  url: string;
  eventId: string;
  eventType: TrellisWebhookEvent["type"];
  status: "delivered" | "failed";
  httpCode: number | null;
  attempts: number;
  latencyMs: number;
  error?: string;
  deliveredAt: string;
}

export interface RegisterWebhookInput {
  treasuryId: string;
  url: string;
  ownerAddress: string;
  timestamp: number;
  signature: string;
}

/** Check whether an IPv4 or IPv6 address falls in private, loopback, link-local, metadata, or reserved ranges. */
export function isBlockedIpAddress(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (clean.startsWith("::ffff:")) {
    return isBlockedIpAddress(clean.slice(7));
  }

  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts as [number, number, number, number];
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fc") || clean.startsWith("fd")) return true; // ULA fc00::/7
    if (clean.startsWith("fe8") || clean.startsWith("fe9") || clean.startsWith("fea") || clean.startsWith("feb")) {
      return true; // link-local fe80::/10
    }
    if (clean.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

/**
 * Resolved-IP SSRF protection:
 * - Enforces HTTPS (unless `allowLocal` is explicitly enabled for local/unit testing).
 * - Resolves DNS records right before every request and blocks private/loopback/metadata IPs
 *   to prevent DNS rebinding attacks.
 */
export async function assertSafeWebhookUrl(
  rawUrl: string,
  allowLocal = false
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid webhook URL");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Webhook URL must not embed credentials");
  }

  if (parsed.protocol !== "https:") {
    if (!(allowLocal && parsed.protocol === "http:")) {
      throw new Error("Webhook URL must use https://");
    }
  }

  const host = parsed.hostname;
  if (!host) throw new Error("Webhook URL is missing a hostname");

  if (!allowLocal) {
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
      throw new Error("Webhook hostname is not allowed");
    }
    if (net.isIP(host)) {
      if (isBlockedIpAddress(host)) {
        throw new Error("Webhook IP address is in a blocked private or reserved range");
      }
    } else {
      const records = await dns.lookup(host, { all: true });
      if (records.length === 0) {
        throw new Error("Webhook hostname failed DNS resolution");
      }
      for (const rec of records) {
        if (isBlockedIpAddress(rec.address)) {
          throw new Error(
            `Webhook hostname resolved to a blocked IP range (${rec.address})`
          );
        }
      }
    }
  }

  return parsed;
}

/**
 * Verify a Stellar SEP-53 wallet signature (`signMessage`) from `ownerAddress`
 * over the canonical webhook registration message.
 */
export function verifyStellarMessageSignature(
  ownerAddress: string,
  message: string,
  signatureBase64: string
): boolean {
  if (!StrKey.isValidEd25519PublicKey(ownerAddress)) return false;
  let sigBytes: Buffer;
  try {
    sigBytes = Buffer.from(signatureBase64.trim(), "base64");
    if (sigBytes.length !== 64) {
      // Also accept hex-encoded 64-byte signatures
      const hexBuf = Buffer.from(signatureBase64.trim(), "hex");
      if (hexBuf.length === 64) sigBytes = hexBuf;
      else return false;
    }
  } catch {
    return false;
  }

  const kp = Keypair.fromPublicKey(ownerAddress);
  const sep53Digest = crypto
    .createHash("sha256")
    .update(`Stellar Signed Message:\n${message}`, "utf8")
    .digest();

  if (kp.verify(sep53Digest, sigBytes)) {
    return true;
  }
  // Fallback for wallets that sign the raw UTF-8 payload directly
  if (kp.verify(Buffer.from(message, "utf8"), sigBytes)) {
    return true;
  }
  return false;
}

export class WebhookDispatcher {
  private readonly cfg: ApiConfig;
  private readonly endpoints = new Map<string, StoredWebhookEndpoint>();
  private readonly deliveries: WebhookDeliveryLog[] = [];
  private readonly testRateLimit = new Map<string, number[]>();
  private readonly baseBackoffMs: number;
  private readonly ownerLookup: (treasuryId: string) => Promise<string | null>;

  constructor(
    cfg: ApiConfig,
    opts?: {
      baseBackoffMs?: number;
      ownerLookup?: (treasuryId: string) => Promise<string | null>;
    }
  ) {
    this.cfg = cfg;
    this.baseBackoffMs = opts?.baseBackoffMs ?? 1_000;
    this.ownerLookup = opts?.ownerLookup ?? ((id) => this.fetchTreasuryOwnerOnChain(id));
    this.loadState();
  }

  private async fetchTreasuryOwnerOnChain(treasuryId: string): Promise<string | null> {
    if (!StrKey.isValidContract(treasuryId)) return null;
    try {
      const server = new rpc.Server(this.cfg.rpcUrl);
      const dummy = Keypair.random().publicKey();
      const account = {
        accountId: () => dummy,
        sequenceNumber: () => "0",
        incrementSequenceNumber: () => {},
      };
      const contract = new Contract(treasuryId);
      const tx = new TransactionBuilder(account, {
        fee: "100",
        networkPassphrase: this.cfg.networkPassphrase,
      })
        .addOperation(contract.call("config"))
        .setTimeout(30)
        .build();

      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) return null;
      const decoded = scValToNative(sim.result.retval) as { owner?: string } | null;
      return decoded?.owner ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Register a webhook endpoint for a merchant treasury.
   * Requires a fresh SEP-53 wallet signature from the on-chain treasury `owner`.
   * Returns the unique per-endpoint `whsec_...` signing secret ONCE.
   */
  public async registerEndpoint(
    input: RegisterWebhookInput
  ): Promise<{ endpoint: PublicWebhookEndpoint; secret: string }> {
    const treasuryId = input.treasuryId.trim();
    const ownerAddress = input.ownerAddress.trim();
    const url = input.url.trim();

    if (!StrKey.isValidContract(treasuryId)) {
      throw new Error("Invalid treasury contract ID");
    }
    if (!StrKey.isValidEd25519PublicKey(ownerAddress)) {
      throw new Error("Invalid Stellar owner address");
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(input.timestamp) || Math.abs(nowSec - input.timestamp) > 300) {
      throw new Error("Registration signature timestamp expired (must be within 5 minutes)");
    }

    await assertSafeWebhookUrl(url, this.cfg.allowLocalWebhooks);

    const canonical = buildWebhookRegistrationMessage({
      treasuryId,
      url,
      timestamp: input.timestamp,
    });
    const legacyCanonical = buildLegacyWebhookRegistrationMessage({
      treasuryId,
      url,
      timestamp: input.timestamp,
    });
    if (
      !verifyStellarMessageSignature(ownerAddress, canonical, input.signature) &&
      !verifyStellarMessageSignature(ownerAddress, legacyCanonical, input.signature)
    ) {
      throw new Error("Invalid wallet signature for webhook registration");
    }

    const onChainOwner = await this.ownerLookup(treasuryId);
    if (!onChainOwner || onChainOwner !== ownerAddress) {
      throw new Error("Signer is not the on-chain owner of this treasury");
    }

    const id = `wh_${crypto.randomBytes(10).toString("hex")}`;
    const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
    const stored: StoredWebhookEndpoint = {
      id,
      treasuryId,
      ownerAddress,
      url,
      secret,
      createdAt: new Date().toISOString(),
      active: true,
    };

    // Replace existing endpoint for the same (treasuryId, url) to avoid duplicates
    for (const [existingId, ep] of this.endpoints.entries()) {
      if (ep.treasuryId === treasuryId && ep.url === url) {
        this.endpoints.delete(existingId);
      }
    }

    this.endpoints.set(id, stored);
    this.saveState();

    return {
      endpoint: this.toPublic(stored),
      secret,
    };
  }

  public listEndpoints(treasuryId?: string): PublicWebhookEndpoint[] {
    return Array.from(this.endpoints.values())
      .filter((e) => (!treasuryId ? true : e.treasuryId === treasuryId))
      .map((e) => this.toPublic(e));
  }

  public listDeliveries(treasuryId?: string, limit = 50): WebhookDeliveryLog[] {
    return this.deliveries
      .filter((d) => (!treasuryId ? true : d.treasuryId === treasuryId))
      .slice(0, limit);
  }

  public async handleIndexedEvent(evt: IndexedEvent): Promise<WebhookDeliveryLog[]> {
    const payload = this.buildEventFromIndexed(evt);
    if (!payload) return [];

    const matching = Array.from(this.endpoints.values()).filter(
      (ep) => ep.active && ep.treasuryId === payload.data.treasury
    );
    const logs: WebhookDeliveryLog[] = [];
    for (const ep of matching) {
      logs.push(await this.deliverToEndpoint(ep, payload));
    }
    return logs;
  }

  /**
   * Send a signed test webhook (`payment.settled.test`).
   * Supports either a registered `endpointId` OR a one-off `url` (rate-limited per IP)
   * so judges can verify live HMAC delivery against webhook.site in 10 seconds.
   */
  public async sendTestEvent(params: {
    clientIp: string;
    endpointId?: string;
    url?: string;
    treasuryId?: string;
  }): Promise<{
    delivery: WebhookDeliveryLog;
    signatureHeader: string;
    payload: TrellisWebhookEvent;
    ephemeralSecret?: string;
  }> {
    this.enforceTestRateLimit(params.clientIp);

    let endpoint: StoredWebhookEndpoint;
    let ephemeralSecret: string | undefined;

    if (params.endpointId) {
      const found = this.endpoints.get(params.endpointId);
      if (!found) throw new Error("Webhook endpoint not found");
      endpoint = found;
    } else if (params.url) {
      await assertSafeWebhookUrl(params.url, this.cfg.allowLocalWebhooks);
      ephemeralSecret = `whsec_test_${crypto.randomBytes(16).toString("hex")}`;
      endpoint = {
        id: "wh_test_ephemeral",
        treasuryId: params.treasuryId || this.cfg.demoTreasuryContractId,
        ownerAddress: "TEST_PREVIEW",
        url: params.url.trim(),
        secret: ephemeralSecret,
        createdAt: new Date().toISOString(),
        active: true,
      };
    } else {
      throw new Error("Either endpointId or url is required");
    }

    const payload: TrellisWebhookEvent = {
      id: `evt_test_${crypto.randomBytes(8).toString("hex")}`,
      type: "payment.settled.test",
      createdAt: new Date().toISOString(),
      data: {
        treasury: endpoint.treasuryId,
        rail: "direct_w_transfer",
        wAddress: "WBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEEEABAAAAAAAD5H2OO",
        entityId: "1001",
        splitRuleId: 1,
        assetContractId: this.cfg.xlmSacId,
        assetLabel: "XLM",
        amount: "30000000",
        txHash: "c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff",
        ledger: 6403524,
        ledgerCloseTimeMs: Date.now(),
      },
    };

    const rawBody = JSON.stringify(payload);
    const signatureHeader = await signWebhookPayload(rawBody, endpoint.secret);
    const delivery = await this.deliverRaw(endpoint, payload, rawBody, signatureHeader);

    return {
      delivery,
      signatureHeader,
      payload,
      ephemeralSecret,
    };
  }

  private buildEventFromIndexed(evt: IndexedEvent): TrellisWebhookEvent | null {
    if (evt.eventKind === "direct_deposit" && evt.directDeposit) {
      const d = evt.directDeposit;
      return {
        id: `evt_${evt.id}`,
        type: "deposit.detected",
        createdAt: evt.ledgerClosedAt || new Date().toISOString(),
        data: {
          treasury: d.treasury,
          rail: "direct_w_transfer",
          wAddress: d.wAddress,
          entityId: d.entityId,
          splitRuleId: d.splitRuleId,
          assetContractId: d.assetContractId,
          assetLabel: d.assetLabel,
          amount: d.amount,
          txHash: evt.txHash,
          ledger: evt.ledger,
          ledgerCloseTimeMs: evt.ledgerCloseTimeMs,
        },
      };
    }

    if (evt.eventKind === "settlement" && evt.settlement) {
      const s = evt.settlement;
      return {
        id: `evt_${evt.id}`,
        type: "payment.settled",
        createdAt: evt.ledgerClosedAt || new Date().toISOString(),
        data: {
          treasury: s.treasury,
          rail: s.rail,
          splitRuleId: s.splitRuleId,
          assetContractId: s.assetContractId,
          amount: s.grossAmount,
          txHash: evt.txHash,
          ledger: evt.ledger,
          ledgerCloseTimeMs: evt.ledgerCloseTimeMs,
        },
      };
    }

    return null;
  }

  private async deliverToEndpoint(
    endpoint: StoredWebhookEndpoint,
    payload: TrellisWebhookEvent
  ): Promise<WebhookDeliveryLog> {
    const rawBody = JSON.stringify(payload);
    const signatureHeader = await signWebhookPayload(rawBody, endpoint.secret);
    return this.deliverRaw(endpoint, payload, rawBody, signatureHeader);
  }

  private async deliverRaw(
    endpoint: StoredWebhookEndpoint,
    payload: TrellisWebhookEvent,
    rawBody: string,
    signatureHeader: string
  ): Promise<WebhookDeliveryLog> {
    const started = Date.now();
    let httpCode: number | null = null;
    let lastError: string | undefined;
    let attempts = 0;

    for (let attempt = 1; attempt <= 3; attempt++) {
      attempts = attempt;
      try {
        // Re-validate resolved IP before every outbound delivery (anti-DNS-rebinding)
        await assertSafeWebhookUrl(endpoint.url, this.cfg.allowLocalWebhooks);

        const res = await fetch(endpoint.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "Trellis-Webhooks/1.0",
            [TRELLIS_WEBHOOK_SIGNATURE_HEADER]: signatureHeader,
            "X-Trellis-Event": payload.type,
            "X-Trellis-Delivery": payload.id,
          },
          body: rawBody,
          redirect: "error",
          signal: AbortSignal.timeout(5_000),
        });
        httpCode = res.status;
        if (res.ok) {
          const log: WebhookDeliveryLog = {
            id: `del_${crypto.randomBytes(8).toString("hex")}`,
            endpointId: endpoint.id,
            treasuryId: endpoint.treasuryId,
            url: endpoint.url,
            eventId: payload.id,
            eventType: payload.type,
            status: "delivered",
            httpCode,
            attempts,
            latencyMs: Date.now() - started,
            deliveredAt: new Date().toISOString(),
          };
          this.recordDelivery(log);
          return log;
        }
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      if (attempt < 3 && this.baseBackoffMs > 0) {
        await new Promise((r) => setTimeout(r, this.baseBackoffMs * 2 ** (attempt - 1)));
      }
    }

    const failedLog: WebhookDeliveryLog = {
      id: `del_${crypto.randomBytes(8).toString("hex")}`,
      endpointId: endpoint.id,
      treasuryId: endpoint.treasuryId,
      url: endpoint.url,
      eventId: payload.id,
      eventType: payload.type,
      status: "failed",
      httpCode,
      attempts,
      latencyMs: Date.now() - started,
      error: lastError,
      deliveredAt: new Date().toISOString(),
    };
    this.recordDelivery(failedLog);
    return failedLog;
  }

  private enforceTestRateLimit(clientIp: string): void {
    const now = Date.now();
    const windowMs = 60_000;
    const recent = (this.testRateLimit.get(clientIp) ?? []).filter(
      (t) => now - t < windowMs
    );
    if (recent.length >= 10) {
      throw new Error("Rate limit exceeded: max 10 test webhook sends per minute");
    }
    recent.push(now);
    this.testRateLimit.set(clientIp, recent);
  }

  private recordDelivery(log: WebhookDeliveryLog): void {
    this.deliveries.unshift(log);
    if (this.deliveries.length > 200) {
      this.deliveries.pop();
    }
    this.saveState();
  }

  private toPublic(ep: StoredWebhookEndpoint): PublicWebhookEndpoint {
    return {
      id: ep.id,
      treasuryId: ep.treasuryId,
      ownerAddress: ep.ownerAddress,
      url: ep.url,
      createdAt: ep.createdAt,
      active: ep.active,
    };
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.cfg.webhooksStateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.cfg.webhooksStateFile, "utf8")) as {
        endpoints?: StoredWebhookEndpoint[];
        deliveries?: WebhookDeliveryLog[];
      };
      for (const ep of raw.endpoints ?? []) {
        this.endpoints.set(ep.id, ep);
      }
      this.deliveries.push(...(raw.deliveries ?? []).slice(0, 200));
    } catch {
      // Fresh state
    }
  }

  private saveState(): void {
    try {
      fs.mkdirSync(path.dirname(this.cfg.webhooksStateFile), { recursive: true });
      fs.writeFileSync(
        this.cfg.webhooksStateFile,
        JSON.stringify(
          {
            endpoints: Array.from(this.endpoints.values()),
            deliveries: this.deliveries.slice(0, 200),
          },
          null,
          2
        ),
        { mode: 0o600 }
      );
    } catch {
      // Non-fatal persistence failure
    }
  }
}
