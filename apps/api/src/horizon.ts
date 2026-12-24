import { Asset, StrKey } from "@stellar/stellar-sdk";

export interface AssetSafetyReport {
  assetCode: string;
  issuer: string | null;
  isNative: boolean;
  sacContractId: string;
  flags: {
    authRequired: boolean;
    authRevocable: boolean;
    authImmutable: boolean;
    authClawbackEnabled: boolean;
  };
  riskLevel: "LOW" | "CAUTION" | "HIGH";
  warnings: string[];
  verifiedAt: string;
}

interface HorizonAccountResponse {
  flags?: {
    auth_required?: boolean;
    auth_revocable?: boolean;
    auth_immutable?: boolean;
    auth_clawback_enabled?: boolean;
  };
}

/**
 * Queries Stellar Horizon for issuer flags (`auth_required`, `auth_revocable`, `auth_clawback_enabled`)
 * so merchants strictly verify asset flags + issuer identity before allowlisting a payment asset.
 */
export async function inspectAssetSafety(
  horizonUrl: string,
  networkPassphrase: string,
  assetCode: string,
  issuer: string | null
): Promise<AssetSafetyReport> {
  const isNative = assetCode.toUpperCase() === "XLM" && !issuer;
  if (isNative) {
    const sacContractId = Asset.native().contractId(networkPassphrase);
    return {
      assetCode: "XLM",
      issuer: null,
      isNative: true,
      sacContractId,
      flags: {
        authRequired: false,
        authRevocable: false,
        authImmutable: true,
        authClawbackEnabled: false,
      },
      riskLevel: "LOW",
      warnings: [],
      verifiedAt: new Date().toISOString(),
    };
  }

  if (!issuer || !StrKey.isValidEd25519PublicKey(issuer)) {
    throw new Error(`Invalid Stellar G... issuer address for ${assetCode}`);
  }

  const asset = new Asset(assetCode, issuer);
  const sacContractId = asset.contractId(networkPassphrase);

  const res = await fetch(`${horizonUrl.replace(/\/$/, "")}/accounts/${issuer}`);
  if (!res.ok) {
    throw new Error(`Horizon issuer lookup failed (${res.status}) for ${issuer}`);
  }
  const data = (await res.json()) as HorizonAccountResponse;
  const f = data.flags ?? {};

  const flags = {
    authRequired: Boolean(f.auth_required),
    authRevocable: Boolean(f.auth_revocable),
    authImmutable: Boolean(f.auth_immutable),
    authClawbackEnabled: Boolean(f.auth_clawback_enabled),
  };

  const warnings: string[] = [];
  if (flags.authClawbackEnabled) {
    warnings.push("Issuer has AUTH_CLAWBACK_ENABLED — issuer can claw back settled balances.");
  }
  if (flags.authRequired) {
    warnings.push("Issuer has AUTH_REQUIRED — split recipients must be allowlisted by issuer.");
  }
  if (flags.authRevocable) {
    warnings.push("Issuer has AUTH_REVOCABLE — issuer may freeze trustlines (Trellis Pull-Escrow mitigates split DoS).");
  }

  const riskLevel = flags.authClawbackEnabled
    ? "HIGH"
    : flags.authRequired || flags.authRevocable
      ? "CAUTION"
      : "LOW";

  return {
    assetCode,
    issuer,
    isNative: false,
    sacContractId,
    flags,
    riskLevel,
    warnings,
    verifiedAt: new Date().toISOString(),
  };
}
