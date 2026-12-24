"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { MuxKind, createVirtualAddress } from "@trellis/sdk";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Split,
  Wallet,
} from "lucide-react";
import {
  TRELLIS_CONFIG,
  VERIFIED_TESTNET_TXS,
  fetchClaimableEscrow,
  fetchLiveLedgerTelemetry,
  fetchLiveOraclePairs,
  fetchLiveTreasuryPayments,
  fetchWalletBalances,
  shortAddr,
  stellarExpertTxUrl,
  type ClaimableEscrowBalances,
  type LiveLedgerTelemetry,
  type LiveOraclePairRow,
  type LivePaymentEvent,
  type WalletBalances,
} from "@/lib/contracts";
import { txClaimEscrowedSplit, txCreateTreasury } from "@/lib/tx";
import { translateError } from "@/lib/errors";
import { useToast } from "@/components/ToastContext";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";
import { WalletModal } from "@/components/WalletModal";
import { WalkthroughModal } from "@/components/WalkthroughModal";

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function DashboardOverviewPage() {
  const { notify } = useToast();
  const { address, fundFriendbot, signTransaction } = useWallet();
  const {
    activeTreasuryId,
    isOwner,
    config,
    rule1Legs,
    refreshTreasury,
    registerDeployedTreasury,
  } = useTreasury();

  const [ledger, setLedger] = useState<LiveLedgerTelemetry | null>(null);
  const [oracles, setOracles] = useState<LiveOraclePairRow[]>([]);
  const [balances, setBalances] = useState<WalletBalances | null>(null);
  const [escrow, setEscrow] = useState<ClaimableEscrowBalances>({
    xlm: 0,
    usdc: 0,
  });
  const [payments, setPayments] = useState<LivePaymentEvent[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const fetchSeqRef = useRef(0);

  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [funding, setFunding] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [claiming, setClaiming] = useState(false);

  const activePayableVirtualAccount = useMemo(() => {
    try {
      return createVirtualAddress(
        activeTreasuryId,
        MuxKind.VirtualAccount,
        1,
        1001n
      ).wAddress;
    } catch {
      return TRELLIS_CONFIG.demoPayableVirtualAccount;
    }
  }, [activeTreasuryId]);

  // Clear previous treasury's rows immediately on switch so stale data never bleeds across treasuries
  useEffect(() => {
    setPayments([]);
    setEscrow({ xlm: 0, usdc: 0 });
  }, [activeTreasuryId]);

  const loadAllLive = useCallback(
    async (showToast = false) => {
      const reqId = ++fetchSeqRef.current;
      const targetTreasury = activeTreasuryId;
      setLoadingFeed(true);
      try {
        const [led, pairs] = await Promise.all([
          fetchLiveLedgerTelemetry(),
          fetchLiveOraclePairs(),
        ]);
        if (reqId !== fetchSeqRef.current) return;
        setLedger(led);
        setOracles(pairs);

        const [evts, bal, esc] = await Promise.all([
          fetchLiveTreasuryPayments(targetTreasury, led.sequence).catch(
            () => []
          ),
          address
            ? fetchWalletBalances(address).catch(() => null)
            : Promise.resolve(null),
          address
            ? fetchClaimableEscrow(targetTreasury, address).catch(() => ({
                xlm: 0,
                usdc: 0,
              }))
            : Promise.resolve({ xlm: 0, usdc: 0 }),
        ]);

        if (reqId !== fetchSeqRef.current) return;

        setPayments(evts);
        setBalances(bal);
        setEscrow(esc);

        if (showToast) {
          notify({
            kind: "success",
            title: "Balances & payments refreshed",
            message: `Synced with Stellar Ledger #${led.sequence.toLocaleString()}.`,
          });
        }
      } catch {
        if (reqId !== fetchSeqRef.current) return;
        if (showToast) {
          notify({
            kind: "error",
            title: "Could not refresh live Stellar data",
            message: "Check your connection and try again.",
          });
        }
      } finally {
        if (reqId === fetchSeqRef.current) {
          setLoadingFeed(false);
        }
      }
    },
    [activeTreasuryId, address, notify]
  );

  useEffect(() => {
    void loadAllLive(false);
  }, [loadAllLive]);

  const handleFund = async () => {
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    setFunding(true);
    try {
      const msg = await fundFriendbot();
      notify({
        kind: "success",
        title: "Testnet XLM ready",
        message: msg,
      });
      await loadAllLive(false);
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setFunding(false);
    }
  };

  const handleDeploy = async () => {
    if (!address) {
      setWalletModalOpen(true);
      notify({
        kind: "info",
        title: "Connect your wallet first",
        message:
          "Connect Varial or MetaMask to deploy your own merchant treasury.",
      });
      return;
    }
    setDeploying(true);
    try {
      const res = await txCreateTreasury(address, signTransaction);
      if (res.returnValue && typeof res.returnValue === "string") {
        registerDeployedTreasury(res.returnValue);
      }
      notify({
        kind: "success",
        title: "Your personal treasury is live!",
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
      setDeploying(false);
    }
  };

  const handleClaimEscrow = async (asset: "XLM" | "USDC") => {
    if (!address) return;
    setClaiming(true);
    try {
      const sacId =
        asset === "USDC" ? TRELLIS_CONFIG.usdcSacId : TRELLIS_CONFIG.xlmSacId;
      const res = await txClaimEscrowedSplit(
        activeTreasuryId,
        address,
        sacId,
        signTransaction
      );
      notify({
        kind: "success",
        title: `Claimed escrowed ${asset}!`,
        message: `Transferred to your wallet in ledger #${res.ledger}.`,
      });
      await Promise.all([refreshTreasury(), loadAllLive(false)]);
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setClaiming(false);
    }
  };

  const xlm = oracles.find((o) => o.pairId === "XLM_USD");
  const usdc = oracles.find((o) => o.pairId === "USDC_USD");
  const totalLiveXlm = payments
    .filter((p) => p.assetCode === "XLM")
    .reduce((sum, p) => sum + p.grossAmount, 0);
  const totalLiveUsdc = payments
    .filter((p) => p.assetCode === "USDC")
    .reduce((sum, p) => sum + p.grossAmount, 0);
  const hasClaimable = escrow.xlm > 0 || escrow.usdc > 0;

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-editorial text-[32px] leading-tight text-[var(--text-primary)] sm:text-[38px]">
              {isOwner ? "Your Merchant Treasury" : "Treasury Workspace"}
            </h2>
            <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
              Active contract{" "}
              <span className="font-mono-code text-[12.5px] text-[var(--text-primary)]">
                {shortAddr(activeTreasuryId, 6, 5)}
              </span>{" "}
              · Non-custodial routing sends every split straight to your payout
              wallets.
            </p>
          </div>
          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => setWalkthroughOpen(true)}
              className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2.5 text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] sm:w-auto"
            >
              <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>1-Min Walkthrough</span>
            </button>
            <Link
              href={`/pay/${isOwner && rule1Legs ? activePayableVirtualAccount : TRELLIS_CONFIG.demoPayableVirtualAccount}`}
              className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 sm:w-auto"
            >
              <span>
                {isOwner && rule1Legs ? "Pay My Treasury" : "Try Live Checkout"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Live Merchant Balances & Escrow Strip */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* Operating Wallet Balance */}
        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Your Wallet Balance</span>
            </span>
            <button
              type="button"
              onClick={() => void loadAllLive(true)}
              disabled={loadingFeed}
              aria-label="Refresh balances"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingFeed ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          {address ? (
            <>
              <div className="font-num mt-2 text-[28px] font-semibold text-[var(--text-primary)]">
                {balances
                  ? `${balances.xlm.toLocaleString(undefined, { maximumFractionDigits: 2 })} XLM`
                  : "Loading…"}
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[12.5px] text-[var(--text-secondary)]">
                <span className="font-num">
                  USDC: {balances ? balances.usdc.toFixed(2) : "—"}
                </span>
                <span className="text-[11.5px] text-[var(--text-muted)]">
                  Splits arrive here directly
                </span>
              </div>
            </>
          ) : (
            <div className="mt-2">
              <div className="text-[15px] font-medium text-[var(--text-primary)]">
                Not connected
              </div>
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="mt-2 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
              >
                Connect wallet to view live balance →
              </button>
            </div>
          )}
        </div>

        {/* Recent Incoming Volume (Active Treasury) */}
        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-[12px] text-[var(--text-muted)]">
            Recent Incoming Volume (24h)
          </div>
          <div className="font-num mt-2 text-[28px] font-semibold text-[var(--accent)]">
            {totalLiveXlm > 0
              ? `${totalLiveXlm.toFixed(2)} XLM`
              : totalLiveUsdc > 0
                ? `${totalLiveUsdc.toFixed(2)} USDC`
                : "0.00 XLM"}
          </div>
          <div className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
            <span className="font-num font-medium text-[var(--text-primary)]">
              {config?.settlementSeq ?? payments.length}
            </span>{" "}
            total settlements on this treasury
            {totalLiveUsdc > 0 && totalLiveXlm > 0
              ? ` · +${totalLiveUsdc.toFixed(2)} USDC`
              : ""}
          </div>
        </div>

        {/* Claimable Escrow Reserve */}
        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-[12px] text-[var(--text-muted)]">
            Unclaimed Escrow Balance
          </div>
          <div className="font-num mt-2 text-[28px] font-semibold text-[var(--text-primary)]">
            {hasClaimable
              ? escrow.usdc > 0
                ? `${escrow.usdc.toFixed(2)} USDC`
                : `${escrow.xlm.toFixed(2)} XLM`
              : "0.00"}
          </div>
          {hasClaimable ? (
            <button
              type="button"
              disabled={claiming}
              onClick={() =>
                void handleClaimEscrow(escrow.usdc > 0 ? "USDC" : "XLM")
              }
              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-3.5 py-1 text-[12px] font-medium text-[var(--cta-text)]"
            >
              {claiming && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>Claim to Wallet</span>
            </button>
          ) : (
            <div className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
              All split payouts delivered directly · 0 held
            </div>
          )}
        </div>
      </div>

      {/* Live Incoming Payments Feed (Real Stellar RPC getEvents — Rail A + Rail B) */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">
              Live Incoming Payments
            </h3>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              Real-time Hosted Checkout and Direct{" "}
              <span className="font-mono-code text-[12px]">W…</span> transfer
              receipts for{" "}
              <span className="font-mono-code text-[12px] text-[var(--text-primary)]">
                {shortAddr(activeTreasuryId, 6, 5)}
              </span>{" "}
              (public Testnet RPC retains ~7 days).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={payments.length === 0}
              onClick={() => {
                const csvEscape = (v: unknown) => {
                  const s = String(v ?? "");
                  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                };
                const header = [
                  "timestamp_utc",
                  "ledger",
                  "source",
                  "status",
                  "account_type",
                  "account_id",
                  "split_rule_id",
                  "asset",
                  "amount",
                  "escrowed_legs",
                  "payer",
                  "deposit_tx_hash",
                  "split_tx_hash",
                  "explorer_url",
                ];
                const rows = payments.map((p) => [
                  p.closedAt,
                  p.ledger,
                  p.sourceLabel,
                  p.statusLabel,
                  p.kindLabel,
                  p.entityId,
                  p.splitRuleId,
                  p.assetCode,
                  p.grossAmount.toFixed(7),
                  p.escrowedLegs,
                  p.payer,
                  p.txHash,
                  p.splitTxHash ?? "",
                  stellarExpertTxUrl(p.splitTxHash || p.txHash),
                ]);
                const csv = [header, ...rows]
                  .map((r) => r.map(csvEscape).join(","))
                  .join("\r\n");
                const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `trellis-settlements-${shortAddr(activeTreasuryId, 5, 4).replace("…", "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                notify({
                  kind: "success",
                  title: "CSV exported",
                  message: `Downloaded ${payments.length} on-chain settlement row(s).`,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-[12.5px] font-medium hover:border-[var(--border-strong)] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              disabled={loadingFeed}
              onClick={() => void loadAllLive(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-[12.5px] font-medium hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingFeed ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {payments.length > 0 ? (
          <div className="mt-5 divide-y divide-[var(--border-hairline)]">
            {payments.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between gap-2.5 py-3.5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-bg)] text-[var(--accent)]">
                    <ArrowDownLeft className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
                      <span className="font-num text-[var(--accent)]">
                        +{p.grossAmount.toFixed(2)} {p.assetCode}
                      </span>
                      <span>
                        · {p.kindLabel} #{p.entityId}
                      </span>
                      <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        {p.sourceLabel}
                      </span>
                      <span className="text-[11.5px] font-medium text-[var(--accent)]">
                        {p.statusLabel}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
                      <span>
                        From{" "}
                        <span className="font-mono-code">
                          {shortAddr(p.payer, 5, 4)}
                        </span>
                      </span>
                      <span>·</span>
                      <span>Split Rule #{p.splitRuleId}</span>
                      <span>·</span>
                      <span>{formatShortTime(p.closedAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-3 pl-11 sm:pl-0">
                  <a
                    href={stellarExpertTxUrl(p.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
                  >
                    <span>{p.splitTxHash ? "Transfer Tx" : "Receipt"}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                  {p.splitTxHash && (
                    <a
                      href={stellarExpertTxUrl(p.splitTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
                    >
                      <span>Split Tx</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-[12px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
            <p className="text-[14px] font-medium text-[var(--text-primary)]">
              {loadingFeed
                ? "Checking Stellar Testnet for incoming payments…"
                : "No incoming payments recorded on this treasury in the last 24h yet."}
            </p>
            <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
              {isOwner
                ? "Create a Virtual Account for your treasury and pay it live to see it appear right here!"
                : "Send a test payment on Checkout and hit Refresh to watch it pop in live."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <Link
                href={
                  isOwner
                    ? "/dashboard/accounts"
                    : `/pay/${TRELLIS_CONFIG.demoPayableVirtualAccount}`
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[12.5px] font-medium text-[var(--cta-text)]"
              >
                <span>
                  {isOwner ? "Create Virtual Account" : "Send Test Payment"}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Try Live in 60 Seconds — Guided Quickstart */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div>
          <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
            Try Trellis Live in 60 Seconds
          </h3>
          <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
            Three simple steps to send a real memo-free payment or launch your
            own treasury on Stellar Testnet.
          </p>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {/* Step 1 */}
          <div className="flex flex-col justify-between rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div>
              <div className="flex items-center justify-between text-[12px] font-medium text-[var(--text-muted)]">
                <span>Step 1</span>
                {address && (
                  <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" />
                )}
              </div>
              <div className="mt-1.5 text-[14.5px] font-semibold">
                {address ? "Wallet Connected" : "Connect & Fund Wallet"}
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                {address
                  ? `Connected as ${shortAddr(address, 5, 4)}. Need more test XLM? Claim free funds in 1 click.`
                  : "Connect Varial or MetaMask and claim free Stellar Testnet XLM."}
              </p>
            </div>
            <button
              type="button"
              disabled={funding}
              onClick={() =>
                address ? void handleFund() : setWalletModalOpen(true)
              }
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50"
            >
              {funding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {address
                  ? funding
                    ? "Funding…"
                    : "Claim Free Testnet XLM"
                  : "Connect Stellar Wallet"}
              </span>
            </button>
          </div>

          {/* Step 2 */}
          <div className="flex flex-col justify-between rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div>
              <div className="text-[12px] font-medium text-[var(--text-muted)]">
                Step 2
              </div>
              <div className="mt-1.5 text-[14.5px] font-semibold">
                Send a Live 3-Way Split
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                Pay 5 Testnet XLM to Virtual Account #1001 with zero memo and
                watch it split{" "}
                {rule1Legs && rule1Legs.length > 0
                  ? rule1Legs
                      .map((l) => `${Number((l.bps / 100).toFixed(2))}%`)
                      .join(" / ")
                  : "80% / 15% / 5%"}{" "}
                instantly.
              </p>
            </div>
            <Link
              href={`/pay/${isOwner && rule1Legs ? activePayableVirtualAccount : TRELLIS_CONFIG.demoPayableVirtualAccount}`}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--cta-bg)] py-2 text-[12.5px] font-medium text-[var(--cta-text)] hover:opacity-90"
            >
              <span>
                {isOwner && rule1Legs
                  ? "Pay My Treasury (#1001)"
                  : "Open Payable Checkout"}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Step 3 */}
          <div className="flex flex-col justify-between rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div>
              <div className="flex items-center justify-between text-[12px] font-medium text-[var(--text-muted)]">
                <span>Step 3</span>
                {isOwner && (
                  <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" />
                )}
              </div>
              <div className="mt-1.5 text-[14.5px] font-semibold">
                {isOwner ? "Personal Treasury Active" : "Launch Your Own Treasury"}
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                {isOwner
                  ? "You own this contract! Customize split rules, accepted currencies, and Quantum-Safe locks."
                  : "Deploy your own isolated v2 merchant treasury in 1 click to edit splits and assets on-chain."}
              </p>
            </div>
            <button
              type="button"
              disabled={deploying}
              onClick={() => void handleDeploy()}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] py-2 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50"
            >
              {deploying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {deploying
                  ? "Deploying…"
                  : isOwner
                    ? "Deploy Another Treasury"
                    : "Deploy My Treasury (1 Click)"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Network & Market Rates Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-[12px] text-[var(--text-muted)]">
            Treasury Engine
          </div>
          <div className="font-num mt-2 text-[28px] font-semibold text-[var(--accent)]">
            v{config?.version ?? 2}.0
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-secondary)]">
            {config?.paused ? "Paused" : "Active"} ·{" "}
            {config?.pqEnabled ? "PQ Locked" : "Standard Auth"}
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-[12px] text-[var(--text-muted)]">
            Live XLM Rate (2 Sources)
          </div>
          <div className="font-num mt-2 text-[28px] font-semibold">
            {xlm?.medianUsd ? `$${xlm.medianUsd.toFixed(4)}` : "—"}
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-secondary)]">
            {xlm?.deviationBps !== null && xlm?.deviationBps !== undefined
              ? `Spread: ${(xlm.deviationBps / 100).toFixed(2)}% · Protected`
              : "Checking live feeds…"}
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-[12px] text-[var(--text-muted)]">
            Live USDC Rate
          </div>
          <div className="font-num mt-2 text-[28px] font-semibold">
            {usdc?.medianUsd && usdc.medianUsd > 0
              ? `$${usdc.medianUsd.toFixed(4)}`
              : usdc?.reflectorUsd && usdc.reflectorUsd > 0
                ? `$${usdc.reflectorUsd.toFixed(4)}`
                : "—"}
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-secondary)]">
            {usdc?.healthy
              ? "2/2 sources fresh · Protected"
              : usdc
                ? `${usdc.validFeeds}/2 fresh · Stale guard active`
                : "Checking live feeds…"}
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-[12px] text-[var(--text-muted)]">
            Stellar Network Ledger
          </div>
          <div className="font-num mt-2 text-[25px] font-semibold">
            {ledger ? `#${ledger.sequence.toLocaleString()}` : "—"}
          </div>
          <div className="mt-1 text-[12px] text-[var(--text-secondary)]">
            Protocol {ledger?.protocolVersion ?? 30} Testnet Live
          </div>
        </div>
      </div>

      {/* Quick Navigation Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            href: "/dashboard/accounts",
            icon: CreditCard,
            title: "Virtual Accounts",
            desc: "Create memo-free deposit addresses for customers.",
          },
          {
            href: "/dashboard/splits",
            icon: Split,
            title: "Split Rules",
            desc: "Configure automatic Operating, Tax & Partner splits.",
          },
          {
            href: "/dashboard/rates",
            icon: ShieldCheck,
            title: "Rate Protection",
            desc: "Inspect live rates & test automatic price freeze.",
          },
          {
            href: "/dashboard/security",
            icon: Lock,
            title: "Security & Upgrades",
            desc: "Lock treasury policies with Quantum-Safe approvals.",
          },
        ].map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="group rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--border-strong)]"
          >
            <card.icon className="h-5 w-5 text-[var(--accent)]" />
            <h3 className="mt-3 text-[15px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
              {card.title}
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {card.desc}
            </p>
          </Link>
        ))}
      </div>

      {/* Protocol 30 Verified Audit Proofs */}
      <details className="group rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
          <span>Verified Protocol 28 &amp; 30 Testnet Proof Registry</span>
          <span className="text-[12px] font-medium text-[var(--accent)]">
            Expand proofs
          </span>
        </summary>
        <div className="mt-4 divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
          {VERIFIED_TESTNET_TXS.map((tx) => (
            <a
              key={tx.id}
              href={stellarExpertTxUrl(tx.hash)}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col justify-between gap-2 py-3 transition-opacity hover:opacity-85 sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                  {tx.label}
                </div>
                <div className="mt-0.5 truncate font-mono-code text-[11px] text-[var(--text-muted)]">
                  {tx.protocol} · {tx.hash}
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-[var(--accent)]">
                <span>View receipt</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </span>
            </a>
          ))}
        </div>
      </details>

      <WalletModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
      />
      <WalkthroughModal
        open={walkthroughOpen}
        onClose={() => setWalkthroughOpen(false)}
      />
    </div>
  );
}
