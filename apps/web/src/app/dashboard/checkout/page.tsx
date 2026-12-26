"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Code2, Copy, Globe } from "lucide-react";
import {
  EVM_CCTP_DOMAINS,
  buildCctpHookDataHex,
  inspectVirtualAddress,
  stellarContractToBytes32,
} from "@trellis/sdk";
import { TRELLIS_CONFIG } from "@/lib/contracts";
import { useToast } from "@/components/ToastContext";

export default function DashboardCheckoutLinksPage() {
  const { notify } = useToast();
  const [wAddress, setWAddress] = useState<string>(
    TRELLIS_CONFIG.demoPayableVirtualAccount
  );
  const [embedAmount, setEmbedAmount] = useState("5");
  const [embedAsset, setEmbedAsset] = useState<"XLM" | "USDC">("XLM");
  const [network, setNetwork] = useState<"baseSepolia" | "ethereumSepolia">(
    "baseSepolia"
  );
  const [copied, setCopied] = useState<string | null>(null);
  const [originDisplay, setOriginDisplay] = useState("https://trellispay.vercel.app");

  useEffect(() => {
    setOriginDisplay(window.location.origin);
  }, []);

  const inspection = useMemo(() => {
    try {
      const data = inspectVirtualAddress(wAddress.trim());
      const hookHex = buildCctpHookDataHex(data.wAddress);
      return { ok: true as const, data, hookHex };
    } catch {
      return { ok: false as const };
    }
  }, [wAddress]);

  const receiverBytes32 = useMemo(
    () => stellarContractToBytes32(TRELLIS_CONFIG.cctpAdapterId),
    []
  );

  const embedSnippet = useMemo(() => {
    if (!inspection.ok) return "";
    return `<script src="${originDisplay}/embed.js" data-w-address="${inspection.data.wAddress}" data-amount="${embedAmount || "5"}" data-asset="${embedAsset}" data-label="Pay ${embedAmount || "5"} ${embedAsset} with Trellis"></script>`;
  }, [inspection, embedAmount, embedAsset, originDisplay]);

  const copy = async (id: string, val: string, title: string) => {
    await navigator.clipboard.writeText(val);
    setCopied(id);
    notify({ kind: "success", title });
    setTimeout(() => setCopied(null), 1600);
  };

  const selectedEvm = EVM_CCTP_DOMAINS[network];

  return (
    <div className="space-y-6">
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
              Shareable Payment Links &amp; 1-Line Embed Button
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Paste any Trellis virtual deposit address to generate a
              distraction-free checkout link, a 1-line{" "}
              <span className="font-mono-code text-[12px]">&lt;script&gt;</span>{" "}
              overlay button, and cross-chain Ethereum/Base USDC bridge
              parameters.
            </p>
          </div>
          <Link
            href="/demo-store"
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-[12.5px] font-medium hover:border-[var(--accent)]"
          >
            <span>Try Live Demo Store</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--accent)]" />
          </Link>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-8">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Virtual Deposit Address
            </label>
            <input
              type="text"
              value={wAddress}
              onChange={(e) => setWAddress(e.target.value)}
              className="w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-[12px]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Amount
            </label>
            <input
              type="number"
              min="0.1"
              step="0.5"
              value={embedAmount}
              onChange={(e) => setEmbedAmount(e.target.value)}
              className="font-num w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[13px]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Asset
            </label>
            <select
              value={embedAsset}
              onChange={(e) => setEmbedAsset(e.target.value as "XLM" | "USDC")}
              className="w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[13px]"
            >
              <option value="XLM">XLM</option>
              <option value="USDC">USDC</option>
            </select>
          </div>
        </div>

        {inspection.ok ? (
          <div className="mt-5 space-y-4">
            <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[var(--text-muted)]">
                  Customer Checkout URL
                </div>
                <div className="mt-0.5 truncate font-mono-code text-[12px] text-[var(--text-primary)]">
                  /pay/{inspection.data.wAddress}?amount={embedAmount}&amp;asset={embedAsset}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void copy(
                      "link",
                      `${window.location.origin}/pay/${inspection.data.wAddress}?amount=${encodeURIComponent(embedAmount)}&asset=${embedAsset}`,
                      "Checkout link copied"
                    )
                  }
                  className="flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-3.5 py-2 text-[12px] font-medium"
                >
                  {copied === "link" ? (
                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy Link</span>
                </button>
                <Link
                  href={`/pay/${inspection.data.wAddress}?amount=${encodeURIComponent(embedAmount)}&asset=${embedAsset}`}
                  className="flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[12px] font-medium text-[var(--cta-text)]"
                >
                  <span>Open Checkout</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* 1-Line Drop-In Embed Snippet */}
            <div className="overflow-hidden rounded-[12px] border border-[#2b2822] bg-[#171612] text-[#f4f0e6]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b2822] px-4 py-2.5">
                <div className="flex items-center gap-2 font-mono-code text-[11.5px] text-[#b5aea0]">
                  <Code2 className="h-3.5 w-3.5 text-[#f2bc85]" />
                  <span>1-Line Drop-In Checkout Button (Modal + postMessage)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copy("embed", embedSnippet, "Embed script copied")
                  }
                  className="inline-flex items-center gap-1.5 text-[12px] text-[#f2bc85] hover:opacity-85"
                >
                  {copied === "embed" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copied === "embed" ? "Copied" : "Copy Script"}</span>
                </button>
              </div>
              <pre className="overflow-x-auto p-4 font-mono-code text-[11.5px] leading-relaxed text-[#e8e1d5]">
                <code>{embedSnippet}</code>
              </pre>
            </div>

            {/* Cross-Chain USDC Bridge Config */}
            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[14px] font-semibold">
                  <Globe className="h-4 w-4 text-[var(--accent)]" />
                  <span>Cross-Chain USDC (Circle CCTP)</span>
                </div>
                <div className="flex gap-2">
                  {(["baseSepolia", "ethereumSepolia"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setNetwork(k)}
                      className={`rounded-full border px-3 py-1 text-[12px] font-medium ${
                        network === k
                          ? "border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent)]"
                          : "border-[var(--border-hairline)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {EVM_CCTP_DOMAINS[k].name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 space-y-2.5 font-mono-code text-[11px]">
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                  <div className="text-[var(--text-muted)]">
                    Source Messenger ({selectedEvm.name} · Domain{" "}
                    {selectedEvm.domain} → Stellar Domain 27)
                  </div>
                  <div className="mt-1 break-all text-[var(--text-primary)]">
                    {selectedEvm.tokenMessengerV2}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span>Destination Receiver (bytes32)</span>
                    <button
                      type="button"
                      onClick={() =>
                        void copy("rx", receiverBytes32, "Receiver bytes32 copied")
                      }
                      className="text-[var(--accent)]"
                    >
                      Copy
                    </button>
                  </div>
                  <div className="mt-1 break-all text-[var(--text-primary)]">
                    {receiverBytes32}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[#2b2822] bg-[#171612] p-3 text-[#f4f0e6]">
                  <div className="flex items-center justify-between text-[#9e978b]">
                    <span>Cross-Chain Routing Hook (79 bytes)</span>
                    <button
                      type="button"
                      onClick={() =>
                        void copy("hook", inspection.hookHex, "Hook payload copied")
                      }
                      className="text-[#f2bc85]"
                    >
                      Copy Hex
                    </button>
                  </div>
                  <div className="mt-1 break-all text-[#f2bc85]">
                    {inspection.hookHex}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-[12px] border border-[#c93b2b]/40 bg-[#c93b2b]/10 p-4 text-[13px] text-[#c93b2b]">
            That does not look like a valid Trellis deposit address. Generate one
            first in Virtual Accounts.
          </div>
        )}
      </div>
    </div>
  );
}
