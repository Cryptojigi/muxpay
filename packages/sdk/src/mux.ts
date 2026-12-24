import {
  StrKey,
  encodeMuxedContractAddress,
} from "@stellar/stellar-sdk";

export const MAX_SPLIT_RULE_ID = 0x0fff; // 4095 (12 bits)
export const MAX_ENTITY_ID = 0x0000_ffff_ffff_ffffn; // 48 bits

const KIND_SHIFT = 60n;
const SPLIT_RULE_SHIFT = 48n;
const SPLIT_RULE_MASK = 0x0fffn;
const ENTITY_ID_MASK = 0x0000_ffff_ffff_ffffn;

export enum MuxKind {
  Invoice = 0,
  VirtualAccount = 1,
  EscrowBucket = 2,
  CctpRoute = 3,
}

export interface DecodedMuxId {
  kind: MuxKind;
  splitRuleId: number;
  entityId: bigint;
  raw: bigint;
}

export interface DecodedMuxedContract {
  contractId: string;
  muxId: DecodedMuxId;
  wAddress: string;
}

/**
 * Bit-pack `[63..60: kind | 59..48: splitRuleId | 47..0: entityId]` matching `muxpay-common` bit-for-bit.
 */
export function encodeMuxId(kind: MuxKind, splitRuleId: number, entityId: bigint): bigint {
  if (!Number.isInteger(splitRuleId) || splitRuleId < 0 || splitRuleId > MAX_SPLIT_RULE_ID) {
    throw new RangeError(`splitRuleId must be 0..=${MAX_SPLIT_RULE_ID}, got ${splitRuleId}`);
  }
  if (entityId < 0n || entityId > MAX_ENTITY_ID) {
    throw new RangeError(`entityId must be 0..=${MAX_ENTITY_ID}, got ${entityId}`);
  }
  return (
    (BigInt(kind) << KIND_SHIFT) |
    (BigInt(splitRuleId) << SPLIT_RULE_SHIFT) |
    (entityId & ENTITY_ID_MASK)
  );
}

/** Decode a bit-packed CAP-84 `u64` MuxId. */
export function decodeMuxId(raw: bigint): DecodedMuxId {
  if (raw < 0n || raw > 0xffff_ffff_ffff_ffffn) {
    throw new RangeError(`raw MuxId must be an unsigned 64-bit integer`);
  }
  const kindNum = Number((raw >> KIND_SHIFT) & 0x0fn);
  if (kindNum < 0 || kindNum > 3) {
    throw new RangeError(`Unsupported MuxKind discriminant: ${kindNum}`);
  }
  const splitRuleId = Number((raw >> SPLIT_RULE_SHIFT) & SPLIT_RULE_MASK);
  const entityId = raw & ENTITY_ID_MASK;
  return {
    kind: kindNum as MuxKind,
    splitRuleId,
    entityId,
    raw,
  };
}

/** Generate a zero-gas Protocol 30 CAP-84 `W...` virtual deposit address for a merchant treasury. */
export function createVirtualAddress(
  treasuryContractId: string,
  kind: MuxKind,
  splitRuleId: number,
  entityId: bigint
): DecodedMuxedContract {
  if (!StrKey.isValidContract(treasuryContractId)) {
    throw new Error(`Invalid Stellar C... contract ID: ${treasuryContractId}`);
  }
  const raw = encodeMuxId(kind, splitRuleId, entityId);
  const wAddress = encodeMuxedContractAddress(treasuryContractId, raw.toString());
  return {
    contractId: treasuryContractId,
    muxId: { kind, splitRuleId, entityId, raw },
    wAddress,
  };
}

/** Validate and unpack a Protocol 30 CAP-84 `W...` address into its `C...` treasury and bit-packed `MuxId`. */
export function inspectVirtualAddress(wAddress: string): DecodedMuxedContract {
  if (!StrKey.isValidMuxedContract(wAddress)) {
    throw new Error(`Invalid Protocol 30 CAP-84 W... address: ${wAddress}`);
  }
  const decoded = StrKey.decodeMuxedContract(wAddress);
  const contractId = StrKey.encodeContract(Buffer.from(decoded.subarray(0, 32)));
  const view = new DataView(decoded.buffer, decoded.byteOffset + 32, 8);
  const rawId = view.getBigUint64(0, false);
  return {
    contractId,
    muxId: decodeMuxId(rawId),
    wAddress,
  };
}

export function isValidVirtualAddress(wAddress: string): boolean {
  return StrKey.isValidMuxedContract(wAddress);
}

/** Minimal shape of a Soroban RPC `getEvents` / `queryEvents` (`xdrFormat: "json"`) event. */
export interface SacTransferEventInput {
  id?: string;
  ledger?: number;
  ledgerClosedAt?: string;
  txHash?: string;
  contractId?: string;
  topicJson?: unknown[];
  valueJson?: unknown;
}

/** Structured CAP-84 Rail B direct deposit decoded from a live Stellar Asset Contract `transfer` event. */
export interface DecodedSacDeposit {
  treasury: string;
  from: string;
  assetContractId: string;
  assetLabel: string;
  amount: bigint;
  muxId: DecodedMuxId;
  wAddress: string;
  txHash: string;
  eventId: string;
  ledger: number;
  ledgerClosedAt: string;
}

function parseScJsonI128(val: unknown): bigint | null {
  if (typeof val === "bigint") return val;
  if (typeof val === "number" && Number.isFinite(val)) return BigInt(Math.trunc(val));
  if (typeof val === "string" && /^-?\d+$/.test(val)) return BigInt(val);
  if (val && typeof val === "object") {
    const rec = val as Record<string, unknown>;
    if ("i128" in rec) {
      const inner = rec.i128;
      if (typeof inner === "string" && /^-?\d+$/.test(inner)) return BigInt(inner);
      if (inner && typeof inner === "object") {
        const hl = inner as { hi?: string | number; lo?: string | number };
        if (hl.hi !== undefined && hl.lo !== undefined) {
          return (BigInt(hl.hi) << 64n) + BigInt.asUintN(64, BigInt(hl.lo));
        }
      }
    }
  }
  return null;
}

function parseScJsonU64(val: unknown): bigint | null {
  if (typeof val === "bigint") return val >= 0n ? val : null;
  if (typeof val === "number" && Number.isInteger(val) && val >= 0) return BigInt(val);
  if (typeof val === "string" && /^\d+$/.test(val)) return BigInt(val);
  if (val && typeof val === "object" && "u64" in val) {
    const inner = (val as { u64: unknown }).u64;
    if (typeof inner === "string" && /^\d+$/.test(inner)) return BigInt(inner);
    if (typeof inner === "number" && Number.isInteger(inner) && inner >= 0) return BigInt(inner);
  }
  return null;
}

/**
 * Decode a Protocol 30 Stellar Asset Contract `transfer` event (`xdrFormat: "json"`)
 * sent directly to a CAP-84 `W...` virtual deposit address (Rail B).
 *
 * Returns `null` if the event is not a SAC `transfer` to a `C...` contract carrying
 * a valid Trellis bit-packed `to_muxed_id`.
 */
export function decodeSacDepositEvent(event: SacTransferEventInput): DecodedSacDeposit | null {
  const topics = event.topicJson;
  if (!Array.isArray(topics) || topics.length < 3) return null;

  const t0 = topics[0] as { symbol?: string } | undefined;
  const t1 = topics[1] as { address?: string } | undefined;
  const t2 = topics[2] as { address?: string } | undefined;
  const t3 = topics[3] as { string?: string; symbol?: string } | undefined;

  if (t0?.symbol !== "transfer") return null;
  if (!t1?.address || !t2?.address) return null;
  if (!StrKey.isValidContract(t2.address)) return null;

  const valObj = event.valueJson as
    | { map?: Array<{ key?: { symbol?: string }; val?: unknown }> }
    | null
    | undefined;
  if (!valObj || !Array.isArray(valObj.map)) return null;

  let amount: bigint | null = null;
  let rawMuxId: bigint | null = null;
  for (const entry of valObj.map) {
    const key = entry?.key?.symbol;
    if (key === "amount") amount = parseScJsonI128(entry.val);
    if (key === "to_muxed_id") rawMuxId = parseScJsonU64(entry.val);
  }

  if (amount === null || amount <= 0n || rawMuxId === null) return null;

  let muxId: DecodedMuxId;
  try {
    muxId = decodeMuxId(rawMuxId);
  } catch {
    return null;
  }

  const wAddress = encodeMuxedContractAddress(t2.address, rawMuxId.toString());
  const rawLabel = t3?.string ?? t3?.symbol ?? "SAC";
  const assetLabel = rawLabel === "native" ? "XLM" : rawLabel.split(":")[0] || rawLabel;

  return {
    treasury: t2.address,
    from: t1.address,
    assetContractId: event.contractId ?? "",
    assetLabel,
    amount,
    muxId,
    wAddress,
    txHash: event.txHash ?? "",
    eventId: event.id ?? "",
    ledger: event.ledger ?? 0,
    ledgerClosedAt: event.ledgerClosedAt ?? "",
  };
}
