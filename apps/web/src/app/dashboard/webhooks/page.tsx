"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import {
  buildLegacyWebhookRegistrationMessage,
  buildWebhookRegistrationMessage,
} from "@trellis/sdk";
import { TRELLIS_CONFIG, shortAddr } from "@/lib/contracts";
import { useWallet } from "@/components/WalletContext";
import { useTreasury } from "@/components/TreasuryContext";
import { useToast } from "@/components/ToastContext";
import { WalletModal } from "@/components/WalletModal";

interface PublicEndpoint {
  id: string;
  treasuryId: string;
  ownerAddress: string;
  url: string;
  createdAt: string;
  active: boolean;
}

interface DeliveryLog {
  id: string;
  endpointId: string;
  treasuryId: string;
  url: string;
  eventId: string;
  eventType: string;
  status: "delivered" | "failed";
  httpCode: number | null;
  attempts: number;
  latencyMs: number;
  error?: string;
  deliveredAt: string;
}

const VERIFY_HANDLER_SNIPPET = `import { verifyWebhookSignature } from "@trellis/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-trellis-signature");

  const valid = await verifyWebhookSignature(rawBody, sig, process.env.TRELLIS_WEBHOOK_SECRET!);
  if (!valid) return new Response("Invalid signature", { status: 401 });

  const { type, data } = JSON.parse(rawBody);
  // Fires for both Hosted Checkout AND direct transfers to a W... address
  if (type === "deposit.detected" || type === "payment.settled") {
    await creditCustomerBalance(data.entityId, data.amount, data.txHash);
  }
  return Response.json({ ok: true });
}`;

export default function DashboardWebhooksPage() {
  const { address, signMessage } = useWallet();
  const { activeTreasuryId, isOwner } = useTreasury();
  const { notify } = useToast();

  const [endpoints, setEndpoints] = useState<PublicEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryLog[]>([]);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [apiService, setApiService] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Register form (owner wallet signature)
  const [regUrl, setRegUrl] = useState("");
  const [registering, setRegistering] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  // Instant signed test sender
  const [testUrl, setTestUrl] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    delivery: DeliveryLog;
    signatureHeader: string;
    ephemeralSecret?: string;
  } | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  const loadWebhooks = useCallback(async () => {
    setLoading(true);
    try {
      const [res, healthRes] = await Promise.all([
        fetch(
          `${TRELLIS_CONFIG.apiUrl}/api/webhooks?treasury=${encodeURIComponent(activeTreasuryId)}`
        ),
        fetch(`${TRELLIS_CONFIG.apiUrl}/health`).catch(() => null),
      ]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        endpoints?: PublicEndpoint[];
        deliveries?: DeliveryLog[];
      };
      if (healthRes && healthRes.ok) {
        const health = (await healthRes.json()) as { service?: string };
        if (health.service) setApiService(health.service);
      }
      setEndpoints(data.endpoints ?? []);
      setDeliveries(data.deliveries ?? []);
      setApiOnline(true);
    } catch {
      setApiOnline(false);
    } finally {
      setLoading(false);
    }
  }, [activeTreasuryId]);

  useEffect(() => {
    void loadWebhooks();
  }, [loadWebhooks]);

  const copyText = async (key: string, value: string, label: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    notify({ kind: "success", title: `${label} copied`, message: "Ready to paste." });
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (!isOwner) {
      notify({
        kind: "error",
        title: "Owner signature required",
        message:
          "Only the treasury owner can attach persistent webhooks. Deploy your own treasury in 1 click from the sidebar, or use the Signed Test Event below.",
      });
      return;
    }
    const trimmed = regUrl.trim();
    if (!trimmed.startsWith("https://")) {
      notify({
        kind: "error",
        title: "HTTPS required",
        message: "Webhook URLs must use https:// (protected by resolved-IP SSRF checks).",
      });
      return;
    }

    setRegistering(true);
    setRevealedSecret(null);
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const regParams = {
        treasuryId: activeTreasuryId,
        url: trimmed,
        timestamp,
      };
      // Preserve live compatibility if connected to the pre-rebrand hosted Oracle VM API
      const canonical =
        apiService === "muxpay-api"
          ? buildLegacyWebhookRegistrationMessage(regParams)
          : buildWebhookRegistrationMessage(regParams);
      const signature = await signMessage(canonical);

      const res = await fetch(`${TRELLIS_CONFIG.apiUrl}/api/webhooks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          treasuryId: activeTreasuryId,
          url: trimmed,
          ownerAddress: address,
          timestamp,
          signature,
        }),
      });
      const data = (await res.json()) as {
        secret?: string;
        error?: string;
      };
      if (!res.ok || !data.secret) {
        throw new Error(data.error || `Registration failed (${res.status})`);
      }

      setRevealedSecret(data.secret);
      setRegUrl("");
      notify({
        kind: "success",
        title: "Webhook endpoint registered",
        message: "Copy your whsec_ signing secret now — it will not be displayed again.",
      });
      await loadWebhooks();
    } catch (err) {
      notify({
        kind: "error",
        title: "Could not register webhook",
        message: err instanceof Error ? err.message : "Check API connectivity and wallet signature.",
      });
    } finally {
      setRegistering(false);
    }
  };

  const handleSendTest = async (params: { endpointId?: string; url?: string }) => {
    const targetUrl = params.url?.trim();
    if (!params.endpointId && (!targetUrl || !targetUrl.startsWith("https://"))) {
      notify({
        kind: "error",
        title: "Enter an HTTPS URL",
        message: "Paste a test receiver URL such as https://webhook.site/…",
      });
      return;
    }

    setSendingTest(true);
    try {
      const res = await fetch(`${TRELLIS_CONFIG.apiUrl}/api/webhooks/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpointId: params.endpointId,
          url: targetUrl,
          treasuryId: activeTreasuryId,
        }),
      });
      const data = (await res.json()) as {
        delivery?: DeliveryLog;
        signatureHeader?: string;
        ephemeralSecret?: string;
        error?: string;
      };
      if (!res.ok || !data.delivery || !data.signatureHeader) {
        throw new Error(data.error || `Test delivery failed (${res.status})`);
      }

      setTestResult({
        delivery: data.delivery,
        signatureHeader: data.signatureHeader,
        ephemeralSecret: data.ephemeralSecret,
      });
      notify({
        kind: data.delivery.status === "delivered" ? "success" : "error",
        title:
          data.delivery.status === "delivered"
            ? `Delivered (HTTP ${data.delivery.httpCode})`
            : `Delivery failed (${data.delivery.error ?? "HTTP error"})`,
        message: `Signed with HMAC-SHA256 in ${data.delivery.latencyMs}ms.`,
      });
      await loadWebhooks();
    } catch (err) {
      notify({
        kind: "error",
        title: "Test send failed",
        message: err instanceof Error ? err.message : "Make sure trellis-api is reachable.",
      });
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="min-w-0">
          <h2 className="font-editorial text-[30px] leading-[1.06] sm:text-[36px]">
            Signed Webhooks &amp; SDK
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
            Receive HMAC-SHA256 signed JSON notifications on your server whenever
            a customer pays via Hosted Checkout or sends a direct transfer to a{" "}
            <span className="font-mono-code text-[12px]">W…</span> address for{" "}
            <span className="font-mono-code text-[12px] text-[var(--text-primary)]">
              {shortAddr(activeTreasuryId, 6, 5)}
            </span>
            .
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadWebhooks()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2 text-[13px] font-medium hover:border-[var(--border-strong)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {apiOnline === false && (
        <div className="flex items-start gap-3 rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 text-[13px] text-[var(--text-secondary)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
          <div>
            <span className="font-semibold text-[var(--text-primary)]">
              Indexer API not reachable at{" "}
              <span className="font-mono-code text-[12px]">{TRELLIS_CONFIG.apiUrl}</span>.
            </span>{" "}
            Start the backend with{" "}
            <span className="font-mono-code text-[12px]">npm run dev:api</span> or
            set <span className="font-mono-code text-[12px]">NEXT_PUBLIC_API_URL</span>{" "}
            to your hosted Oracle VM API to test live webhook delivery.
          </div>
        </div>
      )}

      {/* Two-Column Action Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Instant Signed Test Event */}
        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <Send className="h-4 w-4 text-[var(--accent)]" />
            <span>Send Signed Test Event</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Try live HMAC-SHA256 delivery right now with any HTTPS receiver (for
            example, open{" "}
            <a
              href="https://webhook.site"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] underline underline-offset-2"
            >
              webhook.site
            </a>{" "}
            and paste your unique URL). Protected by resolved-IP SSRF checks.
          </p>

          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <input
              type="url"
              value={testUrl}
              onChange={(e) => setTestUrl(e.target.value)}
              placeholder="https://webhook.site/your-unique-id"
              className="min-w-0 flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={sendingTest || apiOnline === false}
              onClick={() => void handleSendTest({ url: testUrl })}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-5 py-2.5 text-[13px] font-medium text-[var(--cta-text)] hover:opacity-90 disabled:opacity-50"
            >
              {sendingTest ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{sendingTest ? "Sending…" : "Send Test"}</span>
            </button>
          </div>

          {testResult && (
            <div className="mt-4 space-y-2.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  Status:{" "}
                  <span className="text-[var(--accent)]">
                    {testResult.delivery.status.toUpperCase()}
                    {testResult.delivery.httpCode
                      ? ` (HTTP ${testResult.delivery.httpCode})`
                      : ""}
                  </span>
                </span>
                <span className="font-num text-[var(--text-muted)]">
                  {testResult.delivery.latencyMs} ms · {testResult.delivery.attempts}{" "}
                  attempt(s)
                </span>
              </div>
              <div className="break-all font-mono-code text-[11px] text-[var(--text-secondary)]">
                <span className="text-[var(--text-muted)]">X-Trellis-Signature: </span>
                {testResult.signatureHeader}
              </div>
              {testResult.ephemeralSecret && (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
                  <span className="truncate font-mono-code text-[11px] text-[var(--text-secondary)]">
                    Test secret: {testResult.ephemeralSecret}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText("test-secret", testResult.ephemeralSecret!, "Test secret")
                    }
                    className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--accent)]"
                  >
                    {copiedKey === "test-secret" ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>Copy</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Card 2: Register Persistent Endpoint (Owner SEP-53 Signature) */}
        <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] font-semibold">
              <KeyRound className="h-4 w-4 text-[var(--accent)]" />
              <span>Register Persistent Endpoint</span>
            </div>
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              {isOwner ? "Owner verified" : "Owner signature required"}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Signed with your treasury owner wallet (SEP-53). Generates a unique
            per-endpoint <span className="font-mono-code text-[12px]">whsec_…</span>{" "}
            secret shown once—never shared across merchants.
          </p>

          <form onSubmit={(e) => void handleRegister(e)} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <input
              type="url"
              value={regUrl}
              onChange={(e) => setRegUrl(e.target.value)}
              placeholder="https://api.yourapp.com/webhooks/trellis"
              className="min-w-0 flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 font-mono-code text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={registering || apiOnline === false}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-5 py-2.5 text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50"
            >
              {registering ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
              <span>{registering ? "Signing…" : "Sign & Register"}</span>
            </button>
          </form>

          {revealedSecret && (
            <div className="mt-4 rounded-[10px] border border-[var(--accent)]/50 bg-[var(--accent-bg)] p-3.5">
              <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--text-primary)]">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Save this signing secret now (shown once)
                </span>
                <button
                  type="button"
                  onClick={() => void copyText("whsec", revealedSecret, "Signing secret")}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)]"
                >
                  {copiedKey === "whsec" ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>Copy</span>
                </button>
              </div>
              <div className="mt-1.5 break-all font-mono-code text-[12px] text-[var(--text-primary)]">
                {revealedSecret}
              </div>
            </div>
          )}

          {endpoints.length > 0 && (
            <div className="mt-4 divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-2">
              {endpoints.map((ep) => (
                <div
                  key={ep.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono-code text-[12px] text-[var(--text-primary)]">
                      {ep.url}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      ID: {ep.id} · Secret stored server-side
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={sendingTest}
                    onClick={() => void handleSendTest({ endpointId: ep.id })}
                    className="rounded-full border border-[var(--border-hairline)] px-3 py-1 text-[11.5px] font-medium hover:border-[var(--accent)]"
                  >
                    Ping
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* SDK Verification Snippet */}
      <div className="overflow-hidden rounded-[14px] border border-[#2b2822] bg-[#171612] text-[#f4f0e6]">
        <div className="flex items-center justify-between border-b border-[#2b2822] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 font-mono-code text-[12px] text-[#b5aea0]">
            <Webhook className="h-3.5 w-3.5 text-[#f2bc85]" />
            <span>app/api/webhooks/trellis/route.ts</span>
          </div>
          <button
            type="button"
            onClick={() =>
              void copyText("snippet", VERIFY_HANDLER_SNIPPET, "Webhook handler")
            }
            className="flex items-center gap-1.5 text-[12px] text-[#b5aea0] hover:text-[#f2bc85]"
          >
            {copiedKey === "snippet" ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedKey === "snippet" ? "Copied" : "Copy"}</span>
          </button>
        </div>
        <pre className="overflow-x-auto p-4 font-mono-code text-[12px] leading-relaxed sm:p-5 sm:text-[12.5px]">
          <code>{VERIFY_HANDLER_SNIPPET}</code>
        </pre>
      </div>

      {/* Recent Deliveries */}
      <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
          Recent Delivery Log
        </h3>
        {deliveries.length > 0 ? (
          <div className="mt-4 divide-y divide-[var(--border-hairline)]">
            {deliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-col justify-between gap-2 py-3 text-[12.5px] sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--text-primary)]">
                    <span className="font-mono-code text-[12px] text-[var(--accent)]">
                      {d.eventType}
                    </span>
                    <span className="truncate font-mono-code text-[11.5px] text-[var(--text-secondary)]">
                      → {d.url}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                    {d.eventId} · {d.attempts} attempt(s) · {d.latencyMs}ms
                    {d.error ? ` · ${d.error}` : ""}
                  </div>
                </div>
                <span className="font-num shrink-0 text-[12px] font-semibold text-[var(--text-primary)]">
                  {d.status === "delivered" ? `HTTP ${d.httpCode}` : "Failed"}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-[13px] text-[var(--text-secondary)]">
            No deliveries recorded yet. Send a signed test event above to inspect
            live HMAC headers and response timing.
          </p>
        )}
      </div>

      <WalletModal open={walletModalOpen} onClose={() => setWalletModalOpen(false)} />
    </div>
  );
}
