"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Globe,
  Layers,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
  Wallet,
} from "lucide-react";
import {
  EVM_CCTP_DOMAINS,
  MuxKind,
  buildCctpHookDataHex,
  inspectVirtualAddress,
  stellarContractToBytes32,
} from "@trellis/sdk";
import {
  TRELLIS_CONFIG,
  fetchLiveOraclePairs,
  shortAddr,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  type LiveOraclePairRow,
} from "@/lib/contracts";
import { decimalToStroops, txSettleMuxed } from "@/lib/tx";
import { translateError } from "@/lib/errors";
import { TrellisMark } from "@/components/TrellisMark";
import { useTheme } from "@/components/ThemeProvider";
import { useWallet } from "@/components/WalletContext";
import { WalletModal } from "@/components/WalletModal";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/ToastContext";

const KIND_LABELS: Record<MuxKind, string> = {
  [MuxKind.Invoice]: "One-Time Invoice",
  [MuxKind.VirtualAccount]: "Customer Deposit Account",
  [MuxKind.EscrowBucket]: "Escrow Account",
  [MuxKind.CctpRoute]: "Cross-Chain USDC Route",
};

interface Props {
  initialWAddress?: string;
}

interface ReceiptState {
  hash: string;
  ledger: number;
  paidDisplay: string;
  escrowedLegs: number;
}

export function CheckoutWorkbench({ initialWAddress }: Props) {
  const { theme, setTheme, toggleTheme } = useTheme();
  const { address, signTransaction } = useWallet();
  const { notify } = useToast();

  // Default to the open reusable Virtual Account (#1001) so ANY user can submit a live Testnet split immediately!
  const [wAddress, setWAddress] = useState(
    initialWAddress || TRELLIS_CONFIG.demoPayableVirtualAccount
  );

  useEffect(() => {
    if (initialWAddress) {
      setWAddress(initialWAddress);
    }
  }, [initialWAddress]);
  const [tab, setTab] = useState<"stellar" | "cctp">("stellar");
  const [amountInput, setAmountInput] = useState("5");
  const [payAsset, setPayAsset] = useState<"XLM" | "USDC">("XLM");
  const [returnUrl, setReturnUrl] = useState<string | null>(null);
  const [isEmbedded, setIsEmbedded] = useState(false);
  const [parentOrigin, setParentOrigin] = useState<string | null>(null);
  const [itemLabel, setItemLabel] = useState<string | null>(null);
  const [evmSource, setEvmSource] = useState<"baseSepolia" | "ethereumSepolia">(
    "baseSepolia"
  );
  const [oracles, setOracles] = useState<LiveOraclePairRow[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [payConfirmOpen, setPayConfirmOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [txStage, setTxStage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptState | null>(null);

  useEffect(() => {
    void fetchLiveOraclePairs()
      .then(setOracles)
      .catch(() => {});
  }, []);

  // Support merchant checkout query params: ?amount=25&asset=USDC&return_url=https://mystore.com/thanks&embed=1
  useEffect(() => {
    try {
      const qs = new URLSearchParams(window.location.search);
      const qAmount = qs.get("amount")?.trim();
      if (qAmount && /^\d+(\.\d{1,7})?$/.test(qAmount) && Number(qAmount) > 0) {
        setAmountInput(qAmount);
      }
      const qAsset = qs.get("asset")?.trim().toUpperCase();
      if (qAsset === "USDC" || qAsset === "XLM") {
        setPayAsset(qAsset);
      }
      const qEmbed = qs.get("embed")?.trim();
      if (qEmbed === "1" || qEmbed === "true") {
        setIsEmbedded(true);
      }
      const qTheme = qs.get("theme")?.trim().toLowerCase();
      if (qTheme === "dark" || qTheme === "light") {
        setTheme(qTheme);
      }
      const qItem = qs.get("item")?.trim();
      if (qItem && qItem.length <= 80) {
        setItemLabel(qItem);
      }
      const qParent = qs.get("parent_origin")?.trim();
      if (qParent) {
        const parsedParent = new URL(qParent);
        const isSafeHttps = parsedParent.protocol === "https:";
        const isLocalHttp =
          parsedParent.protocol === "http:" &&
          (parsedParent.hostname === "localhost" ||
            parsedParent.hostname === "127.0.0.1");
        if (isSafeHttps || isLocalHttp) {
          setParentOrigin(parsedParent.origin);
        }
      }
      const qReturn = qs.get("return_url")?.trim();
      if (qReturn) {
        const parsed = new URL(qReturn);
        const isSafeHttps = parsed.protocol === "https:";
        const isLocalHttp =
          parsed.protocol === "http:" &&
          (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
        if (isSafeHttps || isLocalHttp) {
          setReturnUrl(parsed.toString());
        }
      }
    } catch {
      // Ignore malformed query parameters
    }
  }, [setTheme]);

  const postToParent = (type: string, data?: Record<string, unknown>) => {
    if (typeof window === "undefined" || window.parent === window) return;
    const targetOrigin = parentOrigin || window.location.origin;
    try {
      window.parent.postMessage(
        {
          source: "trellis-checkout",
          type,
          data: data ?? {},
        },
        targetOrigin
      );
    } catch {
      // Ignore cross-origin postMessage restrictions if parent navigated away
    }
  };

  const decoded = useMemo(() => {
    try {
      return { ok: true as const, data: inspectVirtualAddress(wAddress.trim()) };
    } catch {
      return {
        ok: false as const,
        error:
          "This payment address is not valid. Check that you copied the full Trellis address.",
      };
    }
  }, [wAddress]);

  const hookHex = useMemo(() => {
    if (!decoded.ok) return null;
    try {
      return buildCctpHookDataHex(decoded.data.wAddress);
    } catch {
      return null;
    }
  }, [decoded]);

  const adapterBytes32 = useMemo(
    () => stellarContractToBytes32(TRELLIS_CONFIG.cctpAdapterId),
    []
  );

  const xlmPair = oracles.find((o) => o.pairId === "XLM_USD");
  const parsedAmount = Number(amountInput) || 0;
  const approxUsd =
    payAsset === "USDC"
      ? parsedAmount
      : xlmPair?.medianUsd && parsedAmount > 0
        ? parsedAmount * xlmPair.medianUsd
        : null;

  const copy = async (key: string, val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      notify({
        kind: "success",
        title: `${label} copied`,
        message: "Ready to paste into your wallet.",
      });
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      notify({
        kind: "error",
        title: "Copy failed",
        message: "Select the text manually to copy it.",
      });
    }
  };

  const handleOpenPayConfirm = () => {
    if (!decoded.ok) {
      notify({
        kind: "error",
        title: "Invalid payment link",
        message: decoded.error,
      });
      return;
    }
    try {
      decimalToStroops(amountInput, 7);
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
      return;
    }
    if (!address) {
      setWalletModalOpen(true);
      notify({
        kind: "info",
        title: "Connect a Stellar wallet",
        message: "Connect your wallet to sign and send this live Testnet payment.",
      });
      return;
    }
    setReceipt(null);
    setPayConfirmOpen(true);
  };

  const handleExecuteLivePayment = async () => {
    if (!address || !decoded.ok) return;
    setSubmitting(true);
    setTxStage("Preparing transaction…");
    try {
      const stroops = decimalToStroops(amountInput, 7);
      const assetSacId =
        payAsset === "USDC" ? TRELLIS_CONFIG.usdcSacId : TRELLIS_CONFIG.xlmSacId;

      const res = await txSettleMuxed({
        payerAddress: address,
        wAddress: decoded.data.wAddress,
        payAssetSacId: assetSacId,
        maxAmountStroops: stroops,
        signTransaction,
        onStatus: setTxStage,
      });

      const paidDisplay = `${parsedAmount.toFixed(2)} ${payAsset}`;
      const escrowedLegs = Number(res.returnValue?.escrowed_legs ?? 0);
      setReceipt({
        hash: res.hash,
        ledger: res.ledger,
        paidDisplay,
        escrowedLegs,
      });
      postToParent("trellis:payment.settled", {
        txHash: res.hash,
        ledger: res.ledger,
        amount: parsedAmount.toFixed(2),
        asset: payAsset,
        paidDisplay,
        wAddress: decoded.data.wAddress,
        entityId: decoded.data.muxId.entityId.toString(),
        splitRuleId: decoded.data.muxId.splitRuleId,
        escrowedLegs,
        explorerUrl: stellarExpertTxUrl(res.hash),
      });
      notify({
        kind: "success",
        title: "Payment settled & split on Stellar!",
        message: `${paidDisplay} confirmed in ledger #${res.ledger}.`,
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

  const selectedEvm = EVM_CCTP_DOMAINS[evmSource];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Minimal Distraction-Free Checkout Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[960px] items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
          <div className="flex items-center gap-3">
            {isEmbedded ? (
              <a
                href={`/pay/${encodeURIComponent(wAddress)}?amount=${encodeURIComponent(amountInput)}&asset=${encodeURIComponent(payAsset)}${itemLabel ? `&item=${encodeURIComponent(itemLabel)}` : ""}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                title="Open checkout in a full browser tab"
              >
                <span>Open full tab</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            ) : (
              <>
                <Link
                  href="/"
                  className="flex items-center gap-2 text-[var(--text-primary)]"
                >
                  <TrellisMark className="h-[19px] w-[22px]" />
                  <span className="text-[15px] font-semibold tracking-[-0.03em]">
                    Trellis
                  </span>
                </Link>
                <span className="hidden text-[var(--border-strong)] sm:inline">/</span>
                <Link
                  href="/dashboard"
                  className="hidden items-center gap-1 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:inline-flex"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Dashboard</span>
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              aria-label="Toggle light and dark theme"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-all duration-300 hover:border-[var(--border-strong)] active:scale-90"
            >
              {theme === "light" ? (
                <Moon className="h-4 w-4 transition-transform duration-300" />
              ) : (
                <Sun className="h-4 w-4 transition-transform duration-300" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] font-medium transition-opacity hover:opacity-90 sm:px-4 sm:text-[13px] ${
                address
                  ? "border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono-code text-[12px]"
                  : "bg-[var(--cta-bg)] text-[var(--cta-text)]"
              }`}
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>{address ? shortAddr(address, 4, 4) : "Connect Wallet"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Checkout Body */}
      <main className={`mx-auto max-w-[960px] px-4 sm:px-6 ${isEmbedded ? "py-5 sm:py-6" : "py-8 sm:py-12"}`}>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              {itemLabel ? `Checkout · ${itemLabel}` : "Hosted Checkout · No Memo Needed"}
            </p>
            <h1 className={`font-editorial mt-1 leading-[1.06] ${isEmbedded ? "text-[28px] sm:text-[34px]" : "text-[34px] sm:text-[44px]"}`}>
              {decoded.ok ? (
                <>
                  Pay Account{" "}
                  <span className="italic text-[var(--accent)]">
                    #{decoded.data.muxId.entityId.toString()}
                  </span>
                </>
              ) : (
                "Trellis Checkout"
              )}
            </h1>
          </div>

          {!isEmbedded && (
            <button
              type="button"
              onClick={() => setEditingAddress((v) => !v)}
              className="text-[12.5px] font-medium text-[var(--accent)] hover:underline"
            >
              {editingAddress ? "Hide address input" : "Use another deposit address"}
            </button>
          )}
        </div>

        {/* Optional Address Editor */}
        {editingAddress && (
          <div className="mb-6 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Trellis Virtual Payment Address
            </label>
            <input
              type="text"
              value={wAddress}
              onChange={(e) => setWAddress(e.target.value)}
              className="w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-[12px] focus:border-[var(--border-strong)] focus:outline-none"
            />
            {!decoded.ok && (
              <p className="mt-2 text-[12.5px] text-[#c93b2b]">
                {decoded.error}
              </p>
            )}
          </div>
        )}

        {/* Payment Summary Banner */}
        {decoded.ok ? (
          <div className="mb-6 grid gap-3 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:grid-cols-3 sm:p-5">
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Payment Type
              </div>
              <div className="mt-1 text-[14px] font-semibold">
                {KIND_LABELS[decoded.data.muxId.kind]}
              </div>
              <div className="mt-0.5 font-mono-code text-[11px] text-[var(--text-muted)]">
                Treasury {shortAddr(decoded.data.contractId, 5, 4)}
                {decoded.data.contractId === TRELLIS_CONFIG.demoTreasuryId
                  ? " (Demo)"
                  : ""}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Automatic Routing
              </div>
              <div className="mt-1 text-[14px] font-semibold text-[var(--accent)]">
                Split Rule #{decoded.data.muxId.splitRuleId}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Deposit Address
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className="font-mono-code text-[12.5px]">
                  {shortAddr(decoded.data.wAddress, 8, 6)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void copy("addr", decoded.data.wAddress, "Payment address")
                  }
                  className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border-hairline)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--border-strong)]"
                >
                  {copiedKey === "addr" ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>Copy</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mb-6 rounded-[14px] border border-[#c93b2b]/40 bg-[var(--bg-surface)] p-5 text-[13px] text-[#c93b2b]">
            {decoded.error}
          </div>
        )}

        {/* Live Settled Banner (if just paid) */}
        {receipt && (
          <div className="mb-6 flex flex-col justify-between gap-3 rounded-[14px] border border-[var(--accent)] bg-[var(--accent-bg)] p-4 sm:flex-row sm:items-center sm:p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
              <div>
                <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                  Payment Settled &amp; Split ({receipt.paidDisplay})
                </div>
                <div className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                  Confirmed on Stellar Testnet Ledger #{receipt.ledger}
                  {receipt.escrowedLegs > 0
                    ? ` · ${receipt.escrowedLegs} recipient share parked safely in escrow`
                    : " · All split recipients paid instantly"}
                </div>
              </div>
            </div>
            <a
              href={stellarExpertTxUrl(receipt.hash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[12.5px] font-medium text-[var(--cta-text)] hover:opacity-90"
            >
              <span>View Live Receipt</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        {/* Payment Method Tabs */}
        <div className="mb-6 grid grid-cols-1 gap-2.5 sm:inline-flex">
          <button
            type="button"
            onClick={() => setTab("stellar")}
            className={`flex items-center justify-center gap-2 rounded-full border px-5 py-2.5 text-[13px] font-medium transition-colors ${
              tab === "stellar"
                ? "border-[var(--cta-bg)] bg-[var(--cta-bg)] text-[var(--cta-text)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Pay on Stellar (XLM or USDC)</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("cctp")}
            className={`flex items-center justify-center gap-2 rounded-full border px-5 py-2.5 text-[13px] font-medium transition-colors ${
              tab === "cctp"
                ? "border-[var(--cta-bg)] bg-[var(--cta-bg)] text-[var(--cta-text)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>Pay from Base or Ethereum (USDC)</span>
          </button>
        </div>

        {tab === "stellar" ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Pay Now Card */}
            <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 lg:col-span-7">
              <h2 className="text-[17px] font-semibold">
                Pay Live on Stellar Testnet
              </h2>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                Executes a real Stellar Protocol 30 settlement transaction and
                automatically splits the deposit across all configured
                recipients.
              </p>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Amount ({payAsset})
                  </label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.5"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="font-num w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[15px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Currency
                  </label>
                  <select
                    value={payAsset}
                    onChange={(e) =>
                      setPayAsset(e.target.value as "XLM" | "USDC")
                    }
                    className="w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px]"
                  >
                    <option value="XLM">XLM (Free Testnet XLM)</option>
                    <option value="USDC">USDC (Testnet USD)</option>
                  </select>
                </div>
              </div>

              <div className="mt-5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--text-secondary)]">
                  <span>Total to send</span>
                  <span className="font-num text-[20px] font-semibold text-[var(--text-primary)]">
                    {parsedAmount > 0 ? `${parsedAmount.toFixed(2)} ${payAsset}` : "—"}
                  </span>
                </div>
                {approxUsd !== null && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-[11.5px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        Approx. ${approxUsd.toFixed(2)} USD (2 live price sources)
                      </span>
                    </span>
                    {xlmPair?.deviationBps !== null &&
                      xlmPair?.deviationBps !== undefined && (
                        <span className="font-num font-medium text-[var(--accent)]">
                          Spread: {(xlmPair.deviationBps / 100).toFixed(2)}%
                        </span>
                      )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleOpenPayConfirm}
                className="mt-5 w-full rounded-full bg-[var(--cta-bg)] py-3 text-[14px] font-medium text-[var(--cta-text)] transition-opacity hover:opacity-90"
              >
                {address ? "Review & Pay Live" : "Connect Wallet to Pay"}
              </button>
            </div>

            {/* Direct Transfer Card (Rail B — Verified Live on Protocol 30 Testnet) */}
            <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 lg:col-span-5">
              <h3 className="text-[16px] font-semibold">
                Or Send Directly to This W… Address
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Send XLM or USDC straight to this muxed contract address from
                any Protocol 30-compatible wallet or tool (verified live with
                Stellar CLI 30.0.1 and JS SDK 17.4.0).{" "}
                <strong className="text-[var(--text-primary)]">
                  No memo is required
                </strong>
                —incoming deposits are attributed and split automatically.
              </p>

              <div className="mt-4 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>Unique Deposit Address</span>
                  <button
                    type="button"
                    onClick={() =>
                      void copy("direct", wAddress, "Deposit address")
                    }
                    className="inline-flex items-center gap-1 font-medium text-[var(--accent)]"
                  >
                    {copiedKey === "direct" ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>Copy</span>
                  </button>
                </div>
                <div className="mt-1.5 break-all font-mono-code text-[11.5px] text-[var(--text-primary)]">
                  {wAddress}
                </div>
              </div>

              <div className="mt-4 space-y-1.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3 text-[12px] text-[var(--text-secondary)]">
                <div className="font-medium text-[var(--text-primary)]">
                  Verified live Rail B proof (no checkout used)
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <a
                    href={stellarExpertTxUrl(
                      "c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff"
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono-code text-[11.5px] text-[var(--accent)] hover:underline"
                  >
                    <span>1. Direct W… Transfer</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                  <a
                    href={stellarExpertTxUrl(
                      "57250f59aa4906469a04b7c392d9989ba562557e4d9f0c5bace12281b8567e61"
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono-code text-[11.5px] text-[var(--accent)] hover:underline"
                  >
                    <span>2. Auto-Split Receipt</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[17px] font-semibold">
                Cross-Chain USDC via Circle CCTP V2
              </h2>
              <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                Prepared · Adapter Deployed &amp; Unit-Tested
              </span>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              The Trellis CCTP adapter is deployed on Stellar Testnet (Domain 27)
              and unit-tested against{" "}
              <span className="font-mono-code text-[12px]">BurnMessageV2</span>{" "}
              offset 376. Copy the live receiver and 79-byte{" "}
              <span className="font-mono-code text-[12px]">MUXPAY01</span>{" "}
              on-chain hookData below to trigger an EVM burn from Base Sepolia
              or Ethereum Sepolia (requires EVM testnet ETH + Circle testnet
              USDC).
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              {(["baseSepolia", "ethereumSepolia"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEvmSource(key)}
                  className={`rounded-full border px-4 py-2 text-[12.5px] font-medium ${
                    evmSource === key
                      ? "border-[var(--accent)] bg-[var(--accent-bg)] text-[var(--accent)]"
                      : "border-[var(--border-hairline)] text-[var(--text-secondary)]"
                  }`}
                >
                  {EVM_CCTP_DOMAINS[key].name}
                </button>
              ))}
            </div>

            <div className="mt-5 space-y-3">
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                  <span>Destination Receiver ({selectedEvm.name})</span>
                  <button
                    type="button"
                    onClick={() =>
                      void copy("b32", adapterBytes32, "Receiver bytes32")
                    }
                    className="inline-flex items-center gap-1 font-medium text-[var(--accent)]"
                  >
                    {copiedKey === "b32" ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>Copy</span>
                  </button>
                </div>
                <div className="mt-1 break-all font-mono-code text-[11.5px]">
                  {adapterBytes32}
                </div>
              </div>

              {hookHex && (
                <div className="rounded-[10px] border border-[#2b2822] bg-[#171612] p-4 text-[#f4f0e6]">
                  <div className="flex items-center justify-between text-[11.5px] text-[#9e978b]">
                    <span>Routing Attachment (79-byte hookData)</span>
                    <button
                      type="button"
                      onClick={() =>
                        void copy("hook", hookHex, "Routing attachment")
                      }
                      className="inline-flex items-center gap-1 text-[#f2bc85]"
                    >
                      {copiedKey === "hook" ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>Copy</span>
                    </button>
                  </div>
                  <div className="mt-2 break-all font-mono-code text-[11px] text-[#f2bc85]">
                    {hookHex}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Expandable Technical Details for Judges & Developers */}
        <details className="group mt-6 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[12.5px] font-medium text-[var(--text-secondary)]">
            <span>Under the hood (Protocol 30 &amp; CCTP contract addresses)</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-3 font-mono-code text-[11px] text-[var(--text-secondary)]">
            {decoded.ok && (
              <div className="break-all">
                Treasury Contract:{" "}
                <a
                  href={stellarExpertContractUrl(decoded.data.contractId)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--accent)] hover:underline"
                >
                  {decoded.data.contractId}
                </a>
              </div>
            )}
            <div className="break-all">
              CCTP Adapter (Domain 27):{" "}
              <a
                href={stellarExpertContractUrl(TRELLIS_CONFIG.cctpAdapterId)}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--accent)] hover:underline"
              >
                {TRELLIS_CONFIG.cctpAdapterId}
              </a>
            </div>
            <div className="break-all">
              EVM TokenMessengerV2 ({selectedEvm.name}):{" "}
              {selectedEvm.tokenMessengerV2}
            </div>
          </div>
        </details>
      </main>

      {/* Wallet Modal */}
      <WalletModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
      />

      {/* Live Payment Confirmation & Receipt Modal */}
      <Modal
        open={payConfirmOpen}
        onClose={() => {
          if (!submitting) setPayConfirmOpen(false);
        }}
        title={receipt ? "Payment Confirmed On-Chain" : "Confirm Live Payment"}
        description={
          receipt
            ? "Your payment has settled and automatically split across all recipients."
            : "Your Stellar wallet will ask you to approve this real Testnet settlement."
        }
      >
        {receipt ? (
          <div className="space-y-4">
            <div className="space-y-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[13px]">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Amount Sent</span>
                <span className="font-num font-semibold text-[var(--accent)]">
                  {receipt.paidDisplay}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Ledger</span>
                <span className="font-num font-medium">#{receipt.ledger}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-[var(--text-muted)]">Tx Hash</span>
                <span className="truncate font-mono-code text-[11.5px]">
                  {shortAddr(receipt.hash, 10, 8)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {returnUrl && (
                <a
                  href={(() => {
                    const u = new URL(returnUrl);
                    u.searchParams.set("tx_hash", receipt.hash);
                    u.searchParams.set("ledger", String(receipt.ledger));
                    u.searchParams.set("status", "settled");
                    return u.toString();
                  })()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2.5 text-[13px] font-medium text-[var(--cta-text)]"
                >
                  <span>Return to Merchant</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              )}
              <a
                href={stellarExpertTxUrl(receipt.hash)}
                target="_blank"
                rel="noreferrer"
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-[13px] font-medium ${
                  returnUrl
                    ? "border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                    : "bg-[var(--cta-bg)] text-[var(--cta-text)]"
                }`}
              >
                <span>Inspect on Stellar Expert</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => {
                  setPayConfirmOpen(false);
                  if (isEmbedded) {
                    postToParent("trellis:close", { txHash: receipt.hash });
                  }
                }}
                className="rounded-full border border-[var(--border-hairline)] px-5 py-2.5 text-[13px] font-medium"
              >
                {isEmbedded ? "Done & Return to Store" : "Close"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[13px]">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Amount</span>
                <span className="font-num font-semibold">
                  {parsedAmount.toFixed(2)} {payAsset}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">From Wallet</span>
                <span className="font-mono-code">
                  {address ? shortAddr(address, 6, 5) : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Destination</span>
                <span className="font-mono-code">
                  {shortAddr(wAddress, 6, 5)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Memo Needed</span>
                <span className="font-medium text-[var(--accent)]">None</span>
              </div>
            </div>

            {txStage && (
              <div className="flex items-center gap-2.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--accent-bg)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                <span>{txStage}</span>
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setPayConfirmOpen(false)}
                className="flex-1 rounded-full border border-[var(--border-hairline)] py-2.5 text-[13px] font-medium disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleExecuteLivePayment()}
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
                    <span>Confirm &amp; Pay</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
