"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Coins,
  CreditCard,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Link2,
  Loader2,
  Lock,
  Menu,
  Moon,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Split,
  Sun,
  Wallet,
  Webhook,
  X,
} from "lucide-react";
import { TrellisMark } from "@/components/TrellisMark";
import { useTheme } from "@/components/ThemeProvider";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";
import { useToast } from "@/components/ToastContext";
import { WalletModal } from "@/components/WalletModal";
import { WalkthroughModal } from "@/components/WalkthroughModal";
import { TRELLIS_CONFIG, shortAddr } from "@/lib/contracts";
import { txCreateTreasury } from "@/lib/tx";
import { translateError } from "@/lib/errors";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const OPERATIONS_NAV: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/accounts", label: "Virtual Accounts", icon: CreditCard },
  { href: "/dashboard/splits", label: "Split Rules", icon: Split },
  { href: "/dashboard/checkout", label: "Checkout Links", icon: Link2 },
];

const PROTECTION_NAV: NavItem[] = [
  { href: "/dashboard/assets", label: "Accepted Assets", icon: Coins },
  { href: "/dashboard/rates", label: "Rate Protection", icon: ShieldCheck },
  { href: "/dashboard/security", label: "Security & Upgrades", icon: Lock },
];

const DEVELOPERS_NAV: NavItem[] = [
  { href: "/dashboard/webhooks", label: "Webhooks & SDK", icon: Webhook },
  { href: "/demo-store", label: "Demo Store", icon: ShoppingBag },
];

const ALL_NAV = [...OPERATIONS_NAV, ...PROTECTION_NAV, ...DEVELOPERS_NAV];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { address, signTransaction } = useWallet();
  const {
    activeTreasuryId,
    isDemoTreasury,
    isOwner,
    userTreasuries,
    selectTreasury,
    registerDeployedTreasury,
  } = useTreasury();
  const { notify } = useToast();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [seenWalkthrough, setSeenWalkthrough] = useState(false);
  const [deploying, setDeploying] = useState(false);

  const currentNav =
    ALL_NAV.find((item) =>
      item.href === "/dashboard"
        ? pathname === "/dashboard"
        : pathname?.startsWith(item.href)
    ) ?? OPERATIONS_NAV[0]!;

  const handleDeployTreasury = async () => {
    if (!address) {
      setWalletModalOpen(true);
      notify({
        kind: "info",
        title: "Connect your wallet first",
        message: "Connect a Stellar wallet to deploy your own personal treasury.",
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
        title: "Personal treasury deployed",
        message: `Live on Stellar Testnet (Ledger #${res.ledger}). You are now the owner!`,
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

  const renderSidebarLinks = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-hairline)] px-5">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[var(--text-primary)]"
          >
            <TrellisMark className="h-[20px] w-[23px]" />
            <span className="text-[16px] font-semibold tracking-[-0.03em]">
              Trellis
            </span>
          </Link>
          {onNavigate && (
            <button
              type="button"
              onClick={onNavigate}
              aria-label="Close sidebar"
              className="rounded-lg border border-[var(--border-hairline)] p-1.5 text-[var(--text-muted)] lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="space-y-4 px-3.5 py-3.5">
          <div>
            <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Treasury
            </p>
            <nav className="space-y-0.5">
              {OPERATIONS_NAV.map(({ href, label, icon: Icon }) => {
                const active =
                  href === "/dashboard"
                    ? pathname === "/dashboard"
                    : pathname?.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onNavigate}
                    className={`flex items-center gap-3 rounded-[10px] px-3 py-2 text-[14px] font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div>
            <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Safety &amp; Controls
            </p>
            <nav className="space-y-0.5">
              {PROTECTION_NAV.map(({ href, label, icon: Icon }) => {
                const active = pathname?.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onNavigate}
                    className={`flex items-center gap-3 rounded-[10px] px-3 py-2 text-[14px] font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div>
            <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Developers
            </p>
            <nav className="space-y-0.5">
              {DEVELOPERS_NAV.map(({ href, label, icon: Icon }) => {
                const active = pathname?.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onNavigate}
                    className={`flex items-center gap-3 rounded-[10px] px-3 py-2 text-[14px] font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div>
            <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Resources
            </p>
            <nav className="space-y-0.5">
              <Link
                href="/docs"
                onClick={onNavigate}
                className="flex items-center gap-3 rounded-[10px] px-3 py-1.5 text-[13.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <BookOpen className="h-4 w-4 shrink-0" />
                <span>Documentation</span>
              </Link>
              <Link
                href="/whitepaper"
                onClick={onNavigate}
                className="flex items-center gap-3 rounded-[10px] px-3 py-1.5 text-[13.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <FileText className="h-4 w-4 shrink-0" />
                <span>Whitepaper</span>
              </Link>
            </nav>
          </div>
        </div>
      </div>

      {/* Active Treasury Switcher & Network Footer */}
      <div className="border-t border-[var(--border-hairline)] p-3.5">
        <div className="mb-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              Active Treasury
            </span>
            <span className="font-mono-code text-[10px] text-[var(--accent)]">
              {isOwner ? "Owner" : "Demo"}
            </span>
          </div>

          <select
            aria-label="Select active treasury"
            value={activeTreasuryId}
            onChange={(e) => selectTreasury(e.target.value)}
            className="mt-1.5 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono-code text-[11px] text-[var(--text-primary)]"
          >
            <option value={TRELLIS_CONFIG.demoTreasuryId}>
              Demo ({shortAddr(TRELLIS_CONFIG.demoTreasuryId, 5, 4)})
            </option>
            {userTreasuries.map((id, idx) => (
              <option key={id} value={id}>
                My Treasury #{idx + 1} ({shortAddr(id, 5, 4)})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={deploying}
            onClick={() => void handleDeployTreasury()}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            {deploying ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Plus className="h-3 w-3 text-[var(--accent)]" />
            )}
            <span>
              {deploying
                ? "Deploying…"
                : isDemoTreasury && userTreasuries.length === 0
                  ? "Deploy My Treasury"
                  : "New Treasury"}
            </span>
          </button>
        </div>

        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2 rounded-[10px] px-3 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Home</span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Fixed Sidebar — Stays 100% locked while page content scrolls */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[256px] lg:flex-col lg:overflow-y-auto border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        {renderSidebarLinks()}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#11100d]/60 backdrop-blur-[2px] lg:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="h-full w-[272px] max-w-[85vw] overflow-y-auto border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl"
          >
            {renderSidebarLinks(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area (offset by 256px on desktop for fixed sidebar) */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pl-[256px]">
        {/* Dashboard Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open dashboard menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-[16px] font-semibold tracking-[-0.02em] sm:text-[18px]">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSeenWalkthrough(true);
                setWalkthroughOpen(true);
              }}
              className={`flex h-9 items-center gap-1.5 rounded-full border border-[var(--accent)]/45 bg-[var(--accent-bg)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] sm:px-3 ${
                seenWalkthrough ? "" : "mux-attention-bounce"
              }`}
              title="How Trellis Works — Interactive Guide"
            >
              <HelpCircle className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="hidden sm:inline">How it works</span>
            </button>

            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              aria-label="Toggle light and dark theme"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-all duration-300 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-90"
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
              className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-[12.5px] font-medium transition-opacity hover:opacity-90 sm:gap-2 sm:px-4 sm:text-[13px] ${
                address
                  ? "border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono-code text-[11.5px] text-[var(--text-primary)] sm:text-[12px]"
                  : "bg-[var(--cta-bg)] text-[var(--cta-text)]"
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span>
                {address ? (
                  shortAddr(address, 4, 4)
                ) : (
                  <>
                    <span className="sm:hidden">Connect</span>
                    <span className="hidden sm:inline">Connect Wallet</span>
                  </>
                )}
              </span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1060px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>
      </div>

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
