"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  ShieldCheck,
  Split,
  Zap,
} from "lucide-react";
import { LandingNavbar } from "@/components/LandingNavbar";
import { Footer } from "@/components/Footer";
import { MUXPAY_CONFIG } from "@/lib/contracts";
import { useToast } from "@/components/ToastContext";

const SIMPLE_SNIPPET = `import { createVirtualAddress, MuxKind } from "@muxpay/sdk";

// Give Customer #1042 a unique deposit address (zero setup cost)
const { wAddress } = createVirtualAddress(
  treasuryId,
  MuxKind.Invoice,
  1,      // Split Rule #1: 85% Operating · 10% Tax · 5% Fee
  1042n   // Customer / Invoice ID
);`;

export default function LandingPage() {
  const { notify } = useToast();
  const [copiedCode, setCopiedCode] = useState(false);
  const flowSectionRef = useRef<HTMLElement | null>(null);
  const [flowVisible, setFlowVisible] = useState(false);

  useEffect(() => {
    const el = flowSectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setFlowVisible(true);
        }
      },
      { threshold: 0.16, rootMargin: "0px 0px -40px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(SIMPLE_SNIPPET);
    setCopiedCode(true);
    notify({
      kind: "success",
      title: "Snippet copied",
      message: "Paste it anywhere in your backend or checkout flow.",
    });
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <LandingNavbar />

      <main className="flex-1">
        {/* 1. HERO — OBSIDIAN TITANIUM BACKDROP (DESKTOP + MOBILE RESPONSIVE) */}
        <section className="relative overflow-hidden border-b border-[var(--border-hairline)] bg-[#11100d]">
          <div
            className="absolute inset-0 bg-cover bg-[position:50%_100%]"
            style={{ backgroundImage: "url('/images/hero-banner.jpg')" }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#11100d]/30 via-[#11100d]/20 to-[#11100d]/65" />

          <div className="relative mx-auto flex max-w-[1200px] flex-col items-center px-5 py-20 text-center sm:px-6 sm:py-28 md:py-36">
            <h1 className="font-editorial text-[44px] leading-[0.98] font-normal text-[#f8f4ec] sm:text-[64px] md:text-[86px]">
              One treasury.
              <br />
              <span className="italic text-[#f2bc85]">Infinite accounts.</span>
            </h1>

            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-[#e8e1d5] sm:mt-6 sm:text-[17px]">
              Give every customer and invoice its own deposit address without
              fragile memo codes. Accept USDC or XLM from Stellar, Ethereum, and
              Base—and split every payout automatically in seconds.
            </p>

            <div className="mt-8 flex w-full max-w-sm flex-col gap-3 sm:mt-10 sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:justify-center">
              <Link
                href="/dashboard"
                className="flex items-center justify-center gap-2 rounded-full bg-[#f2bc85] px-7 py-3.5 text-[14px] font-medium text-[#171512] transition-opacity hover:opacity-90"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href={`/pay/${MUXPAY_CONFIG.demoPayableVirtualAccount}`}
                className="flex items-center justify-center gap-2 rounded-full border border-[#f4f0e6]/30 bg-[#171512]/70 px-7 py-3.5 text-[14px] font-medium text-[#f4f0e6] backdrop-blur-sm transition-colors hover:border-[#f2bc85]/70"
              >
                <span>Preview Checkout</span>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>

            <p className="mt-7 text-[12px] text-[#d5cdbe] sm:text-[13px]">
              Built on Stellar&apos;s newest network upgrade · ~5-second
              settlement · Live on Testnet
            </p>
          </div>
        </section>

        {/* 2. CLEAN KEY METRICS STRIP (MOBILE-STACKED, ZERO OVERFLOW) */}
        <section className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/70">
          <div className="mx-auto grid max-w-[1200px] divide-y divide-[var(--border-hairline)] px-5 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-6">
            <div className="py-6 sm:pr-6">
              <div className="font-editorial text-[34px] leading-none text-[var(--text-primary)] sm:text-[40px]">
                Zero memos
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
                Every customer gets a dedicated address—payments never get lost
                in support queues.
              </p>
            </div>
            <div className="py-6 sm:px-6">
              <div className="font-editorial text-[34px] leading-none text-[var(--text-primary)] sm:text-[40px]">
                Instant splits
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
                Route revenue, tax reserves, and partner fees automatically the
                second funds arrive.
              </p>
            </div>
            <div className="py-6 sm:pl-6">
              <div className="font-editorial text-[34px] leading-none text-[var(--text-primary)] sm:text-[40px]">
                Multi-chain ready
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
                Customers pay natively on Stellar or send USDC from Ethereum and
                Base in one flow.
              </p>
            </div>
          </div>
        </section>

        {/* 3. HOW IT WORKS (SCROLL-REVEALED ANIMATED FLOW 01 / 02 / 03) */}
        <section
          id="how-it-works"
          ref={flowSectionRef}
          className="mx-auto max-w-[1200px] px-5 py-16 sm:px-6 md:py-24"
        >
          <div
            className={`flex flex-col justify-between gap-4 transition-all duration-700 ease-out md:flex-row md:items-end ${
              flowVisible
                ? "translate-y-0 opacity-100"
                : "translate-y-6 opacity-0"
            }`}
          >
            <div>
              <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                How it works
              </p>
              <h2 className="font-editorial mt-2 text-[38px] leading-[1.04] text-[var(--text-primary)] sm:text-[48px] md:text-[56px]">
                Virtual bank accounts,{" "}
                <span className="italic text-[var(--accent)]">rebuilt.</span>
              </h2>
            </div>
            <p className="max-w-sm text-[14px] leading-relaxed text-[var(--text-secondary)]">
              Everything a fintech, marketplace, or global business needs to
              collect and distribute digital dollars cleanly.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {/* Step 01 */}
            <div
              style={{ transitionDelay: flowVisible ? "80ms" : "0ms" }}
              className={`flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 transition-all duration-700 ease-out hover:border-[var(--border-strong)] ${
                flowVisible
                  ? "translate-y-0 opacity-100"
                  : "translate-y-8 opacity-0"
              }`}
            >
              <div>
                <p className="font-num text-[11.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  <span className="text-[var(--accent)]">01</span> · Issue
                  Accounts
                </p>
                <div className="my-6 flex h-32 items-center justify-center rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <svg viewBox="0 0 240 86" className="h-full w-full" fill="none">
                    <rect
                      x="8"
                      y="28"
                      width="62"
                      height="30"
                      rx="6"
                      stroke="currentColor"
                      strokeOpacity="0.35"
                    />
                    <text
                      x="39"
                      y="46"
                      textAnchor="middle"
                      fill="currentColor"
                      fontSize="9"
                    >
                      1 Treasury
                    </text>
                    <path
                      id="mux-flow-1a"
                      d="M70 43 H110 C124 43 128 18 148 18 H164"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      className="mux-flow-line"
                    />
                    <path
                      id="mux-flow-1b"
                      d="M70 43 H164"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      className="mux-flow-line"
                    />
                    <path
                      id="mux-flow-1c"
                      d="M70 43 H110 C124 43 128 68 148 68 H164"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      className="mux-flow-line"
                    />
                    <circle r="2.5" fill="var(--accent)">
                      <animateMotion dur="2.4s" repeatCount="indefinite" path="M70 43 H110 C124 43 128 18 148 18 H164" />
                    </circle>
                    <circle r="2.5" fill="var(--accent)">
                      <animateMotion dur="2.0s" begin="0.4s" repeatCount="indefinite" path="M70 43 H164" />
                    </circle>
                    <circle r="2.5" fill="var(--accent)">
                      <animateMotion dur="2.6s" begin="0.8s" repeatCount="indefinite" path="M70 43 H110 C124 43 128 68 148 68 H164" />
                    </circle>
                    <rect
                      x="164"
                      y="6"
                      width="68"
                      height="22"
                      rx="5"
                      stroke="currentColor"
                      strokeOpacity="0.35"
                    />
                    <text x="198" y="20" textAnchor="middle" fill="currentColor" fontSize="9">
                      Client #1042
                    </text>
                    <rect
                      x="164"
                      y="32"
                      width="68"
                      height="22"
                      rx="5"
                      stroke="currentColor"
                      strokeOpacity="0.35"
                    />
                    <text x="198" y="46" textAnchor="middle" fill="currentColor" fontSize="9">
                      Client #1043
                    </text>
                    <rect
                      x="164"
                      y="58"
                      width="68"
                      height="22"
                      rx="5"
                      stroke="var(--accent)"
                    />
                    <text x="198" y="72" textAnchor="middle" fill="var(--accent)" fontSize="9">
                      Invoice #88
                    </text>
                  </svg>
                </div>
                <h3 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  Create unlimited deposit addresses
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  Generate a dedicated deposit address for every customer,
                  tenant, or invoice in zero gas—all backed by one single
                  treasury.
                </p>
              </div>
            </div>

            {/* Step 02 */}
            <div
              style={{ transitionDelay: flowVisible ? "220ms" : "0ms" }}
              className={`flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 transition-all duration-700 ease-out hover:border-[var(--border-strong)] ${
                flowVisible
                  ? "translate-y-0 opacity-100"
                  : "translate-y-8 opacity-0"
              }`}
            >
              <div>
                <p className="font-num text-[11.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  <span className="text-[var(--accent)]">02</span> · Collect
                  Globally
                </p>
                <div className="my-6 flex h-32 items-center justify-center rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <svg viewBox="0 0 240 86" className="h-full w-full" fill="none">
                    <rect x="10" y="8" width="64" height="24" rx="5" stroke="currentColor" strokeOpacity="0.35" />
                    <text x="42" y="23" textAnchor="middle" fill="currentColor" fontSize="9">Stellar</text>
                    <rect x="88" y="8" width="64" height="24" rx="5" stroke="currentColor" strokeOpacity="0.35" />
                    <text x="120" y="23" textAnchor="middle" fill="currentColor" fontSize="9">Ethereum</text>
                    <rect x="166" y="8" width="64" height="24" rx="5" stroke="var(--accent)" />
                    <text x="198" y="23" textAnchor="middle" fill="var(--accent)" fontSize="9">Base</text>
                    <path
                      d="M42 32 C42 46 120 42 120 54"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      className="mux-flow-line"
                    />
                    <path
                      d="M120 32 V54"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      className="mux-flow-line"
                    />
                    <path
                      d="M198 32 C198 46 120 42 120 54"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      className="mux-flow-line"
                    />
                    <circle r="2.5" fill="var(--accent)">
                      <animateMotion dur="2.2s" repeatCount="indefinite" path="M42 32 C42 46 120 42 120 54" />
                    </circle>
                    <circle r="2.5" fill="var(--accent)">
                      <animateMotion dur="1.8s" begin="0.5s" repeatCount="indefinite" path="M120 32 V54" />
                    </circle>
                    <circle r="2.5" fill="var(--accent)">
                      <animateMotion dur="2.2s" begin="1.0s" repeatCount="indefinite" path="M198 32 C198 46 120 42 120 54" />
                    </circle>
                    <rect x="64" y="54" width="112" height="24" rx="6" stroke="var(--accent)" fill="var(--accent-bg)" />
                    <text x="120" y="69" textAnchor="middle" fill="var(--text-primary)" fontSize="9" fontWeight="600">
                      Verified Rate &amp; Settle
                    </text>
                  </svg>
                </div>
                <h3 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  Accept payments from any chain
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  Share a clean checkout link. Clients pay in USDC or XLM on
                  Stellar—or bridge USDC directly from Ethereum and Base in one
                  step.
                </p>
              </div>
            </div>

            {/* Step 03 */}
            <div
              style={{ transitionDelay: flowVisible ? "360ms" : "0ms" }}
              className={`flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 transition-all duration-700 ease-out hover:border-[var(--border-strong)] ${
                flowVisible
                  ? "translate-y-0 opacity-100"
                  : "translate-y-8 opacity-0"
              }`}
            >
              <div>
                <p className="font-num text-[11.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  <span className="text-[var(--accent)]">03</span> · Auto-Split
                </p>
                <div className="my-6 flex h-32 items-center justify-center rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <svg viewBox="0 0 240 86" className="h-full w-full" fill="none">
                    <rect x="14" y="10" width="212" height="66" rx="8" stroke="currentColor" strokeOpacity="0.25" />
                    <rect
                      x="26"
                      y="24"
                      width="124"
                      height="14"
                      rx="3"
                      fill="var(--accent)"
                      fillOpacity="0.88"
                      className={flowVisible ? "mux-split-bar" : "opacity-0"}
                      style={{ animationDelay: "380ms" }}
                    />
                    <rect
                      x="154"
                      y="24"
                      width="38"
                      height="14"
                      rx="3"
                      fill="var(--accent)"
                      fillOpacity="0.5"
                      className={flowVisible ? "mux-split-bar" : "opacity-0"}
                      style={{ animationDelay: "560ms" }}
                    />
                    <rect
                      x="196"
                      y="24"
                      width="18"
                      height="14"
                      rx="3"
                      fill="var(--accent)"
                      fillOpacity="0.28"
                      className={flowVisible ? "mux-split-bar" : "opacity-0"}
                      style={{ animationDelay: "720ms" }}
                    />
                    <text x="26" y="58" fill="currentColor" fillOpacity="0.7" fontSize="9">
                      85% Operating · 10% Tax · 5% Fee
                    </text>
                  </svg>
                </div>
                <h3 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  Split every dollar automatically
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  Funds route straight to your operating wallet, tax reserve,
                  and partners automatically—and never fail even if a recipient
                  isn&apos;t set up yet.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3B. EDITORIAL USE CASES — CONCRETE BUYERS & INTEGRATION PATHS */}
        <section
          id="use-cases"
          className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-6 md:py-24">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  Use Cases
                </p>
                <h2 className="font-editorial mt-2 text-[38px] leading-[1.04] text-[var(--text-primary)] sm:text-[48px] md:text-[56px]">
                  From solo invoices to{" "}
                  <span className="italic text-[var(--accent)]">
                    a million accounts.
                  </span>
                </h2>
              </div>
              <p className="max-w-sm text-[14px] leading-relaxed text-[var(--text-secondary)]">
                Start no-code from the Dashboard in two minutes, or wire our
                TypeScript SDK directly into your existing checkout and user
                onboarding.
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {/* Neobanks & Ramps */}
              <div className="flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
                <div>
                  <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-[var(--accent)]">
                    Exchanges &amp; Neobanks
                  </p>
                  <h3 className="mt-2 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    Permanent user deposit accounts
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                    Eliminate &ldquo;forgot my memo&rdquo; support tickets.
                    Derive one permanent{" "}
                    <span className="font-mono-code text-[12.5px]">W…</span>{" "}
                    address per signed-up user on a single contract with zero
                    XLM reserve and automatic fee routing.
                  </p>
                  <div className="mt-5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      How you plug it in:
                    </span>{" "}
                    1-line SDK derivation on user signup + live event stream.
                  </div>
                </div>
                <Link
                  href="/dashboard/splits?preset=neobank"
                  className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline"
                >
                  <span>Load 99% / 1% Ramp Template</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {/* Marketplaces & Platforms */}
              <div className="flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
                <div>
                  <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-[var(--accent)]">
                    Marketplaces &amp; Platforms
                  </p>
                  <h3 className="mt-2 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    Automated multi-party payouts
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                    Collect USDC from Stellar, Base, or Ethereum and split every
                    order (85% Seller · 10% Tax · 5% Platform) in 5 seconds—with
                    escrow fallback so an unready seller wallet never breaks
                    checkout.
                  </p>
                  <div className="mt-5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      How you plug it in:
                    </span>{" "}
                    Derive order address via SDK + redirect to hosted{" "}
                    <span className="font-mono-code text-[11.5px]">/pay</span>.
                  </div>
                </div>
                <Link
                  href="/dashboard/splits?preset=marketplace"
                  className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline"
                >
                  <span>Load 85% / 10% / 5% Split Template</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {/* Global Agencies & SaaS */}
              <div className="flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
                <div>
                  <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-[var(--accent)]">
                    Global Agencies &amp; SaaS
                  </p>
                  <h3 className="mt-2 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    Borderless invoicing in 2 minutes
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-relaxed text-[var(--text-secondary)]">
                    Skip 2.9% card fees and slow wires. Deploy one treasury,
                    generate a unique checkout link per client invoice, and
                    split contractor and tax shares the moment clients pay.
                  </p>
                  <div className="mt-5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      How you plug it in:
                    </span>{" "}
                    No-code Dashboard—copy checkout link into email or Slack.
                  </div>
                </div>
                <Link
                  href="/dashboard/splits?preset=agency"
                  className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline"
                >
                  <span>Load 70% / 20% / 10% Agency Template</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 4. SIMPLE DEVELOPER INTEGRATION PREVIEW */}
        <section
          id="developers"
          className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface)]/50"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-6 md:py-24">
            <div className="grid items-center gap-10 lg:grid-cols-2">
              <div>
                <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  For Developers
                </p>
                <h2 className="font-editorial mt-2 text-[40px] leading-[1.02] text-[var(--text-primary)] sm:text-[50px] md:text-[58px]">
                  Two lines of code.
                  <br />
                  <span className="italic text-[var(--accent)]">
                    Automatic accounting.
                  </span>
                </h2>
                <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[var(--text-secondary)]">
                  Generate unique customer addresses right inside your existing
                  backend with our TypeScript SDK—no blockchain transaction
                  needed just to onboard a new user.
                </p>
                <div className="mt-7">
                  <Link
                    href="/dashboard/accounts"
                    className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)] underline decoration-[var(--accent)] underline-offset-4 hover:text-[var(--accent)]"
                  >
                    <span>Try the Virtual Account Generator in Dashboard</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              <div className="min-w-0 overflow-hidden rounded-[12px] border border-[#2b2822] bg-[#171612] text-[#f4f0e6]">
                <div className="flex items-center justify-between border-b border-[#2b2822] px-4 py-3 sm:px-5">
                  <span className="font-mono-code text-[12px] text-[#9e978b]">
                    create-account.ts
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="flex items-center gap-1.5 text-[12px] text-[#b5aea0] hover:text-[#f2bc85]"
                  >
                    {copiedCode ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedCode ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto p-4 font-mono-code text-[12px] leading-relaxed sm:p-6 sm:text-[13px]">
                  <code>
                    <span className="text-[#f4f0e6]">import </span>
                    <span className="text-[#f2bc85]">
                      {"{ createVirtualAddress, MuxKind }"}
                    </span>
                    <span className="text-[#f4f0e6]"> from </span>
                    <span className="text-[#f2bc85]">&quot;@muxpay/sdk&quot;</span>
                    <span className="text-[#f4f0e6]">;{"\n\n"}</span>
                    <span className="text-[#878073]">
                      {"// Dedicated address for Customer #1042 (zero setup cost)\n"}
                    </span>
                    <span className="text-[#f4f0e6]">const </span>
                    <span className="text-[#f2bc85]">{"{ wAddress }"}</span>
                    <span className="text-[#f4f0e6]">
                      {" = createVirtualAddress(\n  treasuryId,\n  MuxKind.Invoice,\n  1,     "}
                    </span>
                    <span className="text-[#878073]">
                      {"// 85% Operating · 10% Tax · 5% Fee\n"}
                    </span>
                    <span className="text-[#f4f0e6]">{"  1042n  "}</span>
                    <span className="text-[#878073]">
                      {"// Customer / Invoice ID\n"}
                    </span>
                    <span className="text-[#f4f0e6]">{");"}</span>
                  </code>
                </pre>
              </div>
            </div>
          </div>
        </section>

        {/* 5. SECURITY GUARANTEES IN PLAIN ENGLISH */}
        <section id="security" className="mx-auto max-w-[1200px] px-5 py-16 sm:px-6 md:py-24">
          <div className="max-w-xl">
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
              Security &amp; Reliability
            </p>
            <h2 className="font-editorial mt-2 text-[38px] leading-[1.04] text-[var(--text-primary)] sm:text-[48px]">
              Engineered to protect every dollar.
            </h2>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <ShieldCheck className="h-5 w-5 text-[var(--accent)]" />
              <h3 className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
                Multi-Source Rate Guard
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Checks multiple independent market feeds before converting
                currencies and automatically pauses if any rate looks stale or
                manipulated.
              </p>
            </div>

            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <Split className="h-5 w-5 text-[var(--accent)]" />
              <h3 className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
                Unstoppable Escrow Splits
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                If a partner&apos;s wallet isn&apos;t ready to receive funds,
                their share is safely held in escrow for them to claim—your
                customer&apos;s payment still completes.
              </p>
            </div>

            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <RefreshCw className="h-5 w-5 text-[var(--accent)]" />
              <h3 className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
                Zero-Downtime Upgrades
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Security improvements roll out across every merchant treasury at
                once without migrating balances or changing deposit addresses.
              </p>
            </div>

            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <Lock className="h-5 w-5 text-[var(--accent)]" />
              <h3 className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
                Quantum-Safe Protection
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Optional next-generation post-quantum cryptographic approval
                protects critical treasury split rules against future threats.
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4">
            <div className="flex items-center gap-3 text-[13px] text-[var(--text-secondary)]">
              <Zap className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>
                Want to inspect live on-chain transactions, oracle feeds, and
                cryptographic proofs?
              </span>
            </div>
            <Link
              href="/dashboard/security"
              className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--accent)] hover:underline"
            >
              <span>Inspect in Dashboard</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>

        {/* 6. OPTICAL STEPPED PRISM CLOSING BANNER */}
        <section className="relative overflow-hidden border-t border-[#2b2822] bg-[#11100d]">
          <div
            className="absolute inset-0 bg-cover bg-center opacity-85"
            style={{ backgroundImage: "url('/images/bottom-banner.jpg')" }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#11100d]/65 via-[#11100d]/50 to-[#11100d]/85" />

          <div className="relative mx-auto flex max-w-[1200px] flex-col items-center px-5 py-20 text-center sm:px-6 md:py-32">
            <h2 className="font-editorial text-[40px] leading-[1.0] font-normal text-[#f8f4ec] sm:text-[56px] md:text-[72px]">
              Every payment,{" "}
              <span className="italic text-[#f2bc85]">in its own channel.</span>
            </h2>

            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[#e6dfd2]">
              Enter the MuxPay Dashboard to create virtual accounts, configure
              payout splits, and test live Stellar settlements.
            </p>

            <div className="mt-8 flex w-full max-w-xs flex-col gap-3 sm:w-auto sm:max-w-none sm:flex-row">
              <Link
                href="/dashboard"
                className="flex items-center justify-center gap-2 rounded-full bg-[#f2bc85] px-7 py-3.5 text-[14px] font-medium text-[#171512] transition-opacity hover:opacity-90"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href={`/pay/${MUXPAY_CONFIG.demoPayableVirtualAccount}`}
                className="flex items-center justify-center gap-2 rounded-full border border-[#f4f0e6]/30 bg-[#11100d]/65 px-7 py-3.5 text-[14px] font-medium text-[#f4f0e6] backdrop-blur-sm transition-colors hover:border-[#f2bc85]/70"
              >
                <Globe className="h-4 w-4" />
                <span>Try Checkout Link</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
