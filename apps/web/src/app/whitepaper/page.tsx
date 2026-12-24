"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BookOpen, Printer } from "lucide-react";
import { LandingNavbar } from "@/components/LandingNavbar";
import { Footer } from "@/components/Footer";
import {
  MUXPAY_CONFIG,
  VERIFIED_TESTNET_TXS,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/contracts";

const CHAPTERS = [
  { id: "abstract", label: "Abstract" },
  { id: "problem", label: "1. The Problem" },
  { id: "analogy", label: "2. The Armored Vault Model" },
  { id: "cap84", label: "3. CAP-84 Virtual Accounts" },
  { id: "splits", label: "4. Escrow-Safe Splits" },
  { id: "oracles-cctp", label: "5. Multi-Oracle & CCTP V2" },
  { id: "upgrades-pq", label: "6. Fleet Upgrades & ML-DSA-65" },
  { id: "economics", label: "7. Business Model" },
  { id: "proofs", label: "8. Live Testnet Proofs" },
];

export default function WhitepaperPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <LandingNavbar />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-10 sm:px-6 sm:py-14">
        {/* Editorial Title Header */}
        <div className="border-b border-[var(--border-hairline)] pb-10">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div className="max-w-3xl">
              <p className="font-num text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                Technical &amp; Economic Whitepaper · Version 1.0 · December 2026
              </p>
              <h1 className="font-editorial mt-2 text-[42px] leading-[1.0] sm:text-[58px]">
                MuxPay:{" "}
                <span className="italic text-[var(--accent)]">
                  One Treasury. Infinite Accounts.
                </span>
              </h1>
              <p className="mt-4 text-[16px] leading-relaxed text-[var(--text-secondary)]">
                How Stellar Protocol 30 (&ldquo;Bell&rdquo;) eliminates memo
                errors, throwaway deposit-wallet sweeping, broken payout splits,
                and single-oracle risk — replacing them with a single
                non-custodial, quantum-ready treasury rail.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[13px] font-medium hover:border-[var(--accent)]"
              >
                <Printer className="h-4 w-4 text-[var(--accent)]" />
                <span>Print / Save PDF</span>
              </button>
              <Link
                href="/docs"
                className="inline-flex items-center gap-2 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Developer Docs</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Mobile Horizontal Chapter Jump Bar */}
        <div className="mt-6 flex gap-2 overflow-x-auto pb-2 lg:hidden">
          {CHAPTERS.map((ch) => (
            <a
              key={ch.id}
              href={`#${ch.id}`}
              className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {ch.label}
            </a>
          ))}
        </div>

        {/* Reading Layout */}
        <div className="mt-6 grid gap-10 lg:mt-10 lg:grid-cols-12">
          {/* Sticky Chapter Sidebar */}
          <aside className="hidden lg:col-span-3 lg:block">
            <div className="sticky top-24 space-y-1">
              <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                Contents
              </p>
              {CHAPTERS.map((ch) => (
                <a
                  key={ch.id}
                  href={`#${ch.id}`}
                  className="block rounded-[8px] px-3 py-2 text-[13.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  {ch.label}
                </a>
              ))}
            </div>
          </aside>

          {/* Whitepaper Article */}
          <article className="min-w-0 max-w-[72ch] space-y-12 text-[15px] leading-[1.75] text-[var(--text-secondary)] lg:col-span-9">
            {/* Abstract */}
            <section id="abstract" className="scroll-mt-24">
              <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
                <p className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                  Abstract
                </p>
                <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-primary)]">
                  Digital dollar payments on public blockchains have long forced
                  merchants into a flawed trade-off: share one deposit address
                  and rely on fragile user-typed memos, or generate millions of
                  disposable deposit wallets that require hot-key custody, gas
                  funding, and multi-step sweeping.{" "}
                  <strong>MuxPay</strong> leverages{" "}
                  <strong>Stellar Protocol 30 (&ldquo;Bell&rdquo;)</strong> and{" "}
                  <strong>Protocol 28 (&ldquo;Adapter&rdquo;)</strong> so one
                  non-custodial smart contract can issue up to{" "}
                  <span className="font-num font-semibold">281 trillion</span>{" "}
                  unique, memo-free virtual deposit addresses at zero creation
                  cost — executing dual-oracle protected conversions, unstoppable
                  escrow-backed revenue splits, Circle CCTP V2 cross-chain
                  settlements, 1-transaction fleet upgrades, and native NIST{" "}
                  <span className="font-mono-code text-[13px]">ML-DSA-65</span>{" "}
                  post-quantum policy protection.
                </p>
              </div>
            </section>

            {/* 1. Problem */}
            <section id="problem" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                1. Why Crypto Payment Infrastructure Still Feels Fragile
              </h2>
              <p>
                Running a modern internet business — a SaaS platform, freelance
                marketplace, remittance corridor, or B2B invoicing platform —
                requires knowing <em>exactly</em> which customer paid an invoice
                and distributing that revenue cleanly to sellers, tax reserves,
                and partners. Across existing blockchains, businesses run into
                four structural bottlenecks:
              </p>
              <ul className="space-y-2.5 pl-1">
                <li>
                  <strong className="text-[var(--text-primary)]">
                    Memo Failures (Legacy Stellar):
                  </strong>{" "}
                  Sharing one address and asking buyers to type a memo ID leads
                  to forgotten memos, stripped exchange tags, and manual
                  customer-support queues.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">
                    Key Sprawl &amp; Sweeping Overhead (BEP-20 / EVM):
                  </strong>{" "}
                  Spinning up a unique{" "}
                  <span className="font-mono-code text-[13px]">0x…</span> wallet
                  or{" "}
                  <span className="font-mono-code text-[13px]">CREATE2</span>{" "}
                  forwarder per order forces platforms to secure millions of
                  keys, fund each address with gas, sweep deposits back to HQ,
                  and run separate payout batches afterward.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">
                    Split-Recipient Checkout DoS:
                  </strong>{" "}
                  Regulated tokens like Circle USDC have{" "}
                  <span className="font-mono-code text-[13px]">
                    auth_revocable: true
                  </span>
                  . In a naive split contract, if a single 5% partner address is
                  frozen or lacks a trustline, the entire customer payment
                  reverts.
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">
                    Single-Oracle &amp; Upgrade Fragility:
                  </strong>{" "}
                  Converting volatile assets via one price feed exposes
                  treasuries to manipulation, while thousands of isolated
                  merchant contracts cannot be upgraded atomically when security
                  improvements ship.
                </li>
              </ul>
            </section>

            {/* 2. Armored Vault Comparison */}
            <section id="analogy" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                2. The Armored Vault Model vs. Legacy Rails
              </h2>
              <p>
                Think of an EVM/BEP-20 checkout processor as{" "}
                <em>
                  building a disposable mailbox with its own key for every
                  buyer, then paying an armored truck to drive over and empty
                  each mailbox back to headquarters
                </em>
                .
              </p>
              <p>
                MuxPay on Stellar Protocol 30 works like{" "}
                <strong className="text-[var(--text-primary)]">
                  one armored HQ vault with millions of uniquely numbered mail
                  slots built straight into the wall
                </strong>
                . There are zero extra private keys, zero sweeping transactions,
                and zero memos. The second money drops through slot{" "}
                <span className="font-num font-semibold text-[var(--text-primary)]">
                  #1042
                </span>
                , the vault already holds the funds, knows who paid, and splits
                every dollar across all recipients in ~5 seconds.
              </p>

              <div className="overflow-x-auto rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <table className="w-full min-w-[540px] text-left text-[13px]">
                  <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[12px] text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Property</th>
                      <th className="px-4 py-3 font-medium">
                        Legacy Stellar (Memo)
                      </th>
                      <th className="px-4 py-3 font-medium">
                        BEP-20 / EVM Sweeping
                      </th>
                      <th className="px-4 py-3 font-semibold text-[var(--accent)]">
                        MuxPay (Protocol 30)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    <tr>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Unique address per buyer
                      </td>
                      <td className="px-4 py-3">No (shared + memo)</td>
                      <td className="px-4 py-3">Yes (disposable key/proxy)</td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Yes (zero-gas W… slot)
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Extra private keys / sweeping
                      </td>
                      <td className="px-4 py-3">None</td>
                      <td className="px-4 py-3">Required (gas + custody risk)</td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Zero extra keys, zero sweeps
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Atomic multi-way split
                      </td>
                      <td className="px-4 py-3">Manual off-chain batch</td>
                      <td className="px-4 py-3">Separate payout txs</td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Same 5s tx + escrow safety
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        Fleet upgrades &amp; PQ security
                      </td>
                      <td className="px-4 py-3">N/A</td>
                      <td className="px-4 py-3">Per-proxy migration</td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        1-tx CAP-85 + native ML-DSA-65
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* 3. CAP-84 */}
            <section id="cap84" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                3. CAP-84 Bit-Packed Virtual Accounts (`W…`)
              </h2>
              <p>
                Stellar Protocol 30&apos;s <strong>CAP-84</strong> encodes a
                32-byte contract address alongside an unsigned 64-bit integer{" "}
                <span className="font-mono-code text-[13px]">mux_id</span> into
                a 69-character StrKey starting with{" "}
                <span className="font-mono-code text-[13px]">W</span> (version
                byte <span className="font-mono-code text-[13px]">0xB0</span>{" "}
                + CRC16-XMODEM checksum). MuxPay bit-packs three deterministic
                fields into that 64-bit identifier:
              </p>

              <div className="grid grid-cols-1 gap-2 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-center sm:grid-cols-12">
                <div className="rounded-[8px] border border-[var(--accent)] bg-[var(--accent-bg)] p-3 sm:col-span-3">
                  <div className="font-num text-[11px] font-semibold text-[var(--accent)]">
                    4 bits
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                    Kind
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Invoice / Virtual
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 sm:col-span-4">
                  <div className="font-num text-[11px] font-semibold text-[var(--accent)]">
                    12 bits
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                    Split Rule ID
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Up to 4,096 rules
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 sm:col-span-5">
                  <div className="font-num text-[11px] font-semibold text-[var(--accent)]">
                    48 bits
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                    Customer / Invoice ID
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    281 trillion slots
                  </div>
                </div>
              </div>

              <p>
                Because Soroban&apos;s host deserialization traps on malformed
                bytes,{" "}
                <span className="font-mono-code text-[13px]">muxpay-common</span>{" "}
                runs a pure-Rust StrKey + Base32 + CRC16-XMODEM validator before
                ever constructing a{" "}
                <span className="font-mono-code text-[13px]">MuxedAddress</span>
                , ensuring zero panics even on untrusted cross-chain payloads.
              </p>
            </section>

            {/* 4. Escrow Splits */}
            <section id="splits" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                4. Dual-Rail Settlement &amp; Unstoppable Escrow Splits
              </h2>
              <p>
                MuxPay supports both <strong>Rail A</strong> (atomic checkout
                via{" "}
                <span className="font-mono-code text-[13px]">settle_muxed</span>{" "}
                with optional merchant{" "}
                <span className="font-mono-code text-[12.5px]">?amount=&amp;asset=&amp;return_url=</span>{" "}
                params) and <strong>Rail B</strong> (direct plain transfers to a{" "}
                <span className="font-mono-code text-[13px]">W…</span> address,
                verified live via Stellar CLI 30.0.1 and JS SDK 17.4.0, caught
                by our topic-filtered indexer and split on-chain by a dedicated
                non-owner reconciler under strict solvency and replay guards).
                Every indexed deposit or settlement also dispatches HMAC-SHA256
                signed webhooks protected by owner SEP-53 registration,
                per-endpoint{" "}
                <span className="font-mono-code text-[12.5px]">whsec_…</span>{" "}
                secrets, and resolved-IP SSRF validation.
              </p>
              <p>
                During payout distribution, each recipient leg is paid via{" "}
                <span className="font-mono-code text-[13px]">
                  token.try_transfer
                </span>
                . If any recipient lacks a trustline or is frozen by a regulated
                asset issuer, their exact share is automatically credited to{" "}
                <span className="font-mono-code text-[13px]">
                  ClaimableSplit
                </span>{" "}
                escrow so the merchant&apos;s customer checkout completes
                uninterrupted.
              </p>
            </section>

            {/* 5. Oracles + CCTP */}
            <section id="oracles-cctp" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                5. Multi-Oracle Rate Protection &amp; Circle CCTP V2
              </h2>
              <p>
                <strong className="text-[var(--text-primary)]">
                  OracleGuard:
                </strong>{" "}
                Combines <strong>Reflector SEP-40</strong> (14-decimal seconds)
                and <strong>RedStone Multi-Feed</strong> (8-decimal{" "}
                <span className="font-mono-code text-[12.5px]">U256</span>{" "}
                milliseconds normalized to seconds) into 18-decimal medians.
                Bidirectional freshness rejects both stale and future-dated
                quotes, and a{" "}
                <span className="font-num font-medium">5.00%</span> deviation
                circuit breaker halts settlement automatically if feeds diverge.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">
                  Circle CCTP V2 (Domain 27 — Prepared &amp; Unit-Tested):
                </strong>{" "}
                <span className="font-mono-code text-[13px]">
                  MuxPayCctpAdapter
                </span>{" "}
                is deployed on Stellar Testnet and unit-tested + fuzzed against
                canonical 79-byte{" "}
                <span className="font-mono-code text-[13px]">MUXPAY01</span>{" "}
                routing hooks at verified{" "}
                <span className="font-mono-code text-[13px]">
                  BurnMessageV2
                </span>{" "}
                offset <span className="font-num font-medium">376</span>, ready
                to mint native Stellar USDC via Circle&apos;s{" "}
                <span className="font-mono-code text-[13px]">
                  MessageTransmitter
                </span>{" "}
                and trigger the merchant split in a single Stellar transaction
                once an EVM burn is funded (no live EVM burn executed in this
                Testnet demo).
              </p>
            </section>

            {/* 6. Fleet Upgrades & ML-DSA-65 */}
            <section id="upgrades-pq" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                6. Atomic Fleet Upgrades &amp; Post-Quantum Custody
              </h2>
              <p>
                Using Protocol 28 <strong>CAP-85 Shared Executables</strong>,{" "}
                <span className="font-mono-code text-[13px]">
                  MuxPayFactory
                </span>{" "}
                upgrades every deployed merchant treasury simultaneously in one
                transaction. Because every storage struct uses named maps,{" "}
                <strong>CAP-86 Sparse Maps</strong> automatically unpack legacy
                v1 invoices under v2 with zero migration scripts.
              </p>
              <p>
                On v2, merchants can lock split-rule mutations behind{" "}
                <strong>CAP-87 NIST FIPS 204 ML-DSA-65</strong> post-quantum
                signatures (1,952-byte public keys, 3,309-byte signatures,
                mandatory domain-separation context{" "}
                <span className="font-mono-code text-[13px]">
                  &quot;MUXPAY_PQ_V2&quot;
                </span>
                , and monotonic anti-replay nonces) verified natively inside
                Stellar Core.
              </p>
            </section>

            {/* 7. Business Model */}
            <section id="economics" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                7. Business Model &amp; Sustainability
              </h2>
              <p>
                MuxPay keeps its open-source Stellar smart contracts at{" "}
                <strong className="font-num text-[var(--text-primary)]">
                  0% protocol fee
                </strong>{" "}
                so adoption is completely frictionless and non-custodial.
                Sustainable revenue comes from two practical infrastructure
                services merchants actively pay for:
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                  <div className="font-num text-[12px] font-semibold text-[var(--accent)]">
                    $0.25 + 0.10% per relayed checkout
                  </div>
                  <div className="mt-1 text-[15px] font-semibold text-[var(--text-primary)]">
                    Cross-Chain &amp; Gasless Relaying
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed">
                    Guaranteed 1-click Base/Ethereum USDC arrival via Circle
                    CCTP and fee-sponsored checkouts for payers who hold zero
                    XLM — still over 95% cheaper than traditional cards.
                  </p>
                </div>
                <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                  <div className="font-num text-[12px] font-semibold text-[var(--accent)]">
                    $0 Starter → $49–$149 / month
                  </div>
                  <div className="mt-1 text-[15px] font-semibold text-[var(--text-primary)]">
                    MuxPay Cloud Operations Suite
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed">
                    24/7 Rail B direct-deposit auto-reconciliation, reliable
                    webhook queues, branded checkout pages, team access roles,
                    and CSV/QuickBooks accounting exports.
                  </p>
                </div>
              </div>
            </section>

            {/* 8. Live Testnet Proofs */}
            <section id="proofs" className="scroll-mt-24 space-y-4">
              <h2 className="font-editorial text-[34px] leading-tight text-[var(--text-primary)]">
                8. Independently Verifiable Testnet Proofs
              </h2>
              <p>
                Every mechanism described in this paper is deployed and
                independently verifiable today on Stellar Protocol 30 Testnet:
              </p>
              <div className="space-y-2">
                {VERIFIED_TESTNET_TXS.map((tx) => (
                  <a
                    key={tx.id}
                    href={stellarExpertTxUrl(tx.hash)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-col justify-between gap-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-[13px] hover:border-[var(--border-strong)] sm:flex-row sm:items-center"
                  >
                    <span className="font-medium text-[var(--text-primary)]">
                      {tx.label}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono-code text-[11.5px] text-[var(--accent)]">
                      <span>{tx.hash.slice(0, 12)}…</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </a>
                ))}
              </div>
              <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-[13px]">
                <div className="font-semibold text-[var(--text-primary)]">
                  Security Fuzzing &amp; Reproducible Build Proof
                </div>
                <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
                  All 4 <span className="font-mono-code text-[12px]">cargo-fuzz</span>{" "}
                  targets completed{" "}
                  <strong className="font-num text-[var(--text-primary)]">
                    8,156,205
                  </strong>{" "}
                  executions (60s each) with{" "}
                  <strong className="text-[var(--text-primary)]">0 crashes</strong>{" "}
                  (<span className="font-num">4,990,139</span> StrKey ·{" "}
                  <span className="font-num">2,825,777</span> CCTP parser ·{" "}
                  <span className="font-num">176,595</span> oracle math ·{" "}
                  <span className="font-num">163,694</span> split math). Cross-machine
                  reproducible Wasm hash verified across Oracle Linux and WSL (
                  <span className="font-mono-code text-[11.5px]">922c58f7…</span>).
                </p>
              </div>

              <div className="flex flex-wrap gap-3 pt-2 text-[12.5px]">
                <a
                  href={stellarExpertContractUrl(MUXPAY_CONFIG.factoryId)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                >
                  <span>Inspect MuxPayFactory</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <a
                  href={stellarExpertContractUrl(MUXPAY_CONFIG.oracleGuardId)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                >
                  <span>Inspect OracleGuard</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <a
                  href={stellarExpertContractUrl(MUXPAY_CONFIG.cctpAdapterId)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                >
                  <span>Inspect CCTP Adapter</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                <div>
                  <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                    Try MuxPay live on Stellar Protocol 30 Testnet
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Claim free Testnet XLM inside the Dashboard and execute a
                    real memo-free 3-way split in 60 seconds.
                  </p>
                </div>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
                >
                  <span>Launch Dashboard</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>
          </article>
        </div>
      </main>

      <Footer />
    </div>
  );
}
