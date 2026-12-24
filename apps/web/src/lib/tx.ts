import {
  Address,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { inspectVirtualAddress, signMlDsa65PolicyPayload } from "@trellis/sdk";
import { TRELLIS_CONFIG, simulateContractRead } from "@/lib/contracts";

export type SignTxFn = (unsignedXdr: string) => Promise<string>;

export interface SubmittedTxResult<T = unknown> {
  hash: string;
  ledger: number;
  returnValue: T;
}

export interface SplitLegInput {
  recipient: string;
  bps: number;
}

export interface AllowedAssetInput {
  assetSacId: string;
  code: string;
  issuer: string | null;
  decimals: number;
  oraclePairId: string | null;
  allowClawback: boolean;
  enabled: boolean;
}

/** Convert decimal token amount (e.g. "5.25") into 7-decimal stroops BigInt safely without float precision bugs. */
export function decimalToStroops(amountStr: string, decimals = 7): bigint {
  const clean = amountStr.trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) {
    throw new Error("Enter a positive numeric amount.");
  }
  const [whole, frac = ""] = clean.split(".");
  const paddedFrac = frac.padEnd(decimals, "0").slice(0, decimals);
  const stroops = BigInt(whole!) * 10n ** BigInt(decimals) + BigInt(paddedFrac || "0");
  if (stroops <= 0n) {
    throw new Error("Amount must be greater than zero.");
  }
  return stroops;
}

/** Build exact Soroban `Vec<SplitLeg>` ScVal (lexicographically sorted map keys: `bps`, `recipient`). */
export function buildSplitLegsScVal(legs: SplitLegInput[]): xdr.ScVal {
  const scLegs = legs.map((leg) =>
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("bps"),
        val: xdr.ScVal.scvU32(leg.bps),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("recipient"),
        val: Address.fromString(leg.recipient.trim()).toScVal(),
      }),
    ])
  );
  return xdr.ScVal.scvVec(scLegs);
}

/** Compute SHA-256 hash bytes (32B) of an issuer string (or 32 zero bytes for native XLM). */
async function computeIssuerHash32(issuer: string | null): Promise<Uint8Array> {
  if (!issuer) return new Uint8Array(32);
  const bytes = new TextEncoder().encode(issuer.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return new Uint8Array(digest);
}

/** Build exact Soroban `AllowedAsset` ScVal (lexicographically sorted struct keys). */
export async function buildAllowedAssetScVal(
  cfg: AllowedAssetInput
): Promise<xdr.ScVal> {
  const issuerHash = await computeIssuerHash32(cfg.issuer);
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("allow_clawback"),
      val: xdr.ScVal.scvBool(cfg.allowClawback),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("asset"),
      val: Address.fromString(cfg.assetSacId.trim()).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("code"),
      val: xdr.ScVal.scvSymbol(cfg.code.trim().toUpperCase()),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("decimals"),
      val: xdr.ScVal.scvU32(cfg.decimals),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("enabled"),
      val: xdr.ScVal.scvBool(cfg.enabled),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("issuer_hash"),
      val: xdr.ScVal.scvBytes(issuerHash),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("oracle_pair_id"),
      val: cfg.oraclePairId
        ? xdr.ScVal.scvSymbol(cfg.oraclePairId)
        : xdr.ScVal.scvVoid(),
    }),
  ]);
}

/**
 * Core Soroban write-transaction lifecycle:
 * 1. Fetch fresh source account sequence from Stellar Testnet RPC.
 * 2. Build & simulate via `server.prepareTransaction` (catches contract errors BEFORE wallet popup).
 * 3. Prompt user's Stellar wallet (`Varial` / `Freighter` / `MetaMask`) via `signTransaction`.
 * 4. Submit signed tx and poll until ledger confirmation (`SUCCESS` or `FAILED`).
 */
export async function submitContractCall<T = unknown>(params: {
  sourceAddress: string;
  contractId: string;
  method: string;
  args: xdr.ScVal[];
  signTransaction: SignTxFn;
  onStatus?: (stage: string) => void;
}): Promise<SubmittedTxResult<T>> {
  const { sourceAddress, contractId, method, args, signTransaction, onStatus } =
    params;

  const server = new rpc.Server(TRELLIS_CONFIG.rpcUrl);
  onStatus?.("Checking account on Stellar Testnet…");

  let account;
  try {
    account = await server.getAccount(sourceAddress);
  } catch {
    throw new Error(
      "Your Testnet wallet has not been funded yet. Open Connect Wallet and click Claim Free Testnet XLM first."
    );
  }

  const contract = new Contract(contractId);
  const rawTx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: TRELLIS_CONFIG.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  onStatus?.("Simulating transaction safely…");
  const prepared = await server.prepareTransaction(rawTx);

  onStatus?.("Waiting for wallet approval…");
  const signedXdr = await signTransaction(prepared.toXDR());
  const signedTx = TransactionBuilder.fromXDR(
    signedXdr,
    TRELLIS_CONFIG.networkPassphrase
  );

  onStatus?.("Submitting to Stellar Protocol 30 Testnet…");
  const sendRes = await server.sendTransaction(signedTx);

  if (sendRes.status === "ERROR") {
    throw new Error(
      `Network rejected transaction: ${JSON.stringify(sendRes.errorResult ?? sendRes.status)}`
    );
  }

  onStatus?.("Confirming on ledger…");
  const hash = sendRes.hash;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const txStatus = await server.getTransaction(hash);
    if (txStatus.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      let decodedReturn: unknown = undefined;
      if (txStatus.returnValue) {
        try {
          decodedReturn = scValToNative(txStatus.returnValue);
        } catch {
          decodedReturn = undefined;
        }
      }
      return {
        hash,
        ledger: txStatus.ledger,
        returnValue: decodedReturn as T,
      };
    }
    if (txStatus.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error("Transaction failed on ledger. Please verify inputs and retry.");
    }
  }

  throw new Error(
    `Transaction ${hash.slice(0, 10)}… is still pending on Testnet. Check Stellar Expert shortly.`
  );
}

/** 1-click CAP-85 personal merchant treasury deployment via Trellis Factory `create_treasury`. */
export async function txCreateTreasury(
  ownerAddress: string,
  signTransaction: SignTxFn,
  onStatus?: (stage: string) => void
): Promise<SubmittedTxResult<string>> {
  const salt = new Uint8Array(32);
  crypto.getRandomValues(salt);
  return submitContractCall<string>({
    sourceAddress: ownerAddress,
    contractId: TRELLIS_CONFIG.factoryId,
    method: "create_treasury",
    args: [
      Address.fromString(ownerAddress).toScVal(),
      xdr.ScVal.scvBytes(salt),
    ],
    signTransaction,
    onStatus,
  });
}

/** Allowlist or pause a currency on the merchant's own Trellis treasury. */
export async function txSetAllowedAsset(
  treasuryId: string,
  ownerAddress: string,
  assetCfg: AllowedAssetInput,
  signTransaction: SignTxFn,
  onStatus?: (stage: string) => void
): Promise<SubmittedTxResult<void>> {
  const scAsset = await buildAllowedAssetScVal(assetCfg);
  return submitContractCall<void>({
    sourceAddress: ownerAddress,
    contractId: treasuryId,
    method: "set_allowed_asset",
    args: [scAsset],
    signTransaction,
    onStatus,
  });
}

/** Standard owner-signed split rule update (when PQ guard is off). */
export async function txUpsertSplitRule(
  treasuryId: string,
  ownerAddress: string,
  ruleId: number,
  legs: SplitLegInput[],
  active: boolean,
  signTransaction: SignTxFn,
  onStatus?: (stage: string) => void
): Promise<SubmittedTxResult<void>> {
  return submitContractCall<void>({
    sourceAddress: ownerAddress,
    contractId: treasuryId,
    method: "upsert_split_rule",
    args: [
      xdr.ScVal.scvU32(ruleId),
      buildSplitLegsScVal(legs),
      xdr.ScVal.scvBool(active),
    ],
    signTransaction,
    onStatus,
  });
}

/** CAP-87: Enable NIST FIPS 204 ML-DSA-65 Quantum-Safe Guard on a merchant treasury. */
export async function txEnablePqGuard(
  treasuryId: string,
  ownerAddress: string,
  pqPublicKey: Uint8Array,
  pqThresholdStroops: bigint,
  signTransaction: SignTxFn,
  onStatus?: (stage: string) => void
): Promise<SubmittedTxResult<bigint>> {
  return submitContractCall<bigint>({
    sourceAddress: ownerAddress,
    contractId: treasuryId,
    method: "enable_pq_guard",
    args: [
      xdr.ScVal.scvBytes(pqPublicKey),
      nativeToScVal(pqThresholdStroops, { type: "i128" }),
    ],
    signTransaction,
    onStatus,
  });
}

/** CAP-87: Execute a real on-chain `upsert_split_rule_pq` verified natively by Stellar Core `ml_dsa_65_verify`. */
export async function txUpsertSplitRulePq(params: {
  treasuryId: string;
  ownerAddress: string;
  ruleId: number;
  legs: SplitLegInput[];
  active: boolean;
  expectedNonce: bigint;
  pqSecretKey: Uint8Array;
  signTransaction: SignTxFn;
  onStatus?: (stage: string) => void;
}): Promise<SubmittedTxResult<bigint>> {
  const {
    treasuryId,
    ownerAddress,
    ruleId,
    legs,
    active,
    expectedNonce,
    pqSecretKey,
    signTransaction,
    onStatus,
  } = params;

  onStatus?.("Fetching canonical policy payload from contract…");
  const legsScVal = buildSplitLegsScVal(legs);
  const payloadRaw = (await simulateContractRead(
    treasuryId,
    "pq_split_rule_payload",
    [
      xdr.ScVal.scvU32(ruleId),
      legsScVal,
      xdr.ScVal.scvBool(active),
      xdr.ScVal.scvU64(xdr.Uint64.fromString(expectedNonce.toString())),
    ]
  )) as Uint8Array;

  onStatus?.("Signing policy with NIST ML-DSA-65…");
  const sig = signMlDsa65PolicyPayload(new Uint8Array(payloadRaw), pqSecretKey);

  return submitContractCall<bigint>({
    sourceAddress: ownerAddress,
    contractId: treasuryId,
    method: "upsert_split_rule_pq",
    args: [
      xdr.ScVal.scvU32(ruleId),
      legsScVal,
      xdr.ScVal.scvBool(active),
      xdr.ScVal.scvU64(xdr.Uint64.fromString(expectedNonce.toString())),
      xdr.ScVal.scvBytes(sig),
    ],
    signTransaction,
    onStatus,
  });
}

/** Register an on-chain fixed-amount Invoice (`create_invoice_v2`) with optional v2 memo tag. */
export async function txCreateInvoiceV2(params: {
  treasuryId: string;
  ownerAddress: string;
  splitRuleId: number;
  entityId: bigint;
  expectedAssetSacId: string;
  expectedAmountStroops: bigint;
  allowOracleFx: boolean;
  expiresAtSecs: bigint;
  memoTag?: string | null;
  signTransaction: SignTxFn;
  onStatus?: (stage: string) => void;
}): Promise<SubmittedTxResult<bigint>> {
  const {
    treasuryId,
    ownerAddress,
    splitRuleId,
    entityId,
    expectedAssetSacId,
    expectedAmountStroops,
    allowOracleFx,
    expiresAtSecs,
    memoTag,
    signTransaction,
    onStatus,
  } = params;

  return submitContractCall<bigint>({
    sourceAddress: ownerAddress,
    contractId: treasuryId,
    method: "create_invoice_v2",
    args: [
      xdr.ScVal.scvU32(splitRuleId),
      xdr.ScVal.scvU64(xdr.Uint64.fromString(entityId.toString())),
      Address.fromString(expectedAssetSacId).toScVal(),
      nativeToScVal(expectedAmountStroops, { type: "i128" }),
      xdr.ScVal.scvBool(allowOracleFx),
      xdr.ScVal.scvU64(xdr.Uint64.fromString(expiresAtSecs.toString())),
      memoTag?.trim()
        ? xdr.ScVal.scvString(memoTag.trim())
        : xdr.ScVal.scvVoid(),
    ],
    signTransaction,
    onStatus,
  });
}

/** Execute a LIVE Rail-A CAP-84 `settle_muxed` payment + atomic split on Stellar Protocol 30 Testnet! */
export async function txSettleMuxed(params: {
  payerAddress: string;
  wAddress: string;
  payAssetSacId: string;
  maxAmountStroops: bigint;
  signTransaction: SignTxFn;
  onStatus?: (stage: string) => void;
}): Promise<
  SubmittedTxResult<{
    settlement_seq: bigint;
    ledger_sequence: number;
    gross_amount: bigint;
    escrowed_legs: number;
  }>
> {
  const {
    payerAddress,
    wAddress,
    payAssetSacId,
    maxAmountStroops,
    signTransaction,
    onStatus,
  } = params;

  const decoded = inspectVirtualAddress(wAddress.trim());

  return submitContractCall({
    sourceAddress: payerAddress,
    contractId: decoded.contractId,
    method: "settle_muxed",
    args: [
      Address.fromString(payerAddress).toScVal(),
      Address.fromString(decoded.wAddress).toScVal(),
      Address.fromString(payAssetSacId).toScVal(),
      nativeToScVal(maxAmountStroops, { type: "i128" }),
    ],
    signTransaction,
    onStatus,
  });
}

/** Claim escrowed split funds waiting inside `treasuryId` for `recipientAddress`. */
export async function txClaimEscrowedSplit(
  treasuryId: string,
  recipientAddress: string,
  assetSacId: string,
  signTransaction: SignTxFn,
  onStatus?: (stage: string) => void
): Promise<SubmittedTxResult<bigint>> {
  return submitContractCall<bigint>({
    sourceAddress: recipientAddress,
    contractId: treasuryId,
    method: "claim_escrowed_split",
    args: [
      Address.fromString(recipientAddress).toScVal(),
      Address.fromString(assetSacId).toScVal(),
    ],
    signTransaction,
    onStatus,
  });
}

/** Emergency pause / resume incoming settlements on a merchant's own treasury. */
export async function txSetPaused(
  treasuryId: string,
  ownerAddress: string,
  paused: boolean,
  signTransaction: SignTxFn,
  onStatus?: (stage: string) => void
): Promise<SubmittedTxResult<void>> {
  return submitContractCall<void>({
    sourceAddress: ownerAddress,
    contractId: treasuryId,
    method: "set_paused",
    args: [xdr.ScVal.scvBool(paused)],
    signTransaction,
    onStatus,
  });
}
