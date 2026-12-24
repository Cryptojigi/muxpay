"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CreditCard,
  Link2,
  Lock,
  ShieldCheck,
  Sparkles,
  Split,
} from "lucide-react";
import { Modal } from "@/components/Modal";

interface WalkthroughStep {
  badge: string;
  title: string;
  summary: string;
  bullets: string[];
  actionLabel: string;
  actionHref: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STEPS: WalkthroughStep[] = [
  {
    badge: "1 of 6 · Overview & Live Activity",
    title: "What is Trellis?",
    summary:
      "Trellis gives you Virtual Bank Accounts + Automatic Revenue Splits natively on Stellar. Deploy ONE treasury contract, hand out unlimited memo-free deposit addresses, and watch live balances and incoming payments directly on Overview.",
    bullets: [
      "Live Balances, Payments & CSV Export: see your real XLM/USDC balance, both Hosted Checkout and Direct W… transfer receipts, and export accounting CSVs in 1 click.",
      "Non-custodial instant splits: incoming funds route immediately to your operating, tax, and partner wallets — zero funds trapped in middlemen.",
      "One-click Escrow Claim: if any recipient wallet wasn't ready, their share is held safely in escrow and claimable directly from Overview.",
    ],
    actionLabel: "Start on Overview",
    actionHref: "/dashboard",
    icon: Sparkles,
  },
  {
    badge: "2 of 6 · Virtual Accounts",
    title: "Create Unlimited Memo-Free Deposit Addresses",
    summary:
      "In Virtual Accounts, enter a customer name or invoice reference and Trellis derives a unique 69-character Stellar address tied to your treasury — with zero blockchain fees.",
    bullets: [
      "Ongoing Customer Account: instant, zero-gas, reusable deposit address any wallet can pay right away.",
      "One-Time Fixed Invoice: optional on-chain invoice with an exact expected amount and accounting note.",
      "Each address already encodes which Split Rule applies — no manual reconciliation needed.",
    ],
    actionLabel: "Open Virtual Accounts",
    actionHref: "/dashboard/accounts",
    icon: CreditCard,
  },
  {
    badge: "3 of 6 · Split Rules",
    title: "Automate Payouts Without Broken Checkouts",
    summary:
      "Configure up to 8 payout recipients totaling 100%. Every payment sent to your deposit addresses is divided atomically the moment it arrives.",
    bullets: [
      "Exact penny conservation: math guarantees 100.00% of every payment is accounted for.",
      "Escrow fallback: if a partner's wallet isn't set up for a currency or is frozen, only their slice is parked in safe escrow — your customer's payment still succeeds.",
      "Deploy your own personal treasury in 1 click (bottom-left sidebar) to publish your own custom splits on-chain.",
    ],
    actionLabel: "Open Split Rules",
    actionHref: "/dashboard/splits",
    icon: Split,
  },
  {
    badge: "4 of 6 · Checkout, Direct Transfers & Webhooks",
    title: "Collect via Hosted Checkout or Plain W… Transfers",
    summary:
      "Customers can pay through a clean Checkout Link (/pay/...) or send XLM/USDC directly to their W… address — triggering automatic reconciliation and HMAC-signed webhooks.",
    bullets: [
      "Hosted Checkout & Direct W… Transfers: pay live with Varial/MetaMask (supports ?amount=&asset=&return_url= merchant redirects) or send directly to W… with zero memo (verified live with Stellar CLI 30.0.1).",
      "Signed Webhooks (/dashboard/webhooks): register owner-signed endpoints with per-endpoint whsec_ secrets and verify HMAC-SHA256 deliveries via @trellis/sdk.",
      "Cross-Chain USDC (Circle CCTP V2): Domain 27 adapter is deployed on Testnet & unit-tested, generating live receiver + hookData for Base and Ethereum Sepolia.",
    ],
    actionLabel: "Open Webhooks & SDK",
    actionHref: "/dashboard/webhooks",
    icon: Link2,
  },
  {
    badge: "5 of 6 · Accepted Assets & Rate Protection",
    title: "Protect Every Dollar Before Money Moves",
    summary:
      "Before accepting a token or converting XLM to USD, Trellis verifies both the token's issuer controls and two independent live price networks.",
    bullets: [
      "Accepted Assets: queries Stellar Horizon live to reveal whether an issuer can freeze accounts, require allowlisting, or claw back funds.",
      "Rate Protection: compares Reflector and RedStone live and automatically blocks settlement if prices disagree by >5% or go stale.",
      "Try the interactive Safety Test slider under Rate Protection to see the circuit breaker in action.",
    ],
    actionLabel: "Open Rate Protection",
    actionHref: "/dashboard/rates",
    icon: ShieldCheck,
  },
  {
    badge: "6 of 6 · Upgrades, Pause & Quantum-Safe Security",
    title: "Future-Proofed on Stellar Protocol 28 & 30",
    summary:
      "Your treasury upgrades automatically without migrating data, includes an instant Emergency Pause switch, and lets you lock policy edits behind NIST post-quantum signatures.",
    bullets: [
      "Emergency Settlement Switch: pause or resume incoming payments on your own treasury in 1 click if you ever spot suspicious activity.",
      "Zero-Downtime Fleet Upgrades: all merchant treasuries share one upgradeable engine (already upgraded v1 → v2 live with zero broken invoices).",
      "Quantum-Safe Policy Guard: lock split-rule edits behind native Stellar Core NIST ML-DSA-65 signatures. Dive deeper anytime in Documentation or Whitepaper.",
    ],
    actionLabel: "Open Security & Upgrades",
    actionHref: "/dashboard/security",
    icon: Lock,
  },
];

interface WalkthroughModalProps {
  open: boolean;
  onClose: () => void;
}

export function WalkthroughModal({ open, onClose }: WalkthroughModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const current = STEPS[stepIdx]!;
  const Icon = current.icon;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="How Trellis Works"
      description="A quick 1-minute plain-English tour of every section in your dashboard."
    >
      <div className="space-y-5">
        {/* Progress Bar */}
        <div className="flex gap-1.5">
          {STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              onClick={() => setStepIdx(i)}
              aria-label={`Go to step ${i + 1}`}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                i <= stepIdx ? "bg-[var(--accent)]" : "bg-[var(--border-hairline)]"
              }`}
            />
          ))}
        </div>

        {/* Step Content Card */}
        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:p-5">
          <div className="flex items-center gap-2 text-[11.5px] font-medium text-[var(--accent)]">
            <Icon className="h-4 w-4 shrink-0" />
            <span>{current.badge}</span>
          </div>

          <h3 className="mt-2 text-[17px] font-semibold text-[var(--text-primary)]">
            {current.title}
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {current.summary}
          </p>

          <ul className="mt-4 space-y-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {current.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          <div className="mt-4 pt-3 border-t border-[var(--border-hairline)]">
            <Link
              href={current.actionHref}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
            >
              <span>{current.actionLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-4 py-2 text-[13px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          {stepIdx < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-5 py-2 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setStepIdx(0);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-5 py-2 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
            >
              <span>Got It, Let&apos;s Go</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
