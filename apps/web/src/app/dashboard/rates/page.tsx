"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  TRELLIS_CONFIG,
  fetchLiveOraclePairs,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  type LiveOraclePairRow,
} from "@/lib/contracts";
import { translateError } from "@/lib/errors";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/ToastContext";

export default function RateProtectionPage() {
  const { notify } = useToast();
  const [pairs, setPairs] = useState<LiveOraclePairRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [shockPct, setShockPct] = useState(20);
  const [staleMins, setStaleMins] = useState(0);
  const [simModalOpen, setSimModalOpen] = useState(false);

  const loadRates = async (showToast = false) => {
    setLoading(true);
    try {
      const live = await fetchLiveOraclePairs();
      setPairs(live);
      if (showToast) {
        notify({
          kind: "success",
          title: "Live rates refreshed",
          message: "Verified prices from both Reflector and RedStone.",
        });
      }
    } catch (err) {
      const friendly = translateError(err);
      notify({
        kind: "error",
        title: friendly.title,
        message: friendly.message,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRates(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const xlm = pairs.find((p) => p.pairId === "XLM_USD");
  const basePrice = xlm?.medianUsd ?? 0.119;
  const shockedPrice = basePrice * (1 + shockPct / 100);
  const spreadPct = Number(((Math.abs(shockedPrice - basePrice) / basePrice) * 100).toFixed(2));
  const simulatedDevBps = Math.ceil(spreadPct * 100);
  const staleSecs = staleMins * 60;
  const blocked = simulatedDevBps > 500 || staleSecs > 900;

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="flex flex-col justify-between gap-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="max-w-2xl">
          <h2 className="text-[18px] font-semibold text-[var(--text-primary)]">
            Live Dual-Source Rate Protection
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Trellis never relies on a single exchange rate. Every conversion
            checks two independent price networks and blocks settlement if they
            disagree by more than 5% or go stale.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRates(true)}
          disabled={loading}
          className="flex shrink-0 items-center justify-center gap-2 self-start rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2 text-[13px] font-medium hover:border-[var(--border-strong)] disabled:opacity-50 sm:self-center"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh Rates</span>
        </button>
      </div>

      {/* Live Pair Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        {pairs.length === 0 && loading ? (
          <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-[13px] text-[var(--text-muted)] md:col-span-2">
            Loading live Stellar Testnet prices…
          </div>
        ) : (
          pairs.map((p) => (
            <div
              key={p.pairId}
              className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[18px] font-semibold text-[var(--text-primary)]">
                  {p.pairId.replace("_", " / ")}
                </h3>
                <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>
                    {p.healthy ? "2 of 2 Sources Agree" : "Protection Paused"}
                  </span>
                </span>
              </div>

              <div className="font-num mt-4 text-[32px] font-semibold text-[var(--text-primary)] sm:text-[36px]">
                {p.medianUsd !== null ? `$${p.medianUsd.toFixed(6)}` : "—"}
              </div>
              <div className="text-[12px] text-[var(--text-muted)]">
                Protected median settlement rate
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 text-[12px]">
                <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Reflector Feed
                  </div>
                  <div className="font-num mt-1 text-[15px] font-semibold">
                    {p.reflectorUsd !== null
                      ? `$${p.reflectorUsd.toFixed(6)}`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    RedStone Feed
                  </div>
                  <div className="font-num mt-1 text-[15px] font-semibold">
                    {p.redstoneUsd !== null
                      ? `$${p.redstoneUsd.toFixed(6)}`
                      : "—"}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[12px] text-[var(--text-secondary)]">
                <span>Max allowed gap: 5.00%</span>
                <span className="font-num font-semibold text-[var(--accent)]">
                  Live gap:{" "}
                  {p.deviationBps !== null
                    ? `${(p.deviationBps / 100).toFixed(2)}%`
                    : "—"}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Interactive Circuit-Breaker Rule Preview (Backed by Live On-Chain Proof) */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="max-w-xl">
            <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">
              Interactive Rule Preview (5.00% / 15-Min Circuit Breaker)
            </h3>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              Preview the exact thresholds enforced on-chain by{" "}
              <span className="font-mono-code text-[12px]">OracleGuard</span>{" "}
              (500 bps max spread, 900s max age). Want to inspect a real blocked
              transaction on Stellar Testnet?{" "}
              <a
                href={stellarExpertTxUrl(
                  "f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820"
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)] hover:underline"
              >
                <span>View live on-chain block (10,981 bps)</span>
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSimModalOpen(true)}
            className="shrink-0 self-start rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90"
          >
            Preview Outcome
          </button>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-5">
            <div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-[var(--text-primary)]">
                  Simulated Price Spike
                </span>
                <span className="font-num font-semibold text-[var(--accent)]">
                  +{shockPct}% (${shockedPrice.toFixed(5)})
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={120}
                value={shockPct}
                onChange={(e) => setShockPct(Number(e.target.value))}
                className="mt-2 w-full accent-[var(--accent)]"
              />
              <div className="mt-1 flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>0% (Normal)</span>
                <span>5% safety limit</span>
                <span>+120% attack</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-[var(--text-primary)]">
                  Simulated Feed Delay
                </span>
                <span className="font-num font-semibold">
                  {staleMins} min (limit 15 min)
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={staleMins}
                onChange={(e) => setStaleMins(Number(e.target.value))}
                className="mt-2 w-full accent-[var(--accent)]"
              />
            </div>
          </div>

          <div
            className={`rounded-[12px] border p-5 ${
              blocked
                ? "border-[var(--accent)] bg-[var(--accent-bg)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {blocked ? (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
              ) : (
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-primary)]" />
              )}
              <div>
                <div className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {blocked
                    ? "Payment Blocked — Funds Protected"
                    : "Healthy — Payment Allowed"}
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  {staleSecs > 900
                    ? "One price source has not updated within the 15-minute freshness window, so settlement is paused."
                    : simulatedDevBps > 500
                      ? `The simulated ${spreadPct}% gap exceeds the 5.00% maximum safety threshold, tripping the circuit breaker.`
                      : "Both feeds are fresh and within the 5.00% safety band. Conversions execute normally."}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Technical Verification Details */}
        <details className="group mt-6 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[12px] font-medium text-[var(--text-secondary)]">
            <span>Under the hood (OracleGuard contract &amp; live chaos proof)</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-3 font-mono-code text-[11px] text-[var(--text-secondary)]">
            <div>
              Error code:{" "}
              {staleSecs > 900
                ? "OracleError::StalePrice (#109)"
                : simulatedDevBps > 500
                  ? "OracleError::DeviationCircuitBreaker (#108)"
                  : "Ok(GuardedQuote)"}
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <a
                href={stellarExpertContractUrl(TRELLIS_CONFIG.oracleGuardId)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <span>OracleGuard Contract</span>
                <ArrowUpRight className="h-3 w-3" />
              </a>
              <a
                href={stellarExpertTxUrl(
                  "f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820"
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <span>Verified On-Chain Breaker Trip (10,981 bps)</span>
                <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </details>
      </div>

      {/* Simulation Result Pop-Up Modal */}
      <Modal
        open={simModalOpen}
        onClose={() => setSimModalOpen(false)}
        title={
          blocked
            ? "Safety Breaker Blocked the Payment"
            : "Payment Passed All Rate Checks"
        }
        description="Here is the exact decision your treasury contract makes under these conditions."
      >
        <div className="space-y-4">
          <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {blocked ? (
              <>
                <strong className="text-[var(--text-primary)]">Result: Rejected safely.</strong>{" "}
                {staleSecs > 900
                  ? `Feed age of ${staleMins} minutes exceeded the 15-minute freshness window.`
                  : `Price gap of ${spreadPct}% exceeded the 5.00% safety ceiling.`}{" "}
                Zero funds left the payer&apos;s wallet.
              </>
            ) : (
              <>
                <strong className="text-[var(--text-primary)]">Result: Approved.</strong>{" "}
                Simulated spread ({spreadPct}%) and feed age ({staleMins} min)
                are both inside safe bounds.
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <a
              href={stellarExpertTxUrl(
                "f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820"
              )}
              target="_blank"
              rel="noreferrer"
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-4 py-2.5 text-[13px] font-medium hover:border-[var(--border-strong)]"
            >
              <span>View Real On-Chain Proof</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => {
                setSimModalOpen(false);
                notify({
                  kind: blocked ? "info" : "success",
                  title: blocked
                    ? "Circuit breaker test passed"
                    : "Healthy quote check passed",
                  message: blocked
                    ? "Bad rate was blocked before any funds moved."
                    : "Rates are aligned and ready for checkout.",
                });
              }}
              className="rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)]"
            >
              Done
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
