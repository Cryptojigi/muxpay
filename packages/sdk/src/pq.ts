import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { TRELLIS_PQ_CONTEXT_STRING } from "./constants.js";

export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
export const ML_DSA_65_SIGNATURE_BYTES = 3309;

export const TRELLIS_PQ_CONTEXT_BYTES = new TextEncoder().encode(TRELLIS_PQ_CONTEXT_STRING);
export const MUXPAY_PQ_CONTEXT_BYTES = TRELLIS_PQ_CONTEXT_BYTES;

export interface PostQuantumKeypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  publicKeyHex: string;
}

/**
 * Generate a NIST FIPS 204 ML-DSA-65 post-quantum keypair (1,952-byte public key).
 * Compatible natively with Stellar Protocol 30 CAP-87 `env.crypto().ml_dsa_65_verify`.
 */
export function generateMlDsa65Keypair(seed32?: Uint8Array): PostQuantumKeypair {
  const kp = seed32 ? ml_dsa65.keygen(seed32) : ml_dsa65.keygen();
  return {
    publicKey: kp.publicKey,
    secretKey: kp.secretKey,
    publicKeyHex: Buffer.from(kp.publicKey).toString("hex"),
  };
}

/**
 * Sign a contract payload using NIST FIPS 204 ML-DSA-65 with the mandatory 4th-parameter
 * on-chain domain-separation context (`"MUXPAY_PQ_V2"`), producing a 3,309-byte signature.
 */
export function signMlDsa65PolicyPayload(
  payload: Uint8Array,
  secretKey: Uint8Array,
  context: Uint8Array = TRELLIS_PQ_CONTEXT_BYTES
): Uint8Array {
  const sig = ml_dsa65.sign(payload, secretKey, { context });
  if (sig.length !== ML_DSA_65_SIGNATURE_BYTES) {
    throw new Error(`Unexpected ML-DSA-65 signature length: ${sig.length}`);
  }
  return sig;
}

/** Client-side pre-flight verification matching Stellar Core CAP-87 `ml_dsa_65_verify`. */
export function verifyMlDsa65PolicyPayload(
  payload: Uint8Array,
  signature: Uint8Array,
  publicKey: Uint8Array,
  context: Uint8Array = TRELLIS_PQ_CONTEXT_BYTES
): boolean {
  return ml_dsa65.verify(signature, payload, publicKey, { context });
}
