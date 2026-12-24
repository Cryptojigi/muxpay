"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  TRELLIS_CONFIG,
  fetchHorizonAssetFlags,
  shortAddr,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  type AssetFlagsResult,
} from "@/lib/contracts";
import { txSetAllowedAsset } from "@/lib/tx";
import { translateError } from "@/lib/errors";
import { useToast } from "@/components/ToastContext";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";

interface AssetPreset {
  label: string;
  subtitle: string;
  code: string;
  issuer: string | null;
  sacId: string;
  oraclePairId: string;
}

const PRESETS: AssetPreset[] = [
  {
    label: "XLM (Native)",
    subtitle: "Native Stellar Lumens · Free on Testnet",
    code: "XLM",
    issuer: null,
    sacId: TRELLIS_CONFIG.xlmSacId,
    oraclePairId: "XLM_USD",
  },
  {
    label: "USDC (Testnet)",
    subtitle: "Circle US Dollar stablecoin",
    code: "USDC",
    issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    sacId: TRELLIS_CONFIG.usdcSacId,
    oraclePairId: "USDC_USD",
  },
];

export default function AcceptedAssetsPage() {
  const { notify } = useToast();
  const { address, signTransaction } = useWallet();
  const { activeTreasuryId, isOwner } = useTreasury();

  const [code, setCode] = useState("USDC");
  const [issuer, setIssuer] = useState(
    "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
  );
  const [checking, setChecking] = useState(false);
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [result, setResult] = useState<AssetFlagsResult | null>(null);

  const runCheck = async (targetCode: string, targetIssuer: string | null) => {
    const cleanCode = targetCode.trim().toUpperCase();
    const cleanIssuer = targetIssuer?.trim() || null;

    if (!cleanCode) {
      notify({
        kind: "error",
        title: "Asset code required",
        message: "Enter a currency code such as USDC or XLM.",
      });
      return;
    }
    if (cleanCode !== "XLM" && (!cleanIssuer || !cleanIssuer.startsWith("G"))) {
      notify({
        kind: "error",
        title: "Issuer address required",
        message:
          "Non-XLM currencies need a valid Stellar issuer account starting with G.",
      });
      return;
    }

    setChecking(true);
    try {
      const data = await fetchHorizonAssetFlags(cleanCode, cleanIssuer);
      setResult(data);
      notify({
        kind: data.risk === "HIGH" ? "info" : "success",
        title: `${data.code} safety check complete`,
        message:
          data.risk === "LOW"
            ? "No issuer freeze, allowlist, or clawback restrictions detected."
            : data.risk === "CAUTION"
              ? "Issuer has freeze or allowlist controls. Trellis escrow protection is active."
              : "Issuer can claw back funds. Review issuer policies carefully before enabling.",
      });
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void fetchHorizonAssetFlags(
      "USDC",
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
    )
      .then(setResult)
      .catch(() => {});
  }, []);

  const handleEnableOnChain = async (preset: AssetPreset, enabled: boolean) => {
    if (!address) {
      notify({
        kind: "info",
        title: "Connect your wallet first",
        message: "Connect your Stellar wallet in the top right to modify accepted assets.",
      });
      return;
    }
    if (!isOwner) {
      notify({
        kind: "info",
        title: "Demo Treasury already has XLM & USDC enabled",
        message:
          "Deploy your own personal treasury from the left sidebar to enable or pause currencies on-chain.",
      });
      return;
    }

    setSavingCode(preset.code);
    try {
      const res = await txSetAllowedAsset(
        activeTreasuryId,
        address,
        {
          assetSacId: preset.sacId,
          code: preset.code,
          issuer: preset.issuer,
          decimals: 7,
          oraclePairId: preset.oraclePairId,
          allowClawback: false,
          enabled,
        },
        signTransaction
      );
      setLastTxHash(res.hash);
      notify({
        kind: "success",
        title: enabled
          ? `${preset.code} enabled on-chain!`
          : `${preset.code} paused on-chain`,
        message: `Confirmed on Stellar Testnet ledger #${res.ledger}.`,
      });
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.hint
          ? `${friendly.message} ${friendly.hint}`
          : friendly.message,
      });
    } finally {
      setSavingCode(null);
    }
  };

  return (
    <div className="space-y-6">
      {lastTxHash && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--accent)] bg-[var(--bg-surface)] px-4 py-3 text-[13px]">
          <span className="font-medium text-[var(--text-primary)]">
            Asset allowlist updated live on Stellar Testnet.
          </span>
          <a
            href={stellarExpertTxUrl(lastTxHash)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-mono-code text-[12px] text-[var(--accent)] hover:underline"
          >
            <span>Inspect tx {lastTxHash.slice(0, 10)}…</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* Enabled Currencies */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
          Currencies Accepted by{" "}
          {isOwner ? "Your Treasury" : "Demo Treasury"}
        </h2>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          Before enabling a token, Trellis checks its live Stellar issuer
          settings so you know whether the issuer can freeze accounts, require
          allowlisting, or claw back balances.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {PRESETS.map((preset) => {
            const busy = savingCode === preset.code;
            return (
              <div
                key={preset.code}
                className="flex flex-col justify-between gap-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4"
              >
                <div>
                  <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {preset.label}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    {preset.subtitle}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCode(preset.code);
                      setIssuer(preset.issuer ?? "");
                      void runCheck(preset.code, preset.issuer);
                    }}
                    className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    Inspect Live Rules
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnableOnChain(preset, true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50"
                  >
                    {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                    <span>Enable On-Chain</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Issuer Safety Inspector */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">
          Check Any Stellar Token Before Accepting It
        </h3>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          Queries Stellar Horizon live to verify issuer controls and compute the
          matching smart-contract token address.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Currency Code
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="USDC"
              className="w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-[13px]"
            />
          </div>
          <div className="sm:col-span-6">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Issuer Address (leave blank for XLM)
            </label>
            <input
              type="text"
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              placeholder="G..."
              className="w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-[12px]"
            />
          </div>
          <div className="flex items-end sm:col-span-3">
            <button
              type="button"
              disabled={checking}
              onClick={() => void runCheck(code, issuer || null)}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-4 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{checking ? "Checking…" : "Run Check"}</span>
            </button>
          </div>
        </div>

        {result && (
          <div className="mt-6 space-y-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {result.risk === "LOW" ? (
                  <ShieldCheck className="h-5 w-5 text-[var(--accent)]" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-[var(--accent)]" />
                )}
                <div>
                  <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {result.code} —{" "}
                    {result.risk === "LOW"
                      ? "Standard Open Asset"
                      : result.risk === "CAUTION"
                        ? "Regulated Asset (Escrow Recommended)"
                        : "High-Control Asset (Clawback Enabled)"}
                  </div>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    Verified live from Stellar Testnet Horizon
                  </div>
                </div>
              </div>
              <span className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono-code text-[11px] font-semibold">
                Risk: {result.risk}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                <div className="text-[12px] font-medium text-[var(--text-primary)]">
                  Approval Allowlist
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
                  {result.authRequired ? (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Required by issuer</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                      <span>Open to everyone</span>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                <div className="text-[12px] font-medium text-[var(--text-primary)]">
                  Freeze Protection
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
                  {result.authRevocable ? (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Issuer can freeze (escrow active)</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                      <span>Cannot be frozen</span>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                <div className="text-[12px] font-medium text-[var(--text-primary)]">
                  Issuer Clawback
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
                  {result.authClawbackEnabled ? (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5 text-[#c93b2b]" />
                      <span>Enabled by issuer</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                      <span>Disabled</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {result.authRevocable && (
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--accent-bg)] px-4 py-3 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                <strong>Why Trellis handles this safely:</strong> Because{" "}
                {result.code} has issuer freeze enabled, a single frozen payout
                recipient could normally block an entire customer payment.
                Trellis automatically parks that recipient&apos;s slice in safe
                escrow so your checkout never fails.
              </div>
            )}

            <details className="group rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[12px] font-medium text-[var(--text-secondary)]">
                <span>Under the hood (Token contract &amp; issuer ID)</span>
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-3 font-mono-code text-[11px] text-[var(--text-secondary)]">
                <div className="break-all">
                  <span className="text-[var(--text-muted)]">SAC Contract: </span>
                  <a
                    href={stellarExpertContractUrl(result.sacContractId)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                  >
                    <span>{shortAddr(result.sacContractId, 10, 8)}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>
                {result.issuer && (
                  <div className="break-all">
                    <span className="text-[var(--text-muted)]">Issuer: </span>
                    {result.issuer}
                  </div>
                )}
                <div className="break-all">
                  <span className="text-[var(--text-muted)]">Active Treasury: </span>
                  {activeTreasuryId}
                </div>
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
