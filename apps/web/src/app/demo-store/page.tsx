"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Layers,
  Moon,
  ShieldCheck,
  ShoppingBag,
  Split,
  Sun,
} from "lucide-react";
import { xdr } from "@stellar/stellar-sdk";
import { MuxKind, createVirtualAddress } from "@trellis/sdk";
import {
  TRELLIS_CONFIG,
  fetchLiveOraclePairs,
  shortAddr,
  simulateContractRead,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/contracts";
import { TrellisMark } from "@/components/TrellisMark";
import { useTheme } from "@/components/ThemeProvider";
import { useToast } from "@/components/ToastContext";

interface EmbedReceipt {
  txHash: string;
  ledger: number;
  amount: string;
  asset: string;
  paidDisplay?: string;
  wAddress: string;
  entityId: string;
  splitRuleId: number;
  escrowedLegs?: number;
  explorerUrl?: string;
}

declare global {
  interface Window {
    TrellisCheckout?: {
      open: (options: {
        wAddress: string;
        amount?: string;
        asset?: string;
        item?: string;
        origin?: string;
        theme?: "light" | "dark";
        onSuccess?: (receipt: EmbedReceipt) => void;
        onClose?: () => void;
      }) => void;
      close: () => void;
    };
  }
}

interface CatalogItem {
  orderId: bigint;
  sku: string;
  title: string;
  creator: string;
  description: string;
  priceXlm: string;
  priceUsdc: string;
  deliverable: string;
}

const CATALOG: CatalogItem[] = [
  {
    orderId: 2041n,
    sku: "ORD-2041",
    title: "Nordic Editorial Typeface Family",
    creator: "Studio Lindholm",
    description:
      "6 variable display & serif cuts tuned for financial reports, dashboards, and editorial print.",
    priceXlm: "3",
    priceUsdc: "5",
    deliverable: "OTF + WOFF2 commercial license",
  },
  {
    orderId: 2042n,
    sku: "ORD-2042",
    title: "Architectural Soundscapes Pack",
    creator: "Klangwerk Berlin",
    description:
      "48 royalty-free 24-bit ambient stems and subtle UI acoustics engineered for modern software.",
    priceXlm: "5",
    priceUsdc: "10",
    deliverable: "24-bit WAV stem archive",
  },
  {
    orderId: 2043n,
    sku: "ORD-2043",
    title: "Modular Prism Shader Suite",
    creator: "Helios Visuals",
    description:
      "GPU-accelerated refraction shaders, architectural lighting rigs, and metallic material presets.",
    priceXlm: "8",
    priceUsdc: "15",
    deliverable: "GLSL + Blender + Three.js bundle",
  },
];

interface LiveLeg {
  label: string;
  recipient: string;
  pct: number;
}

const FALLBACK_LEGS: LiveLeg[] = [
  {
    label: "Creator Payout",
    recipient: "GCNVTJKMJHX5AKLK7H4YLL6JTHJTCAKV6TJPGEW534VRUNSVQNQND26M",
    pct: 80,
  },
  {
    label: "Tax Reserve",
    recipient: "GANAG5NLBLKH4RPI5AUZC4S7MBCB6WU5UZODVXCIX7ZCXUER5C2DH355",
    pct: 15,
  },
  {
    label: "Marketplace Fee",
    recipient: "GAAHKXGCT3SCOVIHXUTBEYCR2HYE3YSHDSUCLVGVDFQIICYWLDVGIS4C",
    pct: 5,
  },
];

export default function DemoStorePage() {
  const { theme, toggleTheme } = useTheme();
  const { notify } = useToast();

  const [asset, setAsset] = useState<"XLM" | "USDC">("XLM");
  const [splitLegs, setSplitLegs] = useState<LiveLeg[]>(FALLBACK_LEGS);
  const [xlmUsd, setXlmUsd] = useState<number | null>(null);
  const [fulfilled, setFulfilled] = useState<Record<string, EmbedReceipt>>({});
  const [embedReady, setEmbedReady] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [originDisplay, setOriginDisplay] = useState("https://trellispay.vercel.app");

  useEffect(() => {
    setOriginDisplay(window.location.origin);
  }, []);

  // Derive unique zero-gas CAP-84 W... deposit addresses per catalog order
  const itemsWithAddresses = useMemo(
    () =>
      CATALOG.map((item) => {
        const derived = createVirtualAddress(
          TRELLIS_CONFIG.demoTreasuryId,
          MuxKind.VirtualAccount,
          1,
          item.orderId
        );
        return {
          ...item,
          wAddress: derived.wAddress,
        };
      }),
    []
  );

  // Fetch live on-chain Split Rule #1 legs & live XLM/USD rate from Stellar Testnet
  useEffect(() => {
    void simulateContractRead(TRELLIS_CONFIG.demoTreasuryId, "get_split_rule", [
      xdr.ScVal.scvU32(1),
    ])
      .then((res) => {
        const raw = res as { legs?: Array<{ recipient: string; bps: number }> } | null;
        if (raw?.legs && raw.legs.length > 0) {
          const labels = ["Creator Payout", "Tax Reserve", "Marketplace Fee"];
          setSplitLegs(
            raw.legs.map((leg, i) => ({
              label: labels[i] ?? `Recipient #${i + 1}`,
              recipient: String(leg.recipient),
              pct: Number((Number(leg.bps) / 100).toFixed(2)),
            }))
          );
        }
      })
      .catch(() => {});

    void fetchLiveOraclePairs()
      .then((pairs) => {
        const xlm = pairs.find((p) => p.pairId === "XLM_USD");
        if (xlm?.medianUsd) setXlmUsd(xlm.medianUsd);
      })
      .catch(() => {});
  }, []);

  // Listen for verified postMessage settlement events dispatched by /embed.js
  useEffect(() => {
    if (typeof window !== "undefined" && window.TrellisCheckout) {
      setEmbedReady(true);
    }

    const onSettled = (e: Event) => {
      const detail = (e as CustomEvent<EmbedReceipt>).detail;
      if (!detail || !detail.txHash || !detail.entityId) return;
      setFulfilled((prev) => ({
        ...prev,
        [detail.entityId]: detail,
      }));
      notify({
        kind: "success",
        title: `Order #${detail.entityId} fulfilled via postMessage!`,
        message: `${detail.amount} ${detail.asset} split on Stellar Ledger #${detail.ledger}.`,
      });
    };

    window.addEventListener("trellis:payment.settled", onSettled);
    return () => window.removeEventListener("trellis:payment.settled", onSettled);
  }, [notify]);

  const featured = itemsWithAddresses[0]!;

  const embedSnippet = `<!-- 1-Line Trellis Drop-In Checkout Button -->
<script
  src="${originDisplay}/embed.js"
  data-w-address="${featured.wAddress}"
  data-amount="${asset === "XLM" ? featured.priceXlm : featured.priceUsdc}"
  data-asset="${asset}"
  data-item="${featured.title}"
  data-label="Pay with Trellis"
></script>

<script>
  window.addEventListener("trellis:payment.settled", (e) => {
    const { txHash, ledger, entityId, amount, asset } = e.detail;
    unlockDownload(entityId, txHash, ledger);
  });
</script>`;

  const handleOpenCheckout = (item: (typeof itemsWithAddresses)[number]) => {
    const amount = asset === "XLM" ? item.priceXlm : item.priceUsdc;
    if (typeof window !== "undefined" && window.TrellisCheckout) {
      window.TrellisCheckout.open({
        wAddress: item.wAddress,
        amount,
        asset,
        item: `${item.sku} · ${item.title}`,
        origin: window.location.origin,
        theme,
      });
      return;
    }
    // Graceful fallback if embed.js is still loading
    window.open(
      `/pay/${encodeURIComponent(item.wAddress)}?amount=${encodeURIComponent(amount)}&asset=${asset}&item=${encodeURIComponent(item.title)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(embedSnippet);
    setCopiedCode(true);
    notify({
      kind: "success",
      title: "1-line embed snippet copied",
      message: "Paste into any HTML, React, or Next.js storefront.",
    });
    setTimeout(() => setCopiedCode(false), 1600);
  };

  const fulfilledList = Object.values(fulfilled);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Real 1-Line Trellis Embed Script */}
      <Script
        src="/embed.js"
        strategy="afterInteractive"
        onLoad={() => setEmbedReady(true)}
      />

      {/* Top Storefront Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back to Trellis</span>
              <span className="sm:hidden">Trellis</span>
            </Link>
            <span className="text-[var(--border-strong)]">/</span>
            <div className="flex items-center gap-2 truncate">
              <ShoppingBag className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate text-[14.5px] font-semibold tracking-[-0.02em]">
                Atelier Nord
              </span>
              <span className="hidden text-[12px] text-[var(--text-muted)] md:inline">
                Sample Marketplace
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              aria-label="Toggle light and dark theme"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-all hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {theme === "light" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>
            <Link
              href="/dashboard"
              className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] sm:px-4"
            >
              <span className="hidden sm:inline">Merchant Dashboard</span>
              <span className="sm:hidden">Dashboard</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-4 py-8 sm:px-6 sm:py-12">
        {/* Editorial Storefront Header */}
        <section className="flex flex-col justify-between gap-6 border-b border-[var(--border-hairline)] pb-8 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
              Interactive 1-Line Embed Demo · Stellar Protocol 30 Testnet
            </p>
            <h1 className="font-editorial mt-2 text-[38px] leading-[1.02] sm:text-[52px]">
              One click to pay.{" "}
              <span className="italic text-[var(--accent)]">
                Instant 3-way split.
              </span>
            </h1>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
              This sample digital marketplace runs on a single{" "}
              <span className="font-mono-code text-[12.5px] text-[var(--text-primary)]">
                &lt;script src=&quot;/embed.js&quot;&gt;
              </span>{" "}
              tag. Click any item below to open Trellis Hosted Checkout in an
              overlay modal, settle live on Stellar Testnet with zero memo, and
              watch instant{" "}
              <span className="font-mono-code text-[12.5px]">postMessage</span>{" "}
              order fulfillment right on this page.
            </p>
          </div>

          {/* Currency Switcher */}
          <div className="flex flex-col items-start gap-2 lg:items-end">
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Checkout Currency
            </span>
            <div className="inline-flex rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1">
              {(["XLM", "USDC"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setAsset(cur)}
                  className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors ${
                    asset === cur
                      ? "bg-[var(--cta-bg)] text-[var(--cta-text)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {cur === "XLM" ? "XLM (Free Friendbot)" : "USDC (Testnet)"}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Live On-Chain Split Rule Strip */}
        <section className="mt-6 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <Split className="h-4 w-4 text-[var(--accent)]" />
              <span>Live On-Chain Marketplace Split (Rule #1)</span>
            </div>
            <a
              href={stellarExpertContractUrl(TRELLIS_CONFIG.demoTreasuryId)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono-code text-[11.5px] text-[var(--accent)] hover:underline"
            >
              <span>Treasury {shortAddr(TRELLIS_CONFIG.demoTreasuryId, 6, 5)}</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
            {splitLegs.map((leg) => (
              <div
                key={leg.recipient + leg.label}
                className="flex items-center justify-between rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5"
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                    {leg.label}
                  </div>
                  <div className="font-mono-code text-[11px] text-[var(--text-muted)]">
                    {shortAddr(leg.recipient, 5, 4)}
                  </div>
                </div>
                <span className="font-num shrink-0 text-[15px] font-semibold text-[var(--accent)]">
                  {leg.pct}%
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Live postMessage Fulfillment Banner (appears as soon as any order settles) */}
        {fulfilledList.length > 0 && (
          <section className="mt-6 space-y-3">
            {fulfilledList.map((rec) => (
              <div
                key={rec.txHash}
                className="flex flex-col justify-between gap-3 rounded-[14px] border border-[var(--accent)] bg-[var(--accent-bg)] p-4 sm:flex-row sm:items-center sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                  <div>
                    <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                      Order #{rec.entityId} Unlocked via{" "}
                      <span className="font-mono-code text-[13px]">postMessage</span>{" "}
                      ({rec.amount} {rec.asset})
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                      Confirmed on Stellar Testnet Ledger #{rec.ledger} · Automatic{" "}
                      {splitLegs.map((l) => `${l.pct}%`).join(" / ")} split completed.
                    </div>
                  </div>
                </div>
                <a
                  href={rec.explorerUrl || stellarExpertTxUrl(rec.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[12.5px] font-medium text-[var(--cta-text)] hover:opacity-90"
                >
                  <span>Inspect Receipt</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            ))}
          </section>
        )}

        {/* 3-Card Digital Marketplace Catalog */}
        <section className="mt-8 grid gap-5 md:grid-cols-3">
          {itemsWithAddresses.map((item) => {
            const amount = asset === "XLM" ? item.priceXlm : item.priceUsdc;
            const amountNum = Number(amount);
            const approxUsd =
              asset === "USDC"
                ? amountNum
                : xlmUsd
                  ? amountNum * xlmUsd
                  : null;
            const orderReceipt = fulfilled[item.orderId.toString()];

            return (
              <div
                key={item.sku}
                className="flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--border-strong)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                    <span className="font-mono-code">{item.sku}</span>
                    <span>{item.creator}</span>
                  </div>

                  <h2 className="mt-2.5 text-[19px] font-semibold leading-snug tracking-[-0.02em] text-[var(--text-primary)]">
                    {item.title}
                  </h2>

                  <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                    {item.description}
                  </p>
                </div>

                <div className="mt-5">
                  {/* Price & Split Breakdown */}
                  <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-num text-[24px] font-semibold text-[var(--text-primary)]">
                        {amount} {asset}
                      </span>
                      {approxUsd !== null && (
                        <span className="font-num text-[12px] text-[var(--text-muted)]">
                          ~${approxUsd.toFixed(2)} USD
                        </span>
                      )}
                    </div>
                    <div className="mt-2 space-y-1 border-t border-[var(--border-hairline)] pt-2 text-[11.5px] text-[var(--text-secondary)]">
                      {splitLegs.map((leg) => (
                        <div
                          key={leg.label}
                          className="flex items-center justify-between"
                        >
                          <span>{leg.label}</span>
                          <span className="font-num font-medium text-[var(--text-primary)]">
                            {((amountNum * leg.pct) / 100).toFixed(2)} {asset} ({leg.pct}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3 w-3 text-[var(--accent)]" />
                      <span>Unique W… slot</span>
                    </span>
                    <span className="font-mono-code">
                      {shortAddr(item.wAddress, 6, 5)}
                    </span>
                  </div>

                  <div className="mt-4 space-y-2">
                  {orderReceipt ? (
                    <a
                      href={
                        orderReceipt.explorerUrl ||
                        stellarExpertTxUrl(orderReceipt.txHash)
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--accent)] bg-[var(--accent-bg)] py-2.5 text-[13px] font-medium text-[var(--accent)]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Paid · View Stellar Receipt</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleOpenCheckout(item)}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] py-2.5 text-[13.5px] font-medium text-[var(--cta-text)] transition-opacity hover:opacity-90"
                    >
                      <TrellisMark className="h-[14px] w-[16px]" />
                      <span>
                        Pay {amount} {asset} with Trellis
                      </span>
                    </button>
                  )}
                  <div className="truncate text-center text-[11.5px] text-[var(--text-muted)]">
                    {item.deliverable} · Zero memo
                  </div>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* How Merchants Embed This in 1 Line */}
        <section className="mt-10 grid gap-6 lg:grid-cols-12">
          <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 lg:col-span-5">
            <div className="flex items-center gap-2 text-[15px] font-semibold">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
              <span>How this storefront works</span>
            </div>
            <ul className="mt-4 space-y-3 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
              <li>
                <strong className="text-[var(--text-primary)]">
                  1. Zero-gas per-order addresses:
                </strong>{" "}
                Each product derives its own CAP-84{" "}
                <span className="font-mono-code text-[12px]">W…</span> address
                encoding Split Rule #1 and Order ID (#2041, #2042, #2043).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">
                  2. 1-line overlay modal:
                </strong>{" "}
                <span className="font-mono-code text-[12px]">/embed.js</span>{" "}
                ({embedReady ? "loaded" : "loading…"}) opens Hosted Checkout in
                a responsive iframe with strict origin verification.
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">
                  3. Instant merchant fulfillment:
                </strong>{" "}
                When the Stellar transaction confirms (~5s), Checkout sends a
                verified{" "}
                <span className="font-mono-code text-[12px]">
                  trellis:payment.settled
                </span>{" "}
                <span className="font-mono-code text-[12px]">postMessage</span>{" "}
                event back to unlock the download immediately.
              </li>
            </ul>
            <p className="mt-4 text-[12px] text-[var(--text-muted)]">
              Need free Testnet XLM first? Grab 10,000 test XLM in 1 click inside
              the{" "}
              <Link href="/dashboard" className="text-[var(--accent)] underline">
                Dashboard
              </Link>
              .
            </p>
          </div>

          <div className="min-w-0 overflow-hidden rounded-[14px] border border-[#2b2822] bg-[#171612] text-[#f4f0e6] lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b2822] px-4 py-3">
              <div className="flex items-center gap-2 font-mono-code text-[11.5px] text-[#b5aea0]">
                <Code2 className="h-3.5 w-3.5 text-[#f2bc85]" />
                <span>storefront.html (1-line drop-in embed)</span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySnippet()}
                className="inline-flex items-center gap-1.5 text-[12px] text-[#f2bc85] hover:opacity-85"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedCode ? "Copied" : "Copy Snippet"}</span>
              </button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono-code text-[11.5px] leading-relaxed text-[#e8e1d5] sm:p-5">
              <code>{embedSnippet}</code>
            </pre>
          </div>
        </section>
      </main>
    </div>
  );
}
