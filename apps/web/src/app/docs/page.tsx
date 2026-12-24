"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  FileText,
} from "lucide-react";
import { LandingNavbar } from "@/components/LandingNavbar";
import { Footer } from "@/components/Footer";
import {
  MUXPAY_CONFIG,
  VERIFIED_TESTNET_TXS,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/contracts";
import { useToast } from "@/components/ToastContext";

const DOC_SECTIONS = [
  { id: "quickstart", label: "Quickstart (60s)" },
  { id: "virtual-accounts", label: "Virtual Accounts (SDK)" },
  { id: "webhooks", label: "Signed Webhooks & Rail B" },
  { id: "splits", label: "Automatic Split Rules" },
  { id: "cctp", label: "Cross-Chain USDC (CCTP)" },
  { id: "oracles", label: "Dual-Oracle Rate Guard" },
  { id: "post-quantum", label: "Quantum-Safe Policy" },
  { id: "contracts", label: "Live Contracts & Fuzz Proof" },
  { id: "errors", label: "Error Code Reference" },
];

const SNIPPET_VIRTUAL = `import { createVirtualAddress, inspectVirtualAddress, MuxKind } from "@muxpay/sdk";

// 1. Derive a unique, memo-free W… deposit address (0 gas, offline!)
const { wAddress, muxId } = createVirtualAddress(
  "${MUXPAY_CONFIG.demoTreasuryId}",
  MuxKind.VirtualAccount, // Reusable customer account (or MuxKind.Invoice)
  1,                      // Split Rule #1 (e.g. 85% / 10% / 5%)
  1042n                   // Your customer or invoice ID (up to 281 trillion!)
);

// 2. Wrap Hosted Checkout in any external store with optional URL params
const checkoutUrl = \`/pay/\${wAddress}?amount=25&asset=USDC&return_url=https://yourstore.com/thanks\`;

// 3. Decode any incoming W… address back into routing metadata
const parsed = inspectVirtualAddress(wAddress);
console.log(parsed.contractId, parsed.muxId.splitRuleId, parsed.muxId.entityId);`;

const SNIPPET_WEBHOOK = `import { verifyWebhookSignature } from "@muxpay/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-muxpay-signature");
  const ok = await verifyWebhookSignature(
    rawBody, sig, process.env.MUXPAY_WEBHOOK_SECRET!
  );
  if (!ok) return new Response("Invalid signature", { status: 401 });

  // Fires for both Hosted Checkout AND direct transfers to a W… address
  const { type, data } = JSON.parse(rawBody);
  if (type === "deposit.detected" || type === "payment.settled") {
    await creditCustomerBalance(data.entityId, data.amount, data.txHash);
  }
  return Response.json({ ok: true });
}`;

const SNIPPET_CCTP = `import { buildCctpHookDataHex, stellarContractToBytes32 } from "@muxpay/sdk";

// Destination receiver on Stellar Domain 27 (MuxPayCctpAdapter)
const mintRecipient = stellarContractToBytes32("${MUXPAY_CONFIG.cctpAdapterId}");

// 79-byte canonical MUXPAY01 hookData (parsed at BurnMessageV2 offset 376)
const hookData = buildCctpHookDataHex(wAddress);

// Pass (mintRecipient, hookData) to Circle TokenMessengerV2.depositForBurnWithHook
// on Base Sepolia (Domain 6) or Ethereum Sepolia (Domain 0)!`;

const SNIPPET_PQ = `import { generateMlDsa65Keypair, signMlDsa65PolicyPayload } from "@muxpay/sdk";

// Generate a NIST FIPS 204 ML-DSA-65 keypair (1,952-byte public key)
const { publicKey, secretKey } = generateMlDsa65Keypair();

// Sign canonical payload returned by treasury.pq_split_rule_payload(...)
// Uses 4th-argument domain context "MUXPAY_PQ_V2" verified natively by Stellar Core
const signature = signMlDsa65PolicyPayload(payloadBytes, secretKey);`;

const ERROR_ROWS = [
  { code: "#108", name: "DeviationCircuitBreaker", meaning: "Reflector and RedStone disagreed by more than 5.00%; settlement halted safely." },
  { code: "#109", name: "StalePrice", meaning: "A price feed exceeded the freshness window; retry after the next oracle update." },
  { code: "#202", name: "Unauthorized", meaning: "Only the treasury owner wallet can perform this administrative action." },
  { code: "#207", name: "InvalidSplitRule", meaning: "Split legs must contain 1–8 positive recipients totaling exactly 100.00%." },
  { code: "#210", name: "AssetNotAllowed", meaning: "Enable this currency under Accepted Assets before settling." },
  { code: "#213", name: "InvoiceNotPayable", meaning: "One-time invoice was already settled or cancelled." },
  { code: "#219", name: "DepositAlreadyClaimed", meaning: "Rail B direct deposit tx_ref was already reconciled; replay safely blocked." },
  { code: "#223", name: "PostQuantumAuthRequired", meaning: "Quantum-Safe Guard is active; submit policy edits via ML-DSA-65." },
  { code: "#412", name: "InvalidVirtualAddress", meaning: "CCTP hookData failed pure-Rust W… StrKey & CRC16 validation." },
];

export default function DocsPage() {
  const { notify } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    notify({ kind: "success", title: "Code copied to clipboard" });
    setTimeout(() => setCopiedId(null), 1600);
  };

  const renderCode = (id: string, filename: string, code: string) => (
    <div className="mt-4 overflow-hidden rounded-[12px] border border-[#2b2822] bg-[#171612] text-[#f4f0e6]">
      <div className="flex items-center justify-between border-b border-[#2b2822] px-4 py-2.5">
        <span className="font-mono-code text-[11.5px] text-[#9e978b]">
          {filename}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy(id, code)}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#b5aea0] hover:text-[#f2bc85]"
        >
          {copiedId === id ? (
            <Check className="h-3.5 w-3.5 text-[#f2bc85]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          <span>{copiedId === id ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono-code text-[12px] leading-relaxed text-[#e8e1d5]">
        <code>{code}</code>
      </pre>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <LandingNavbar />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-10 sm:px-6 sm:py-14">
        {/* Header */}
        <div className="border-b border-[var(--border-hairline)] pb-8">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                Documentation
              </p>
              <h1 className="font-editorial mt-2 text-[40px] leading-[1.02] sm:text-[54px]">
                Build with{" "}
                <span className="italic text-[var(--accent)]">MuxPay</span>
              </h1>
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[var(--text-secondary)]">
                Everything merchants and developers need to issue memo-free
                virtual deposit accounts, detect direct W… transfers, verify
                HMAC-signed webhooks, automate revenue splits, and inspect live
                Protocol 30 proofs.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/whitepaper"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[13px] font-medium hover:border-[var(--accent)]"
              >
                <FileText className="h-4 w-4 text-[var(--accent)]" />
                <span>Read Whitepaper</span>
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Mobile Horizontal Section Jump Bar */}
        <div className="mt-6 flex gap-2 overflow-x-auto pb-2 lg:hidden">
          {DOC_SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {sec.label}
            </a>
          ))}
        </div>

        {/* Two-Column Docs Layout */}
        <div className="mt-6 grid gap-10 lg:mt-10 lg:grid-cols-12">
          {/* Sticky Desktop TOC */}
          <aside className="hidden lg:col-span-3 lg:block">
            <div className="sticky top-24 space-y-1">
              <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                On this page
              </p>
              {DOC_SECTIONS.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="block rounded-[8px] px-3 py-2 text-[13.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  {sec.label}
                </a>
              ))}
            </div>
          </aside>

          {/* Main Documentation Prose */}
          <div className="min-w-0 space-y-14 lg:col-span-9">
            {/* Quickstart */}
            <section id="quickstart" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                1. Quickstart in 60 Seconds
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                You don&apos;t need a database or a faucet search to try MuxPay
                live on Stellar Testnet:
              </p>
              <ol className="mt-4 space-y-3 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-[14px] text-[var(--text-secondary)]">
                <li>
                  <strong className="text-[var(--text-primary)]">
                    1. Connect Varial (or MetaMask):
                  </strong>{" "}
                  Open{" "}
                  <Link href="/dashboard" className="text-[var(--accent)] underline">
                    /dashboard
                  </Link>
                  , switch your wallet to <strong>Testnet</strong>, and click{" "}
                  <strong>Connect Wallet</strong>.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">
                    2. Claim Free Testnet XLM:
                  </strong>{" "}
                  Click <strong>Claim Free Testnet XLM</strong> inside Overview
                  or the Wallet modal (powered by Stellar Friendbot — gives you
                  10,000 test XLM instantly).
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">
                    3. Execute a Live 3-Way Split:
                  </strong>{" "}
                  Click <strong>Open Payable Checkout</strong>, approve{" "}
                  <span className="font-num font-medium">5.00 XLM</span> in your
                  wallet, and open the clickable Stellar Expert receipt.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">
                    4. Deploy Your Own Treasury, Export CSV &amp; Test Webhooks:
                  </strong>{" "}
                  Click <strong>Deploy My Treasury</strong> in the sidebar to
                  mint your own isolated v2 contract, export on-chain
                  settlements to CSV from Overview, and register owner-signed
                  webhooks under{" "}
                  <Link href="/dashboard/webhooks" className="text-[var(--accent)] underline">
                    /dashboard/webhooks
                  </Link>
                  .
                </li>
              </ol>
            </section>

            {/* Virtual Accounts */}
            <section id="virtual-accounts" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                2. Virtual Deposit Accounts (`W…`) &amp; TypeScript SDK
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                With Stellar Protocol 30 (<strong>CAP-84</strong>), one merchant
                treasury contract (`C…`) can issue up to{" "}
                <strong className="font-num text-[var(--text-primary)]">
                  281 trillion
                </strong>{" "}
                unique 69-character `W…` deposit addresses with{" "}
                <strong>zero gas cost</strong> and{" "}
                <strong>no memo required</strong>. Each address encodes the
                account type, split rule ID, and customer/invoice ID directly
                into its 64-bit muxed identifier.
              </p>
              {renderCode("virtual", "virtual-account.ts", SNIPPET_VIRTUAL)}
            </section>

            {/* Signed Webhooks & Rail B */}
            <section id="webhooks" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                3. Signed Webhooks &amp; Direct W… Transfers (Rail B)
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                Customers don&apos;t need to use our Hosted Checkout page to pay
                a virtual account. Any Protocol 30-compatible tool (verified live
                with Stellar CLI 30.0.1 and JS SDK 17.4.0) can send a plain
                XLM or USDC transfer straight to a{" "}
                <span className="font-mono-code text-[12.5px]">W…</span>{" "}
                address. MuxPay&apos;s topic-filtered indexer catches the
                native SAC{" "}
                <span className="font-mono-code text-[12.5px]">to_muxed_id</span>{" "}
                event, a least-privilege non-owner reconciler splits it on-chain
                via{" "}
                <span className="font-mono-code text-[12.5px]">
                  reconcile_direct_deposit
                </span>
                , and your server receives an HMAC-SHA256 signed webhook
                (protected by treasury-owner SEP-53 registration, unique
                per-endpoint{" "}
                <span className="font-mono-code text-[12px]">whsec_…</span>{" "}
                secrets, and resolved-IP SSRF checks):
              </p>
              {renderCode("webhook", "app/api/webhooks/muxpay/route.ts", SNIPPET_WEBHOOK)}
            </section>

            {/* Splits */}
            <section id="splits" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                4. Automatic Revenue Splits &amp; Escrow Fallback
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                Each treasury supports up to{" "}
                <span className="font-num font-semibold text-[var(--text-primary)]">
                  4,096
                </span>{" "}
                independent split rules, each with{" "}
                <span className="font-num font-semibold text-[var(--text-primary)]">
                  1–8
                </span>{" "}
                recipients totaling exactly{" "}
                <span className="font-num font-semibold text-[var(--text-primary)]">
                  100.00%
                </span>
                . When a customer pays:
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                  <div className="text-[14px] font-semibold">
                    Exact Penny Conservation
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    Checked integer math guarantees every stroop is distributed
                    with zero rounding loss; any remainder routes deterministically
                    to the primary merchant wallet.
                  </p>
                </div>
                <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                  <div className="text-[14px] font-semibold">
                    Unstoppable Push-with-Pull Escrow
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    If a secondary partner lacks a USDC trustline or is frozen
                    by a regulated issuer, only their slice moves into{" "}
                    <span className="font-mono-code text-[12px]">
                      ClaimableSplit
                    </span>{" "}
                    escrow — your customer&apos;s payment never reverts.
                  </p>
                </div>
              </div>
            </section>

            {/* Cross-Chain CCTP */}
            <section id="cctp" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                5. Cross-Chain USDC via Circle CCTP V2 (Prepared &amp; Unit-Tested)
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                <span className="font-mono-code text-[12.5px]">
                  MuxPayCctpAdapter
                </span>{" "}
                is deployed on Stellar Testnet (Domain{" "}
                <span className="font-num font-medium">27</span>) and
                unit-tested + fuzzed against{" "}
                <span className="font-mono-code text-[12.5px]">
                  BurnMessageV2
                </span>{" "}
                offset <span className="font-num font-medium">376</span> using a
                panic-free pure-Rust StrKey validator. Once an EVM burn is
                submitted on Base Sepolia or Ethereum Sepolia (not executed live
                in this Testnet demo), it validates the 79-byte{" "}
                <span className="font-mono-code text-[12.5px]">MUXPAY01</span>{" "}
                hook, mints native Stellar USDC, and atomically triggers the
                target treasury split.
              </p>
              {renderCode("cctp", "cctp-bridge-hook.ts", SNIPPET_CCTP)}
            </section>

            {/* Oracles */}
            <section id="oracles" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                6. Dual-Oracle Rate Protection (`OracleGuard`)
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                Whenever a customer settles a USD-priced invoice in XLM,{" "}
                <span className="font-mono-code text-[12.5px]">OracleGuard</span>{" "}
                queries both <strong>Reflector SEP-40</strong> (14 decimals,
                seconds) and <strong>RedStone Multi-Feed</strong> (8 decimals{" "}
                <span className="font-mono-code text-[12px]">U256</span>,
                milliseconds normalized to seconds). It enforces bidirectional
                freshness bounds (rejecting stale <em>and</em> future-dated
                timestamps), requires a{" "}
                <span className="font-num font-medium">2/2</span> independent
                quorum, and trips a circuit breaker if spread exceeds{" "}
                <span className="font-num font-medium">5.00%</span>.
              </p>
            </section>

            {/* Post-Quantum */}
            <section id="post-quantum" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                7. Zero-Downtime Upgrades &amp; Quantum-Safe Custody
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
                All merchant treasuries point to{" "}
                <span className="font-mono-code text-[12.5px]">
                  MuxPayFactory
                </span>
                &apos;s Protocol 28 <strong>CAP-85</strong> shared executable
                beacon, enabling 1-transaction fleet upgrades (v1 → v2) with{" "}
                <strong>CAP-86</strong> sparse-map backward compatibility. On
                v2, merchants can lock split-rule edits behind native Stellar
                Core <strong>CAP-87 NIST FIPS 204 ML-DSA-65</strong>{" "}
                signatures:
              </p>
              {renderCode("pq", "post-quantum-sign.ts", SNIPPET_PQ)}
            </section>

            {/* Live Testnet Contracts */}
            <section id="contracts" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                8. Live Protocol 30 Contracts, Proofs &amp; Fuzz Verification
              </h2>
              <div className="mt-4 space-y-2.5">
                {[
                  { name: "MuxPayFactory (CAP-85 Beacon)", id: MUXPAY_CONFIG.factoryId },
                  { name: "OracleGuard (Reflector + RedStone)", id: MUXPAY_CONFIG.oracleGuardId },
                  { name: "MuxPayCctpAdapter (Circle Domain 27)", id: MUXPAY_CONFIG.cctpAdapterId },
                  { name: "Demo Treasury (v2)", id: MUXPAY_CONFIG.demoTreasuryId },
                ].map((c) => (
                  <a
                    key={c.id}
                    href={stellarExpertContractUrl(c.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-col justify-between gap-1 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 hover:border-[var(--border-strong)] sm:flex-row sm:items-center"
                  >
                    <span className="text-[13.5px] font-medium">{c.name}</span>
                    <span className="inline-flex items-center gap-1 break-all font-mono-code text-[11.5px] text-[var(--accent)]">
                      <span>{c.id}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    </span>
                  </a>
                ))}
              </div>

              <div className="mt-5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="text-[13px] font-semibold">
                  Verified On-Chain Transaction Proofs
                </div>
                <div className="mt-3 space-y-2">
                  {VERIFIED_TESTNET_TXS.map((tx) => (
                    <a
                      key={tx.id}
                      href={stellarExpertTxUrl(tx.hash)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex flex-col justify-between gap-1 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[12.5px] hover:border-[var(--border-strong)] sm:flex-row sm:items-center"
                    >
                      <span>{tx.label}</span>
                      <span className="inline-flex shrink-0 items-center gap-1 font-mono-code text-[11.5px] text-[var(--accent)]">
                        <span>{tx.hash.slice(0, 12)}…</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </a>
                  ))}
                </div>
              </div>
              <div className="mt-5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="text-[13px] font-semibold">
                  Verified cargo-fuzz Security Results (8,156,205 Runs · 0 Crashes)
                </div>
                <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                  Executed via{" "}
                  <span className="font-mono-code text-[11.5px]">
                    bash scripts/oracle-vm-fuzz.sh 60
                  </span>{" "}
                  (60s per target, libFuzzer):{" "}
                  <span className="font-mono-code text-[11.5px]">fuzz_strkey_validator</span>{" "}
                  (<span className="font-num font-medium">4,990,139</span> runs),{" "}
                  <span className="font-mono-code text-[11.5px]">fuzz_cctp_hookdata_parser</span>{" "}
                  (<span className="font-num font-medium">2,825,777</span> runs),{" "}
                  <span className="font-mono-code text-[11.5px]">fuzz_oracle_aggregator</span>{" "}
                  (<span className="font-num font-medium">176,595</span> runs), and{" "}
                  <span className="font-mono-code text-[11.5px]">fuzz_split_math</span>{" "}
                  (<span className="font-num font-medium">163,694</span> runs) — all with{" "}
                  <strong className="text-[var(--text-primary)]">0 crashes</strong>.
                  Cross-machine reproducible Wasm build verified across Oracle Linux and WSL.
                </p>
              </div>
            </section>

            {/* Error Codes */}
            <section id="errors" className="scroll-mt-24">
              <h2 className="font-editorial text-[32px] leading-tight">
                9. Contract Error Reference
              </h2>
              <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
                MuxPay automatically translates every contract code into plain
                English inside the Dashboard and Checkout UI.
              </p>
              <div className="mt-4 divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                {ERROR_ROWS.map((row) => (
                  <div
                    key={row.code}
                    className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="flex shrink-0 items-center gap-2 sm:w-56">
                      <span className="font-mono-code text-[12px] font-semibold text-[var(--accent)]">
                        {row.code}
                      </span>
                      <span className="font-mono-code text-[12px] text-[var(--text-primary)]">
                        {row.name}
                      </span>
                    </div>
                    <p className="text-[13px] text-[var(--text-secondary)]">
                      {row.meaning}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Bottom Callout */}
            <div className="flex flex-col justify-between gap-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <div className="text-[15px] font-semibold">
                    Want the full architectural &amp; economic deep dive?
                  </div>
                  <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                    Read the MuxPay Whitepaper v1.0 for the complete protocol
                    specification, threat model, and business model.
                  </p>
                </div>
              </div>
              <Link
                href="/whitepaper"
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
              >
                <span>Read Whitepaper</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
