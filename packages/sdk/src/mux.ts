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
