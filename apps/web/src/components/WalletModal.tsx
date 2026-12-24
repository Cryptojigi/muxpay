"use client";

import React, { useState } from "react";
import { ArrowUpRight, Check, Copy, LogOut, Sparkles, Wallet } from "lucide-react";
import { Modal } from "./Modal";
import { useWallet } from "./WalletContext";
import { useToast } from "./ToastContext";
import { shortAddr } from "@/lib/contracts";
import { translateError } from "@/lib/errors";

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
}

export function WalletModal({ open, onClose }: WalletModalProps) {
  const { address, connecting, connect, disconnect, fundFriendbot } = useWallet();
  const { notify } = useToast();
  const [funding, setFunding] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleConnect = async () => {
    try {
      await connect();
      notify({
        kind: "success",
        title: "Wallet connected",
        message: "You are now connected to Stellar Testnet.",
      });
      onClose();
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.hint
          ? `${friendly.message} ${friendly.hint}`
          : friendly.message,
      });
    }
  };

  const handleFund = async () => {
    setFunding(true);
    try {
      const msg = await fundFriendbot();
      notify({
        kind: "success",
        title: "Testnet account funded",
        message: msg,
      });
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

  const handleCopy = async () => {
    if (!address) return;
    await navigator.clipboard.writeText(address);
    setCopied(true);
    notify({ kind: "info", title: "Wallet address copied" });
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={address ? "Connected Stellar Account" : "Connect Your Stellar Wallet"}
      description={
        address
          ? "Manage your Testnet session or top up free Testnet XLM for trying Trellis."
          : "Connect Varial (Freighter), MetaMask, or any supported Stellar wallet to sign actions on Testnet."
      }
    >
      {address ? (
        <div className="space-y-4">
          <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
              <span>Stellar Testnet</span>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="flex items-center gap-1 text-[var(--accent)]"
              >
                {copied ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <p className="mt-1.5 break-all font-mono-code text-[12px] text-[var(--text-primary)]">
              {address}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleFund()}
            disabled={funding}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] py-3 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {funding
                ? "Requesting Testnet XLM…"
                : `Top Up ${shortAddr(address, 5, 4)} with Free Testnet XLM`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              disconnect();
              notify({ kind: "info", title: "Wallet disconnected" });
              onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--border-hairline)] py-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Disconnect Wallet</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={connecting}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] py-3 text-[14px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-60"
          >
            <Wallet className="h-4 w-4" />
            <span>{connecting ? "Opening Wallet Picker…" : "Choose Wallet"}</span>
          </button>

          <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            <p className="font-medium text-[var(--text-primary)]">
              Don&apos;t have a Stellar wallet yet?
            </p>
            <p className="mt-1">
              You can still explore live Testnet rates, generate virtual
              accounts, inspect assets, and test Quantum-Safe signing without
              connecting a wallet.
            </p>
            <a
              href="https://www.freighter.app/"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              <span>Get Varial / Freighter</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}
    </Modal>
  );
}
