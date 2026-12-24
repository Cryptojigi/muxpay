import { StrKey } from "@stellar/stellar-sdk";
import { TRELLIS_CCTP_HOOK_MAGIC } from "./constants.js";

const MAGIC_BYTES = new TextEncoder().encode(TRELLIS_CCTP_HOOK_MAGIC);
const EXPECTED_W_LEN = 69;
export const TRELLIS_HOOK_DATA_LEN = 79; // 8B magic + 2B len + 69B W...
export const MUXPAY_HOOK_DATA_LEN = TRELLIS_HOOK_DATA_LEN;

/**
 * Build canonical 79-byte `MUXPAY01` CCTP V2 `hookData` targeting a CAP-84 `W...` address.
 * Matched 1-to-1 by the deployed Stellar Domain 27 adapter (`contracts/muxpay-cctp-adapter`)
 * at verified BurnMessageV2 offset 376.
 */
export function buildCctpHookData(wAddress: string): Uint8Array {
  if (!StrKey.isValidMuxedContract(wAddress)) {
    throw new Error(`Invalid W... muxed contract address: ${wAddress}`);
  }
  const wBytes = new TextEncoder().encode(wAddress);
  if (wBytes.length !== EXPECTED_W_LEN) {
    throw new Error(`Expected 69-byte W... StrKey, got ${wBytes.length}`);
  }
  const out = new Uint8Array(TRELLIS_HOOK_DATA_LEN);
  out.set(MAGIC_BYTES, 0);
  out[8] = (EXPECTED_W_LEN >> 8) & 0xff;
  out[9] = EXPECTED_W_LEN & 0xff;
  out.set(wBytes, 10);
  return out;
}

/** Return 0x-prefixed hex `hookData` ready for EVM `TokenMessengerV2.depositForBurnWithHook`. */
export function buildCctpHookDataHex(wAddress: string): `0x${string}` {
  const bytes = buildCctpHookData(wAddress);
  return `0x${Buffer.from(bytes).toString("hex")}`;
}

/** Parse and validate 79-byte `MUXPAY01` hookData back into its `W...` StrKey. */
export function parseCctpHookData(data: Uint8Array): string {
  if (data.length < TRELLIS_HOOK_DATA_LEN) {
    throw new Error(`hookData too short: ${data.length} < ${TRELLIS_HOOK_DATA_LEN}`);
  }
  const magic = new TextDecoder().decode(data.subarray(0, 8));
  if (magic !== TRELLIS_CCTP_HOOK_MAGIC) {
    throw new Error(`Unexpected hookData magic: ${magic}`);
  }
  const len = (data[8]! << 8) | data[9]!;
  if (len !== EXPECTED_W_LEN) {
    throw new Error(`Unexpected W... length in hookData: ${len}`);
  }
  const wAddress = new TextDecoder().decode(data.subarray(10, 10 + EXPECTED_W_LEN));
  if (!StrKey.isValidMuxedContract(wAddress)) {
    throw new Error(`Invalid W... address inside hookData`);
  }
  return wAddress;
}

/** Convert a Stellar `C...` Soroban contract ID into a 0x-prefixed 32-byte EVM `bytes32` value. */
export function stellarContractToBytes32(contractId: string): `0x${string}` {
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`Invalid C... contract ID: ${contractId}`);
  }
  const raw32 = StrKey.decodeContract(contractId);
  return `0x${Buffer.from(raw32).toString("hex")}`;
}
