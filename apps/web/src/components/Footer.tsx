import React from "react";
import Link from "next/link";
import { TrellisMark } from "./TrellisMark";
import {
  TRELLIS_CONFIG,
  shortAddr,
  stellarExpertContractUrl,
} from "@/lib/contracts";

export function Footer() {
  return (
    <footer className="border-t border-[#2b2822] bg-[#11100d] text-[#f4f0e6]">
      <div className="mx-auto max-w-[1200px] px-6 py-16">
        <div className="grid gap-12 md:grid-cols-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <TrellisMark className="h-5 w-6 text-[#f4f0e6]" />
              <span className="text-[17px] font-semibold tracking-[-0.03em]">
                Trellis
              </span>
            </div>
            <p className="max-w-xs text-[13px] leading-relaxed text-[#9e978b]">
              One Soroban contract, infinite memo-free W… virtual deposit
              accounts. Built for Stellar Hacks: Full Orbit on Protocol 30
              &ldquo;Bell&rdquo; Testnet.
            </p>
          </div>

          <div className="space-y-3 text-[13px]">
            <h4 className="font-semibold text-[#f4f0e6]">Dashboard</h4>
            <ul className="space-y-2 text-[#9e978b]">
              <li>
                <Link href="/dashboard" className="hover:text-[#f2bc85]">
                  Treasury Overview
                </Link>
              </li>
              <li>
                <Link href="/dashboard/accounts" className="hover:text-[#f2bc85]">
                  Virtual Accounts
                </Link>
              </li>
              <li>
                <Link href="/dashboard/splits" className="hover:text-[#f2bc85]">
                  Automatic Split Rules
                </Link>
              </li>
              <li>
                <Link href="/dashboard/rates" className="hover:text-[#f2bc85]">
                  Rate Protection
                </Link>
              </li>
              <li>
                <Link href="/dashboard/security" className="hover:text-[#f2bc85]">
                  Security &amp; Upgrades
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3 text-[13px]">
            <h4 className="font-semibold text-[#f4f0e6]">
              Live Testnet Contracts
            </h4>
            <ul className="space-y-2 font-mono-code text-[12px] text-[#9e978b]">
              <li>
                <a
                  href={stellarExpertContractUrl(TRELLIS_CONFIG.factoryId)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#f2bc85]"
                >
                  Factory: {shortAddr(TRELLIS_CONFIG.factoryId)}
                </a>
              </li>
              <li>
                <a
                  href={stellarExpertContractUrl(TRELLIS_CONFIG.oracleGuardId)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#f2bc85]"
                >
                  OracleGuard: {shortAddr(TRELLIS_CONFIG.oracleGuardId)}
                </a>
              </li>
              <li>
                <a
                  href={stellarExpertContractUrl(TRELLIS_CONFIG.cctpAdapterId)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#f2bc85]"
                >
                  CCTP Adapter: {shortAddr(TRELLIS_CONFIG.cctpAdapterId)}
                </a>
              </li>
              <li>
                <a
                  href={stellarExpertContractUrl(TRELLIS_CONFIG.demoTreasuryId)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#f2bc85]"
                >
                  Treasury v2: {shortAddr(TRELLIS_CONFIG.demoTreasuryId)}
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-3 text-[13px]">
            <h4 className="font-semibold text-[#f4f0e6]">Resources</h4>
            <ul className="space-y-2 text-[#9e978b]">
              <li>
                <Link href="/docs" className="hover:text-[#f2bc85]">
                  Developer Documentation
                </Link>
              </li>
              <li>
                <Link href="/whitepaper" className="hover:text-[#f2bc85]">
                  Whitepaper v1.0
                </Link>
              </li>
              <li>
                <Link href="/demo-store" className="hover:text-[#f2bc85]">
                  Live Demo Storefront
                </Link>
              </li>
              <li>
                <Link href="/pay" className="hover:text-[#f2bc85]">
                  Live Hosted Checkout
                </Link>
              </li>
              <li>
                <a
                  href="https://github.com/Cryptojigi/trellis"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#f2bc85]"
                >
                  GitHub Repository
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-[#2b2822] pt-6 text-[12px] text-[#878073] sm:flex-row sm:items-center">
          <span>© 2026 Trellis · Open-source MIT · Stellar Protocol 30 Testnet</span>
          <span>
            Smart contracts deployed on Testnet for Stellar Hacks: Full Orbit.
          </span>
        </div>
      </div>
    </footer>
  );
}
