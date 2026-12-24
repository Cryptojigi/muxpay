export type TrellisWebhookEventType =
  | "deposit.detected"
  | "payment.settled"
  | "payment.settled.test";

export type MuxPayWebhookEventType = TrellisWebhookEventType;

export interface TrellisWebhookEventData {
  treasury: string;
  rail: "direct_w_transfer" | "hosted_checkout";
  wAddress?: string;
  entityId?: string;
  splitRuleId?: number;
  assetContractId?: string;
  assetLabel?: string;
  amount?: string;
  txHash: string;
  reconcileTxHash?: string;
  ledger: number;
  ledgerCloseTimeMs?: number | null;
}

export type MuxPayWebhookEventData = TrellisWebhookEventData;

export interface TrellisWebhookEvent {
  id: string;
  type: TrellisWebhookEventType;
  createdAt: string;
  data: TrellisWebhookEventData;
}

export type MuxPayWebhookEvent = TrellisWebhookEvent;

export interface VerifyWebhookOptions {
  /** Maximum allowed age/clock skew in seconds (default 300 = 5 minutes). */
  toleranceSeconds?: number;
  /** Override current Unix timestamp (seconds) for deterministic testing. */
  nowUnixSeconds?: number;
}

export const TRELLIS_WEBHOOK_SIGNATURE_HEADER = "x-trellis-signature";
/** Legacy signature header name preserved for backwards compatibility. */
export const MUXPAY_WEBHOOK_SIGNATURE_HEADER = "x-muxpay-signature";

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

function constantTimeEqualAscii(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto SubtleCrypto is required for Trellis webhook signing");
  }
  const key = await subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await subtle.sign("HMAC", key, enc.encode(message));
  return bytesToHex(new Uint8Array(sigBuf));
}

/**
 * Sign a raw JSON webhook body with an endpoint's `whsec_...` secret.
 * Returns the `X-Trellis-Signature` header value: `t=<unix_sec>,v1=<hex_hmac_sha256>`.
 */
export async function signWebhookPayload(
  rawBody: string,
  secret: string,
  timestampUnixSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  if (!secret) throw new Error("Webhook signing secret is required");
  const ts = Math.trunc(timestampUnixSeconds);
  const signedPayload = `${ts}.${rawBody}`;
  const v1 = await computeHmacSha256Hex(secret, signedPayload);
  return `t=${ts},v1=${v1}`;
}

/**
 * Verify an incoming `X-Trellis-Signature` webhook header in constant time
 * with replay-window enforcement (default 5 minutes).
 */
export async function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string,
  opts?: VerifyWebhookOptions
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t" && /^\d+$/.test(val)) {
      timestamp = Number(val);
    } else if (key === "v1" && /^[0-9a-fA-F]{64}$/.test(val)) {
      signatures.push(val.toLowerCase());
    }
  }

  if (timestamp === null || signatures.length === 0) return false;

  const tolerance = opts?.toleranceSeconds ?? 300;
  const now = opts?.nowUnixSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > tolerance) {
    return false;
  }

  const expected = await computeHmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  for (const candidate of signatures) {
    if (constantTimeEqualAscii(candidate, expected)) {
      return true;
    }
  }
  return false;
}

/** Canonical SEP-53 message signed by a treasury owner to register a webhook endpoint. */
export function buildWebhookRegistrationMessage(params: {
  treasuryId: string;
  url: string;
  timestamp: number;
}): string {
  return `Trellis Webhook Registration\ntreasury:${params.treasuryId.trim()}\nurl:${params.url.trim()}\ntimestamp:${Math.trunc(params.timestamp)}`;
}

/** Legacy SEP-53 message accepted during transition for backwards compatibility. */
export function buildLegacyWebhookRegistrationMessage(params: {
  treasuryId: string;
  url: string;
  timestamp: number;
}): string {
  return `MuxPay Webhook Registration\ntreasury:${params.treasuryId.trim()}\nurl:${params.url.trim()}\ntimestamp:${Math.trunc(params.timestamp)}`;
}
