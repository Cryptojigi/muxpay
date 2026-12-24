"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, Moon, Sun, X } from "lucide-react";
import { TrellisMark } from "./TrellisMark";
import { useTheme } from "./ThemeProvider";

const LANDING_LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/demo-store", label: "Demo Store" },
  { href: "/docs", label: "Docs" },
  { href: "/whitepaper", label: "Whitepaper" },
];

export function LandingNavbar() {
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-[var(--text-primary)] transition-opacity hover:opacity-80"
        >
          <TrellisMark className="h-[22px] w-[25px]" />
          <span className="text-[17px] font-semibold tracking-[-0.03em]">
            Trellis
          </span>
        </Link>

        <nav className="hidden items-center gap-8 md:flex">
          {LANDING_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-[14px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            aria-label="Switch color theme"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] transition-all duration-300 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] active:scale-90"
          >
            {theme === "light" ? (
              <Moon className="h-4 w-4 transition-transform duration-300" />
            ) : (
              <Sun className="h-4 w-4 transition-transform duration-300" />
            )}
          </button>

          <Link
            href="/dashboard"
            className="hidden items-center gap-1.5 rounded-full bg-[var(--cta-bg)] px-4 py-2 text-[13px] font-medium text-[var(--cta-text)] transition-opacity hover:opacity-90 sm:flex"
          >
            <span>Open Dashboard</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-primary)] md:hidden"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Menu className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Clean Mobile Menu Drawer */}
      {mobileOpen && (
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-5 md:hidden">
          <div className="flex flex-col gap-3">
            {LANDING_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-[10px] px-3 py-2 text-[15px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/dashboard"
              onClick={() => setMobileOpen(false)}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] py-3 text-[14px] font-medium text-[var(--cta-text)]"
            >
              <span>Open Dashboard</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
