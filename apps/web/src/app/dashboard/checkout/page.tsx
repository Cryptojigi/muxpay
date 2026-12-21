"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, Globe } from "lucide-react";
import {
  EVM_CCTP_DOMAINS,
  buildCctpHookDataHex,
  inspectVirtualAddress,
  stellarContractToBytes32,
} from "@muxpay/sdk";
import { MUXPAY_CONFIG } from "@/lib/contracts";
import { useToast } from "@/components/ToastContext";

export default function DashboardCheckoutLinksPage() {
  const { notify } = useToast();
  const [wAddress, setWAddress] = useState<string>(
    MUXPAY_CONFIG.demoPayableVirtualAccount
  );
  const [network, setNetwork] = useState<"baseSepolia" | "ethereumSepolia">(
    "baseSepolia"
  );
  const [copied, setCopied] = useState<string | null>(null);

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
    () => stellarContractToBytes32(MUXPAY_CONFIG.cctpAdapterId),
    []
  );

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
        <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
          Shareable Payment &amp; Cross-Chain Links
        </h2>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          Paste any MuxPay virtual deposit address to generate a distraction-free
          checkout link (like a Stripe Payment Link) plus ready-to-use
          Ethereum/Base USDC bridge parameters.
        </p>

        <div className="mt-5">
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

        {inspection.ok ? (
          <div className="mt-5 space-y-4">
            <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[var(--text-muted)]">
                  Customer Checkout URL
                </div>
                <div className="mt-0.5 truncate font-mono-code text-[12px] text-[var(--text-primary)]">
                  /pay/{inspection.data.wAddress}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void copy(
                      "link",
                      `${window.location.origin}/pay/${inspection.data.wAddress}`,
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
                  href={`/pay/${inspection.data.wAddress}`}
                  className="flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[12px] font-medium text-[var(--cta-text)]"
                >
                  <span>Open Checkout</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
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
            That does not look like a valid MuxPay deposit address. Generate one
            first in Virtual Accounts.
          </div>
        )}
      </div>
    </div>
  );
}
