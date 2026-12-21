"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  MUXPAY_PQ_CONTEXT_STRING,
  generateMlDsa65Keypair,
  signMlDsa65PolicyPayload,
  verifyMlDsa65PolicyPayload,
  type PostQuantumKeypair,
} from "@muxpay/sdk";
import { xdr } from "@stellar/stellar-sdk";
import {
  MUXPAY_CONFIG,
  VERIFIED_TESTNET_TXS,
  simulateContractRead,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/contracts";
import { txEnablePqGuard, txSetPaused, txUpsertSplitRulePq } from "@/lib/tx";
import { translateError } from "@/lib/errors";
import { useToast } from "@/components/ToastContext";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";

export default function SecurityUpgradesPage() {
  const { notify } = useToast();
  const { address, signTransaction } = useWallet();
  const { activeTreasuryId, isOwner, config, refreshTreasury } = useTreasury();

  const [fleetVersion, setFleetVersion] = useState<number | null>(null);
  const [fleetCount, setFleetCount] = useState<number | null>(null);
  const [demoImplVer, setDemoImplVer] = useState<number | null>(null);
  const [legacyInvoice, setLegacyInvoice] = useState<{
    expected_amount: string;
    paid_amount: string;
    status: number;
    memo_tag: string | null;
  } | null>(null);

  const [kp, setKp] = useState<PostQuantumKeypair | null>(null);
  const [payloadText, setPayloadText] = useState(
    "Update Split Rule #1: Merchant 80% / Tax 15% / Platform 5%"
  );
  const [sigHex, setSigHex] = useState<string | null>(null);
  const [signMs, setSignMs] = useState<number | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [pqSubmitting, setPqSubmitting] = useState(false);
  const [pqTxHash, setPqTxHash] = useState<string | null>(null);
  const [pausing, setPausing] = useState(false);

  const handleTogglePause = async () => {
    if (!address || !isOwner || !config) return;
    setPausing(true);
    try {
      const nextPaused = !config.paused;
      const res = await txSetPaused(
        activeTreasuryId,
        address,
        nextPaused,
        signTransaction
      );
      await refreshTreasury();
      notify({
        kind: "success",
        title: nextPaused
          ? "Treasury incoming payments paused"
          : "Treasury resumed & accepting payments",
        message: `Confirmed on Stellar Testnet ledger #${res.ledger}.`,
      });
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setPausing(false);
    }
  };

  useEffect(() => {
    const load = async () => {
      try {
        const [fCfg, implVer, inv] = await Promise.all([
          simulateContractRead(MUXPAY_CONFIG.factoryId, "config") as Promise<{
            current_version: number;
            deployed_count: bigint;
          }>,
          simulateContractRead(activeTreasuryId, "impl_version") as Promise<number>,
          simulateContractRead(MUXPAY_CONFIG.demoTreasuryId, "get_invoice", [
            xdr.ScVal.scvU64(xdr.Uint64.fromString("281474976711698")),
          ]) as Promise<{
            expected_amount: bigint;
            paid_amount: bigint;
            status: number;
            memo_tag?: string | null;
          }>,
        ]);
        setFleetVersion(Number(fCfg.current_version));
        setFleetCount(Number(fCfg.deployed_count));
        setDemoImplVer(Number(implVer));
        setLegacyInvoice({
          expected_amount: inv.expected_amount.toString(),
          paid_amount: inv.paid_amount.toString(),
          status: Number(inv.status),
          memo_tag: inv.memo_tag ?? null,
        });
      } catch {
        // Silent fallback on RPC lag
      }
    };
    void load();
  }, [activeTreasuryId]);

  const handleGenerateKeypair = () => {
    const generated = generateMlDsa65Keypair();
    setKp(generated);
    setSigHex(null);
    setVerified(null);
    setSignMs(null);
    notify({
      kind: "success",
      title: "Quantum-safe key created",
      message: `Generated a NIST-standard ${ML_DSA_65_PUBLIC_KEY_BYTES.toLocaleString()}-byte public key locally in your browser.`,
    });
  };

  const handleSignLocal = () => {
    if (!kp) {
      notify({
        kind: "error",
        title: "Create a key first",
        message: "Click Step 1 to generate a Quantum-Safe keypair before signing.",
      });
      return;
    }
    if (!payloadText.trim()) {
      notify({
        kind: "error",
        title: "Approval message required",
        message: "Enter a policy change summary to sign.",
      });
      return;
    }
    const t0 = performance.now();
    const bytes = new TextEncoder().encode(payloadText);
    const sig = signMlDsa65PolicyPayload(bytes, kp.secretKey);
    const elapsed = performance.now() - t0;
    const ok = verifyMlDsa65PolicyPayload(bytes, sig, kp.publicKey);
    const hex = Array.from(sig)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    setSigHex(hex);
    setSignMs(elapsed);
    setVerified(ok);

    notify({
      kind: ok ? "success" : "error",
      title: ok ? "Quantum-safe signature verified" : "Verification failed",
      message: ok
        ? `Signed and verified in ${elapsed.toFixed(1)} ms using NIST ML-DSA-65.`
        : "Signature did not verify against the public key.",
    });
  };

  const handleEnablePqOnChain = async () => {
    if (!kp || !address || !isOwner) return;
    setPqSubmitting(true);
    try {
      const res = await txEnablePqGuard(
        activeTreasuryId,
        address,
        kp.publicKey,
        1_000_000_000n,
        signTransaction
      );
      setPqTxHash(res.hash);
      await refreshTreasury();
      notify({
        kind: "success",
        title: "Quantum-Safe Guard locked on-chain!",
        message: `Confirmed in ledger #${res.ledger}. Split changes now require NIST ML-DSA-65 signatures.`,
      });
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setPqSubmitting(false);
    }
  };

  const handleSubmitPqSplitOnChain = async () => {
    if (!kp || !address || !isOwner || !config) return;
    setPqSubmitting(true);
    try {
      const res = await txUpsertSplitRulePq({
        treasuryId: activeTreasuryId,
        ownerAddress: address,
        ruleId: 1,
        legs: [
          { recipient: address, bps: 8000 },
          {
            recipient:
              "GANAG5NLBLKH4RPI5AUZC4S7MBCB6WU5UZODVXCIX7ZCXUER5C2DH355",
            bps: 1500,
          },
          {
            recipient:
              "GAAHKXGCT3SCOVIHXUTBEYCR2HYE3YSHDSUCLVGVDFQIICYWLDVGIS4C",
            bps: 500,
          },
        ],
        active: true,
        expectedNonce: config.pqNonce,
        pqSecretKey: kp.secretKey,
        signTransaction,
      });
      setPqTxHash(res.hash);
      await refreshTreasury();
      notify({
        kind: "success",
        title: "Stellar Core verified your ML-DSA-65 signature!",
        message: `Split Rule #1 updated to 80% / 15% / 5% in ledger #${res.ledger}.`,
      });
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setPqSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Emergency Pause Control (for Treasury Owners) */}
      {isOwner && config && (
        <div className="flex flex-col justify-between gap-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:flex-row sm:items-center">
          <div>
            <div className="text-[15px] font-semibold text-[var(--text-primary)]">
              Emergency Settlement Switch —{" "}
              <span className="text-[var(--accent)]">
                {config.paused ? "Paused" : "Active"}
              </span>
            </div>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              {config.paused
                ? "Incoming payments are temporarily blocked on your treasury. Resume when ready."
                : "Your treasury is live and accepting incoming payments. Pause instantly if you spot suspicious activity."}
            </p>
          </div>
          <button
            type="button"
            disabled={pausing}
            onClick={() => void handleTogglePause()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-[13px] font-medium hover:border-[var(--accent)] disabled:opacity-50"
          >
            {pausing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {pausing
                ? "Updating…"
                : config.paused
                  ? "Resume Payments"
                  : "Pause Incoming Payments"}
            </span>
          </button>
        </div>
      )}

      {/* Zero-Downtime Upgrades */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[17px] font-semibold">
              <Cpu className="h-4 w-4 text-[var(--accent)]" />
              <span>Zero-Downtime Fleet Upgrades</span>
            </h2>
            <span className="font-num rounded-[6px] border border-[var(--border-hairline)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--accent)]">
              Version v{fleetVersion ?? "2"}
            </span>
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Every merchant treasury shares one upgradeable engine. When new
            features or security patches ship, the entire fleet upgrades in a
            single transaction without breaking existing payment links.
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2.5 text-center sm:text-left">
            <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Fleet Engine
              </div>
              <div className="font-num mt-1 text-[22px] font-semibold text-[var(--accent)]">
                v{fleetVersion ?? "—"}
              </div>
            </div>
            <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Active Treasury
              </div>
              <div className="font-num mt-1 text-[22px] font-semibold">
                v{demoImplVer ?? "—"}
              </div>
            </div>
            <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Treasuries
              </div>
              <div className="font-num mt-1 text-[22px] font-semibold">
                {fleetCount ?? "—"}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-[17px] font-semibold">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
            <span>Backward-Compatible Records</span>
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Invoice #1042 was created on version 1 before memo notes existed.
            Reading it live on version 2 works seamlessly with zero data
            migration:
          </p>

          <div className="mt-4 rounded-[10px] border border-[#2b2822] bg-[#171612] p-4 font-mono-code text-[12px] text-[#f4f0e6]">
            {legacyInvoice ? (
              <div className="space-y-1">
                <div>
                  <span className="text-[#9e978b]">invoice_id:</span> #1042
                </div>
                <div>
                  <span className="text-[#9e978b]">amount_paid:</span>{" "}
                  {(Number(legacyInvoice.paid_amount) / 1e7).toFixed(2)} XLM
                </div>
                <div>
                  <span className="text-[#9e978b]">status:</span>{" "}
                  <span className="text-[#f2bc85]">
                    {legacyInvoice.status === 2 ? "Paid" : "Open"}
                  </span>
                </div>
                <div>
                  <span className="text-[#9e978b]">v2_memo_note:</span>{" "}
                  {legacyInvoice.memo_tag ?? "null (cleanly defaulted)"}
                </div>
              </div>
            ) : (
              <div className="text-[#9e978b]">Reading live Testnet record…</div>
            )}
          </div>
        </div>
      </div>

      {/* Quantum-Safe Policy Signer */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="max-w-2xl">
            <h2 className="flex items-center gap-2 text-[18px] font-semibold">
              <KeyRound className="h-4 w-4 text-[var(--accent)]" />
              <span>Quantum-Safe Policy Protection</span>
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              Lock sensitive treasury actions — like changing split rules —
              behind next-generation post-quantum signatures verified directly
              by Stellar.
            </p>
          </div>
          <a
            href={stellarExpertTxUrl(
              pqTxHash ||
                "ce0ee0274d5993ce9a58ab2068c8e20b8308968dd712300ddb318ec6c8fd484c"
            )}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[var(--border-hairline)] px-4 py-2 text-[12px] font-medium text-[var(--accent)] hover:border-[var(--border-strong)]"
          >
            <span>{pqTxHash ? "Your Live PQ Proof" : "Live On-Chain Proof"}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <button
              type="button"
              onClick={handleGenerateKeypair}
              className="w-full rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 sm:w-auto"
            >
              1. Create Quantum-Safe Key
            </button>

            {kp && (
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  Active Public Key ({kp.publicKey.length.toLocaleString()}{" "}
                  bytes)
                </div>
                <div className="mt-1 break-all font-mono-code text-[11px] text-[var(--text-primary)]">
                  {kp.publicKeyHex.slice(0, 96)}…
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Policy Change to Authorize
              </label>
              <input
                type="text"
                value={payloadText}
                onChange={(e) => setPayloadText(e.target.value)}
                className="w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px]"
              />
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={handleSignLocal}
                disabled={!kp}
                className="w-full rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-5 py-2.5 text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40 sm:w-auto"
              >
                2. Test Signature Locally
              </button>

              {isOwner && kp && !config?.pqEnabled && (
                <button
                  type="button"
                  disabled={pqSubmitting}
                  onClick={() => void handleEnablePqOnChain()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50 sm:w-auto"
                >
                  {pqSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>Lock My Treasury On-Chain</span>
                </button>
              )}

              {isOwner && kp && config?.pqEnabled && (
                <button
                  type="button"
                  disabled={pqSubmitting}
                  onClick={() => void handleSubmitPqSplitOnChain()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50 sm:w-auto"
                >
                  {pqSubmitting && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Submit Quantum-Safe Split On-Chain</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-[12px] border border-[#2b2822] bg-[#171612] p-5 font-mono-code text-[12px] text-[#f4f0e6]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[#9e978b]">
              <span>Verification Output</span>
              {verified && (
                <span className="inline-flex items-center gap-1 text-[#f2bc85]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>VERIFIED ({signMs?.toFixed(1)} ms)</span>
                </span>
              )}
            </div>
            <div className="mt-4 space-y-2 text-[11.5px] leading-relaxed text-[#d5cdbe]">
              <div>
                Algorithm: <span className="text-[#f2bc85]">NIST ML-DSA-65</span>
              </div>
              <div>
                Treasury PQ Status:{" "}
                <span className="text-[#f2bc85]">
                  {config?.pqEnabled
                    ? `Enabled (nonce ${config.pqNonce.toString()})`
                    : "Not locked yet"}
                </span>
              </div>
              <div>Domain context: &quot;{MUXPAY_PQ_CONTEXT_STRING}&quot;</div>
              <div>
                Signature size:{" "}
                {sigHex
                  ? `${(sigHex.length / 2).toLocaleString()} bytes`
                  : `${ML_DSA_65_SIGNATURE_BYTES.toLocaleString()} bytes (waiting…)`}
              </div>
              {sigHex && (
                <div className="mt-2 break-all rounded-[8px] border border-[#2b2822] bg-[#11100d] p-3 text-[10px] text-[#f2bc85]">
                  {sigHex.slice(0, 220)}…
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Expandable On-Chain Verification Registry for Judges & Developers */}
        <details className="group mt-6 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[12px] font-medium text-[var(--text-secondary)]">
            <span>
              Under the hood (Verified Stellar Protocol 28 &amp; 30 Testnet proofs)
            </span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
            {VERIFIED_TESTNET_TXS.map((tx) => (
              <a
                key={tx.id}
                href={stellarExpertTxUrl(tx.hash)}
                target="_blank"
                rel="noreferrer"
                className="flex flex-col justify-between gap-1 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[12px] hover:border-[var(--border-strong)] sm:flex-row sm:items-center"
              >
                <div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {tx.label}
                  </div>
                  <div className="font-mono-code text-[11px] text-[var(--text-muted)]">
                    {tx.protocol}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 font-mono-code text-[11px] text-[var(--accent)]">
                  <span>{tx.hash.slice(0, 10)}…</span>
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </a>
            ))}
            <div className="pt-1 font-mono-code text-[11px] text-[var(--text-muted)]">
              Factory:{" "}
              <a
                href={stellarExpertContractUrl(MUXPAY_CONFIG.factoryId)}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--accent)] hover:underline"
              >
                {MUXPAY_CONFIG.factoryId}
              </a>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
