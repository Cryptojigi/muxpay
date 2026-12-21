"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/ToastContext";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";
import { shortAddr, stellarExpertTxUrl } from "@/lib/contracts";
import { txCreateTreasury, txUpsertSplitRule } from "@/lib/tx";
import { translateError } from "@/lib/errors";

interface SplitLeg {
  name: string;
  recipient: string;
  percent: number;
}

const DEFAULT_LEGS: SplitLeg[] = [
  {
    name: "Merchant Operating",
    recipient: "GCNVTJKMJHX5AKLK7H4YLL6JTHJTCAKV6TJPGEW534VRUNSVQNQND26M",
    percent: 85,
  },
  {
    name: "Tax Reserve",
    recipient: "GANAG5NLBLKH4RPI5AUZC4S7MBCB6WU5UZODVXCIX7ZCXUER5C2DH355",
    percent: 10,
  },
  {
    name: "Platform Fee",
    recipient: "GAAHKXGCT3SCOVIHXUTBEYCR2HYE3YSHDSUCLVGVDFQIICYWLDVGIS4C",
    percent: 5,
  },
];

type PresetKey = "marketplace" | "neobank" | "agency";

function buildPresetLegs(preset: PresetKey, primaryAddr: string): SplitLeg[] {
  const op = primaryAddr || DEFAULT_LEGS[0]!.recipient;
  const second = "GANAG5NLBLKH4RPI5AUZC4S7MBCB6WU5UZODVXCIX7ZCXUER5C2DH355";
  const third = "GAAHKXGCT3SCOVIHXUTBEYCR2HYE3YSHDSUCLVGVDFQIICYWLDVGIS4C";
  if (preset === "neobank") {
    return [
      { name: "Customer Custody Pool", recipient: op, percent: 99 },
      { name: "Platform Ramp Fee", recipient: second, percent: 1 },
    ];
  }
  if (preset === "agency") {
    return [
      { name: "Agency Operating", recipient: op, percent: 70 },
      { name: "Lead Contractor", recipient: second, percent: 20 },
      { name: "Tax Reserve", recipient: third, percent: 10 },
    ];
  }
  return [
    { name: "Seller Payout", recipient: op, percent: 85 },
    { name: "Tax Reserve", recipient: second, percent: 10 },
    { name: "Marketplace Fee", recipient: third, percent: 5 },
  ];
}

export default function SplitRulesPage() {
  const { notify } = useToast();
  const { address, signTransaction } = useWallet();
  const {
    activeTreasuryId,
    isOwner,
    config,
    rule1Legs,
    refreshTreasury,
    registerDeployedTreasury,
  } = useTreasury();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [txStage, setTxStage] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [legs, setLegs] = useState<SplitLeg[]>(DEFAULT_LEGS);
  const [activePreset, setActivePreset] = useState<PresetKey | null>(null);

  const applyPreset = (preset: PresetKey, silent = false) => {
    setActivePreset(preset);
    setLegs(buildPresetLegs(preset, address || DEFAULT_LEGS[0]!.recipient));
    if (!silent) {
      const labels: Record<PresetKey, string> = {
        marketplace: "Marketplace (85% / 10% / 5%)",
        neobank: "Exchange / Ramp (99% / 1%)",
        agency: "Agency / Team (70% / 20% / 10%)",
      };
      notify({
        kind: "info",
        title: `Loaded ${labels[preset]}`,
        message: "Review the addresses below and click Review & Save On-Chain when ready.",
      });
    }
  };

  // Apply ?preset= query parameter if user clicked a use-case template from the Landing Page
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get("preset");
    if (p === "marketplace" || p === "neobank" || p === "agency") {
      setActivePreset(p);
      setLegs(buildPresetLegs(p, address || DEFAULT_LEGS[0]!.recipient));
    }
  }, [address]);

  // Sync live on-chain Rule #1 whenever active treasury changes (unless user picked a preset)
  useEffect(() => {
    if (activePreset) return;
    if (rule1Legs && rule1Legs.length > 0) {
      setLegs(
        rule1Legs.map((l, idx) => ({
          name:
            idx === 0
              ? "Primary Operating"
              : idx === 1
                ? "Reserve / Tax"
                : `Recipient #${idx + 1}`,
          recipient: l.recipient,
          percent: Number((l.bps / 100).toFixed(2)),
        }))
      );
    } else if (isOwner && address) {
      setLegs([
        { name: "My Operating Wallet", recipient: address, percent: 85 },
        {
          name: "Tax Reserve",
          recipient: "GANAG5NLBLKH4RPI5AUZC4S7MBCB6WU5UZODVXCIX7ZCXUER5C2DH355",
          percent: 10,
        },
        {
          name: "Partner / Fee",
          recipient: "GAAHKXGCT3SCOVIHXUTBEYCR2HYE3YSHDSUCLVGVDFQIICYWLDVGIS4C",
          percent: 5,
        },
      ]);
    }
  }, [rule1Legs, isOwner, address, activePreset]);

  const totalPct =
    Math.round(legs.reduce((sum, l) => sum + (Number(l.percent) || 0), 0) * 100) /
    100;

  const handleDeployOwnTreasury = async () => {
    if (!address) {
      notify({
        kind: "info",
        title: "Connect your wallet first",
        message: "Use the Connect Wallet button in the top right to deploy your own treasury.",
      });
      return;
    }
    setDeploying(true);
    try {
      const res = await txCreateTreasury(address, signTransaction);
      if (res.returnValue && typeof res.returnValue === "string") {
        registerDeployedTreasury(res.returnValue);
      }
      setLastTxHash(res.hash);
      notify({
        kind: "success",
        title: "Personal treasury deployed!",
        message: "You now own this treasury and can save custom split rules on-chain.",
      });
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setDeploying(false);
    }
  };

  const handleValidateAndOpen = () => {
    if (totalPct !== 100) {
      notify({
        kind: "error",
        title: "Percentages must add up to 100%",
        message: `Your split currently totals ${totalPct}%. Adjust one or more shares before saving.`,
      });
      return;
    }
    const invalidRecipient = legs.find(
      (l) => !l.recipient.trim() || l.percent <= 0
    );
    if (invalidRecipient) {
      notify({
        kind: "error",
        title: "Incomplete split recipient",
        message:
          "Every recipient needs a valid Stellar address and a share above 0%.",
      });
      return;
    }
    if (!address) {
      notify({
        kind: "info",
        title: "Connect your Stellar wallet",
        message: "Connect your wallet in the top right to publish split rules on-chain.",
      });
      return;
    }
    if (!isOwner) {
      notify({
        kind: "info",
        title: "Demo Treasury is read-only",
        message:
          "Click 'Deploy My Own Treasury' above to own your own contract and publish custom split rules on-chain.",
      });
      return;
    }
    if (config?.pqEnabled) {
      notify({
        kind: "info",
        title: "Quantum-Safe Guard is active",
        message:
          "Standard wallet saves are locked. Submit a Quantum-Safe signed split update in Security & Upgrades.",
      });
      return;
    }
    setConfirmOpen(true);
  };

  const handleSaveRuleOnChain = async () => {
    if (!address) return;
    setSubmitting(true);
    setTxStage("Preparing transaction…");
    try {
      const scLegs = legs.map((l) => ({
        recipient: l.recipient.trim(),
        bps: Math.round(l.percent * 100),
      }));
      const res = await txUpsertSplitRule(
        activeTreasuryId,
        address,
        1,
        scLegs,
        true,
        signTransaction,
        setTxStage
      );
      setLastTxHash(res.hash);
      setConfirmOpen(false);
      await refreshTreasury();
      notify({
        kind: "success",
        title: "Split Rule #1 saved on Stellar!",
        message: `Confirmed in ledger #${res.ledger} (${legs.length} recipients, 100.00%).`,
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
      setSubmitting(false);
      setTxStage(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Owner Helper Banner when viewing shared Demo Treasury */}
      {!isOwner && (
        <div className="flex flex-col justify-between gap-3 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--accent-bg)] p-4 sm:flex-row sm:items-center sm:p-5">
          <div>
            <div className="text-[14px] font-semibold text-[var(--text-primary)]">
              Viewing Shared Demo Treasury ({shortAddr(activeTreasuryId, 6, 5)})
            </div>
            <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
              Deploy your own personal treasury in 1 click to save custom split
              rules live on Stellar Testnet.
            </p>
          </div>
          <button
            type="button"
            disabled={deploying}
            onClick={() => void handleDeployOwnTreasury()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[12.5px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50"
          >
            {deploying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{deploying ? "Deploying…" : "Deploy My Own Treasury"}</span>
          </button>
        </div>
      )}

      {lastTxHash && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--accent)] bg-[var(--bg-surface)] px-4 py-3 text-[13px]">
          <span className="font-medium text-[var(--text-primary)]">
            Latest on-chain update confirmed on Stellar Testnet.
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

      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
              Automatic Revenue Splits (Rule #1)
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Every payment sent to an account under Rule #1 is divided
              automatically. If a recipient wallet isn&apos;t ready yet, their
              share is safely held in escrow until they claim it.
            </p>
          </div>
          <span
            className={`font-num inline-flex shrink-0 self-start rounded-[8px] border px-3 py-1.5 text-[12.5px] font-semibold ${
              totalPct === 100
                ? "border-[var(--border-strong)] text-[var(--text-primary)]"
                : "border-[#c93b2b] text-[#c93b2b]"
            }`}
          >
            Total: {totalPct.toFixed(2)}% / 100%
          </span>
        </div>

        {/* Quick Split Templates */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-medium text-[var(--text-muted)]">
            Templates:
          </span>
          {(
            [
              { id: "marketplace", label: "Marketplace · 85 / 10 / 5" },
              { id: "neobank", label: "Ramp / Exchange · 99 / 1" },
              { id: "agency", label: "Agency · 70 / 20 / 10" },
            ] as const
          ).map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => applyPreset(tpl.id)}
              className={`font-num rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                activePreset === tpl.id
                  ? "border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tpl.label}
            </button>
          ))}
        </div>

        {/* Visual Split Allocation Bar */}
        <div className="mt-5 flex h-3 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          {legs.map((leg, i) => (
            <div
              key={i}
              style={{
                width: `${Math.max(0, Math.min(100, leg.percent))}%`,
                opacity: Math.max(0.25, 1 - i * 0.22),
              }}
              className="h-full bg-[var(--accent)] transition-all"
            />
          ))}
        </div>

        {/* Mobile-Friendly Recipient Cards */}
        <div className="mt-6 space-y-3">
          {legs.map((leg, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={leg.name}
                  onChange={(e) => {
                    const next = [...legs];
                    next[idx] = { ...leg, name: e.target.value };
                    setLegs(next);
                  }}
                  placeholder="Recipient name (e.g. Tax Reserve)"
                  className="flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[13px]"
                />
                <div className="flex items-center gap-2">
                  <div className="relative w-28">
                    <input
                      type="number"
                      min={0.01}
                      max={100}
                      step={0.5}
                      value={leg.percent}
                      onChange={(e) => {
                        const next = [...legs];
                        next[idx] = { ...leg, percent: Number(e.target.value) };
                        setLegs(next);
                      }}
                      className="font-num w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-2 pr-7 pl-3 text-[13.5px] font-medium"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-[var(--text-muted)]">
                      %
                    </span>
                  </div>
                  {legs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLegs(legs.filter((_, i) => i !== idx))}
                      aria-label="Remove recipient"
                      className="rounded-[10px] border border-[var(--border-hairline)] p-2 text-[var(--text-muted)] hover:text-[#c93b2b]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={leg.recipient}
                onChange={(e) => {
                  const next = [...legs];
                  next[idx] = { ...leg, recipient: e.target.value };
                  setLegs(next);
                }}
                placeholder="Stellar payout address (G... or C...)"
                className="w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono-code text-[12px]"
              />
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          {legs.length < 8 ? (
            <button
              type="button"
              onClick={() =>
                setLegs([...legs, { name: "New Partner", recipient: "", percent: 0 }])
              }
              className="flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-4 py-2 text-[13px] font-medium hover:border-[var(--border-strong)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Recipient</span>
            </button>
          ) : (
            <span className="text-[12px] text-[var(--text-muted)]">
              Maximum 8 recipients per split rule
            </span>
          )}

          <button
            type="button"
            onClick={handleValidateAndOpen}
            className="rounded-full bg-[var(--cta-bg)] px-6 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
          >
            Review &amp; Save On-Chain
          </button>
        </div>
      </div>

      {/* Confirmation Pop-Up Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        title="Publish Split Rule On-Chain"
        description="Your Stellar wallet will prompt you to approve saving these exact percentages to your treasury."
      >
        <div className="space-y-3">
          {legs.map((l, i) => (
            <div
              key={i}
              className="flex items-center justify-between rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px]"
            >
              <div className="min-w-0 pr-3">
                <div className="truncate font-medium">{l.name}</div>
                <div className="truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                  {shortAddr(l.recipient, 6, 5)}
                </div>
              </div>
              <span className="font-num shrink-0 font-semibold text-[var(--accent)]">
                {l.percent}%
              </span>
            </div>
          ))}

          {txStage && (
            <div className="flex items-center gap-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--accent-bg)] px-3.5 py-2.5 text-[12.5px] font-medium">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
              <span>{txStage}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
              className="flex-1 rounded-full border border-[var(--border-hairline)] py-2.5 text-[13px] font-medium disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSaveRuleOnChain()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] py-2.5 text-[13px] font-medium text-[var(--cta-text)] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Confirm &amp; Sign</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
