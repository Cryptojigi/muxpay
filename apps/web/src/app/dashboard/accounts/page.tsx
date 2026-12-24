"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  PlusCircle,
} from "lucide-react";
import { MuxKind, createVirtualAddress } from "@trellis/sdk";
import { TRELLIS_CONFIG, shortAddr, stellarExpertTxUrl } from "@/lib/contracts";
import { decimalToStroops, txCreateInvoiceV2 } from "@/lib/tx";
import { useToast } from "@/components/ToastContext";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";
import { translateError } from "@/lib/errors";

interface SavedAccount {
  label: string;
  kind: MuxKind;
  splitRuleId: number;
  entityId: string;
  wAddress: string;
  txHash?: string;
}

const KIND_FRIENDLY: Record<MuxKind, string> = {
  [MuxKind.Invoice]: "One-Time Fixed Invoice",
  [MuxKind.VirtualAccount]: "Ongoing Customer Account (Zero Gas)",
  [MuxKind.EscrowBucket]: "Held Escrow Bucket",
  [MuxKind.CctpRoute]: "Cross-Chain USDC Account",
};

export default function VirtualAccountsPage() {
  const { notify } = useToast();
  const { address, signTransaction } = useWallet();
  const { activeTreasuryId, isOwner } = useTreasury();

  const [label, setLabel] = useState("Acme Corp — Retainer Deposit");
  const [kind, setKind] = useState<MuxKind>(MuxKind.VirtualAccount);
  const [splitRuleId, setSplitRuleId] = useState(1);
  const [entityId, setEntityId] = useState("1002");
  const [invoiceAmount, setInvoiceAmount] = useState("10");
  const [invoiceAsset, setInvoiceAsset] = useState<"XLM" | "USDC">("XLM");
  const [showTech, setShowTech] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);

  const DEFAULT_ACCOUNTS: SavedAccount[] = [
    {
      label: "Open Demo Customer Account #1001 (Payable Live!)",
      kind: MuxKind.VirtualAccount,
      splitRuleId: 1,
      entityId: "1001",
      wAddress: TRELLIS_CONFIG.demoPayableVirtualAccount,
    },
    {
      label: "Demo Invoice #1042 (Settled Proof on Testnet)",
      kind: MuxKind.Invoice,
      splitRuleId: 1,
      entityId: "1042",
      wAddress: TRELLIS_CONFIG.demoVirtualAddress,
      txHash: "5e172e838850777a134c4ddb4fe65c25d16b519e19bd51cf7ef3aab494a5e4e0",
    },
  ];

  const [accounts, setAccounts] = useState<SavedAccount[]>(DEFAULT_ACCOUNTS);

  // Persist user-created Virtual Account labels across browser refreshes
  useEffect(() => {
    try {
      const raw =
        window.localStorage.getItem("trellis_virtual_accounts_v1") ||
        window.localStorage.getItem("muxpay_virtual_accounts_v1");
      if (!raw) return;
      const saved = JSON.parse(raw) as SavedAccount[];
      if (Array.isArray(saved) && saved.length > 0) {
        setAccounts(saved);
      }
    } catch {
      // Ignore malformed storage
    }
  }, []);

  const persistAccounts = (next: SavedAccount[]) => {
    setAccounts(next);
    try {
      window.localStorage.setItem("trellis_virtual_accounts_v1", JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const preview = useMemo(() => {
    try {
      const idNum = BigInt(entityId || "0");
      return {
        ok: true as const,
        data: createVirtualAddress(activeTreasuryId, kind, splitRuleId, idNum),
      };
    } catch (err) {
      return { ok: false as const, error: translateError(err) };
    }
  }, [activeTreasuryId, kind, splitRuleId, entityId]);

  const handleCreate = async () => {
    if (!label.trim()) {
      notify({
        kind: "error",
        title: "Add a label first",
        message: "Give this virtual account a customer name or invoice reference.",
      });
      return;
    }
    if (!preview.ok) {
      notify({
        kind: "error",
        title: preview.error.title,
        message: preview.error.message,
      });
      return;
    }

    const exists = accounts.some((a) => a.wAddress === preview.data.wAddress);
    if (exists) {
      notify({
        kind: "info",
        title: "Account already in your list",
        message: "Use a new Reference Number to generate another unique address.",
      });
      return;
    }

    // Fixed one-time invoices can be registered live on-chain if the user owns this treasury
    let onChainHash: string | undefined;
    if (kind === MuxKind.Invoice && isOwner && address) {
      setRegistering(true);
      try {
        const stroops = decimalToStroops(invoiceAmount, 7);
        const res = await txCreateInvoiceV2({
          treasuryId: activeTreasuryId,
          ownerAddress: address,
          splitRuleId,
          entityId: BigInt(entityId || "0"),
          expectedAssetSacId:
            invoiceAsset === "USDC"
              ? TRELLIS_CONFIG.usdcSacId
              : TRELLIS_CONFIG.xlmSacId,
          expectedAmountStroops: stroops,
          allowOracleFx: true,
          expiresAtSecs: 0n,
          memoTag: label.trim(),
          signTransaction,
        });
        onChainHash = res.hash;
        notify({
          kind: "success",
          title: "On-chain invoice created!",
          message: `Registered in ledger #${res.ledger}. Share the checkout link right away.`,
        });
      } catch (err) {
        const friendly = translateError(err);
        notify({
          kind: "error",
          title: friendly.title,
          message: friendly.message,
        });
        setRegistering(false);
        return;
      } finally {
        setRegistering(false);
      }
    } else {
      notify({
        kind: "success",
        title: "Virtual account ready (0 gas)",
        message:
          kind === MuxKind.Invoice && !isOwner
            ? "Address derived! Tip: Deploy your own treasury in the sidebar to register fixed on-chain invoices, or use Ongoing Customer Account for instant zero-gas payments."
            : "Zero gas required. Share the address or open Checkout to pay live immediately.",
      });
    }

    persistAccounts([
      {
        label: label.trim(),
        kind,
        splitRuleId,
        entityId,
        wAddress: preview.data.wAddress,
        txHash: onChainHash,
      },
      ...accounts,
    ]);
    setEntityId(String(Number(entityId || "1002") + 1));
  };

  const handleCopy = async (id: string, value: string, what: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    notify({ kind: "success", title: `${what} copied` });
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-8">
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
              Create a Virtual Deposit Account
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Every customer gets their own unique Stellar deposit address tied
              to{" "}
              <span className="font-mono-code text-[12px] text-[var(--text-primary)]">
                {shortAddr(activeTreasuryId, 6, 5)}
              </span>
              . No memo tags to forget and zero creation cost.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Customer or Invoice Label
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Client #204 — Website Design"
              className="w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Account Type
            </label>
            <select
              value={kind}
              onChange={(e) => setKind(Number(e.target.value) as MuxKind)}
              className="w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
            >
              <option value={MuxKind.VirtualAccount}>
                Ongoing Customer Account (Zero Gas)
              </option>
              <option value={MuxKind.Invoice}>
                One-Time Fixed Invoice {isOwner ? "(On-Chain)" : ""}
              </option>
              <option value={MuxKind.CctpRoute}>
                Cross-Chain USDC Account
              </option>
              <option value={MuxKind.EscrowBucket}>Held Escrow Bucket</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Split Rule #
              </label>
              <input
                type="number"
                min={0}
                max={4095}
                value={splitRuleId}
                onChange={(e) => setSplitRuleId(Number(e.target.value))}
                className="font-num w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Reference #
              </label>
              <input
                type="text"
                value={entityId}
                onChange={(e) => setEntityId(e.target.value.replace(/\D/g, ""))}
                className="font-num w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[14px]"
              />
            </div>
          </div>

          {kind === MuxKind.Invoice && isOwner && (
            <>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                  Invoice Amount
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="0.5"
                  value={invoiceAmount}
                  onChange={(e) => setInvoiceAmount(e.target.value)}
                  className="font-num w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                  Expected Currency
                </label>
                <select
                  value={invoiceAsset}
                  onChange={(e) =>
                    setInvoiceAsset(e.target.value as "XLM" | "USDC")
                  }
                  className="w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[14px]"
                >
                  <option value="XLM">XLM</option>
                  <option value="USDC">USDC</option>
                </select>
              </div>
            </>
          )}
        </div>

        {/* Live Preview Box */}
        {preview.ok ? (
          <div className="mt-5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Unique Deposit Address Preview
            </div>
            <p className="mt-1.5 break-all font-mono-code text-[12px] text-[var(--accent)] sm:text-[13px]">
              {preview.data.wAddress}
            </p>
          </div>
        ) : (
          <div className="mt-5 rounded-[12px] border border-[#c93b2b]/40 bg-[#c93b2b]/10 p-4 text-[13px] text-[#c93b2b]">
            {preview.error.message}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            disabled={registering}
            onClick={() => void handleCreate()}
            className="flex items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-6 py-3 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50"
          >
            {registering ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PlusCircle className="h-4 w-4" />
            )}
            <span>
              {registering
                ? "Registering Invoice…"
                : kind === MuxKind.Invoice && isOwner
                  ? "Create On-Chain Invoice"
                  : "Create Virtual Account"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowTech((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <span>Under the hood (Protocol 30)</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showTech ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        {showTech && preview.ok && (
          <div className="mt-4 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 font-mono-code text-[11px] leading-relaxed text-[var(--text-secondary)]">
            <div className="break-all">
              Base Treasury Contract: {preview.data.contractId}
            </div>
            <div>
              Bit-Packed CAP-84 u64 MuxId: {preview.data.muxId.raw.toString()}
            </div>
            <div>
              Layout: [kind={preview.data.muxId.kind} | rule=
              {preview.data.muxId.splitRuleId} | entity=
              {preview.data.muxId.entityId.toString()}]
            </div>
          </div>
        )}
      </div>

      {/* Active Accounts List (Mobile-First Cards) */}
      <div className="space-y-3">
        <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
          Active Virtual Accounts ({accounts.length})
        </h3>
        {accounts.map((acc) => (
          <div
            key={acc.wAddress}
            className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {acc.label}
                </div>
                <div className="mt-1 flex flex-wrap gap-2 text-[12px] text-[var(--text-secondary)]">
                  <span>{KIND_FRIENDLY[acc.kind]}</span>
                  <span>·</span>
                  <span>Split Rule #{acc.splitRuleId}</span>
                  <span>·</span>
                  <span>Ref #{acc.entityId}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(acc.wAddress, acc.wAddress, "Deposit address")
                  }
                  className="flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-3.5 py-1.5 text-[12px] font-medium hover:border-[var(--border-strong)]"
                >
                  {copiedId === acc.wAddress ? (
                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy Address</span>
                </button>

                {acc.txHash && (
                  <a
                    href={stellarExpertTxUrl(acc.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 rounded-full border border-[var(--border-hairline)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <span>Receipt</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}

                <Link
                  href={`/pay/${acc.wAddress}`}
                  className="flex items-center gap-1 rounded-full bg-[var(--accent-bg)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--accent)] hover:opacity-85"
                >
                  <span>Pay Live</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            <p className="mt-3 break-all rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono-code text-[11px] text-[var(--text-muted)]">
              {acc.wAddress}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
