import http from "node:http";
import { loadConfig } from "./config.js";
import { inspectAssetSafety } from "./horizon.js";
import { HybridEventIndexer } from "./indexer.js";
import { CircleIrisWorker } from "./iris.js";
import { getLiveOracleSnapshots } from "./oracles.js";
import { AutoReconciler } from "./reconciler.js";
import { FeeSponsorRelayer } from "./relayer.js";
import { WebhookDispatcher } from "./webhooks.js";

const cfg = loadConfig();
const indexer = new HybridEventIndexer(cfg);
const reconciler = new AutoReconciler(cfg);
const webhooks = new WebhookDispatcher(cfg);
const irisWorker = new CircleIrisWorker(cfg);
const relayer = new FeeSponsorRelayer(cfg);

// Wire live indexed events into Rail B Auto-Reconciler and Signed Webhook Dispatcher
indexer.subscribe((evt) => {
  if (evt.eventKind === "direct_deposit" && reconciler.isEnabled()) {
    void reconciler.handleIndexedEvent(evt).catch((err) => {
      console.error("[AutoReconciler] error:", err instanceof Error ? err.message : err);
    });
  }
  void webhooks.handleIndexedEvent(evt).catch((err) => {
    console.error("[WebhookDispatcher] error:", err instanceof Error ? err.message : err);
  });
});

indexer.start(5_000);

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": cfg.corsOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 256 * 1024) {
      throw new Error("Payload too large");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const server = http.createServer(async (req, res) => {
  if (!req.url) return sendJson(res, 400, { error: "Missing URL" });

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": cfg.corsOrigin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${cfg.port}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "trellis-api",
        indexer: indexer.getStatus(),
        reconciler: reconciler.getStatus(),
        webhooks: {
          endpoints: webhooks.listEndpoints().length,
          recentDeliveries: webhooks.listDeliveries(undefined, 20).length,
        },
        relayerMode: relayer.getMode(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/assets/inspect") {
      const code = url.searchParams.get("code") ?? "XLM";
      const issuer = url.searchParams.get("issuer");
      const report = await inspectAssetSafety(cfg.horizonUrl, cfg.networkPassphrase, code, issuer);
      return sendJson(res, 200, report);
    }

    if (req.method === "GET" && url.pathname === "/api/oracles/live") {
      const snapshots = await getLiveOracleSnapshots(cfg);
      return sendJson(res, 200, {
        oracleGuardContractId: cfg.oracleGuardContractId || null,
        pairs: snapshots,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      const contractId = url.searchParams.get("contractId") ?? undefined;
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
      return sendJson(res, 200, {
        status: indexer.getStatus(),
        events: indexer.getRecentEvents(limit, contractId),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/reconciler/status") {
      const treasury = url.searchParams.get("treasury") ?? undefined;
      return sendJson(res, 200, {
        status: reconciler.getStatus(),
        records: reconciler.listRecords(50, treasury),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/treasuries/watch") {
      const body = JSON.parse(await readBody(req)) as { contractId?: string };
      if (!body.contractId) return sendJson(res, 400, { error: "contractId required" });
      indexer.watchContract(body.contractId);
      return sendJson(res, 200, {
        watched: indexer.getWatchedContracts(),
        watchedTreasuries: indexer.getWatchedTreasuries(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/webhooks") {
      const treasury = url.searchParams.get("treasury") ?? undefined;
      return sendJson(res, 200, {
        endpoints: webhooks.listEndpoints(treasury),
        deliveries: webhooks.listDeliveries(treasury, 50),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/webhooks") {
      const body = JSON.parse(await readBody(req)) as {
        treasuryId?: string;
        url?: string;
        ownerAddress?: string;
        timestamp?: number;
        signature?: string;
      };
      if (
        !body.treasuryId ||
        !body.url ||
        !body.ownerAddress ||
        typeof body.timestamp !== "number" ||
        !body.signature
      ) {
        return sendJson(res, 400, {
          error:
            "treasuryId, url, ownerAddress, timestamp, and owner wallet signature are required",
        });
      }
      const created = await webhooks.registerEndpoint({
        treasuryId: body.treasuryId,
        url: body.url,
        ownerAddress: body.ownerAddress,
        timestamp: body.timestamp,
        signature: body.signature,
      });
      // Ensure indexer watches this treasury for future webhook deliveries
      indexer.watchContract(body.treasuryId);
      return sendJson(res, 201, {
        endpoint: created.endpoint,
        secret: created.secret,
        notice: "Save this whsec_ signing secret now — it will not be shown again.",
      });
    }

    if (req.method === "POST" && url.pathname === "/api/webhooks/test") {
      const body = JSON.parse(await readBody(req)) as {
        endpointId?: string;
        url?: string;
        treasuryId?: string;
      };
      const clientIp =
        (typeof req.headers["x-forwarded-for"] === "string"
          ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
          : undefined) ??
        req.socket.remoteAddress ??
        "unknown";
      const result = await webhooks.sendTestEvent({
        clientIp,
        endpointId: body.endpointId,
        url: body.url,
        treasuryId: body.treasuryId,
      });
      return sendJson(res, 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/stream") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": cfg.corsOrigin,
      });
      res.write(`event: status\ndata: ${JSON.stringify(indexer.getStatus())}\n\n`);
      const unsub = indexer.subscribe((evt) => {
        res.write(`event: trellis_event\ndata: ${JSON.stringify(evt)}\n\n`);
      });
      req.on("close", () => unsub());
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/cctp/track") {
      const body = JSON.parse(await readBody(req)) as {
        sourceDomain?: number;
        evmTxHash?: string;
      };
      if (body.sourceDomain === undefined || !body.evmTxHash) {
        return sendJson(res, 400, { error: "sourceDomain and evmTxHash required" });
      }
      const status = await irisWorker.trackBurn(body.sourceDomain, body.evmTxHash);
      return sendJson(res, 200, status);
    }

    if (req.method === "GET" && url.pathname === "/api/cctp/list") {
      return sendJson(res, 200, { transfers: irisWorker.listTracked() });
    }

    if (req.method === "POST" && url.pathname === "/api/relayer/sponsor") {
      const ip = req.socket.remoteAddress ?? "unknown";
      relayer.checkRateLimit(ip);
      const body = JSON.parse(await readBody(req)) as { signedXdr?: string };
      if (!body.signedXdr) return sendJson(res, 400, { error: "signedXdr required" });
      const result = await relayer.sponsorSignedTransaction(body.signedXdr);
      return sendJson(res, 200, result);
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal server error";
    const status =
      /Invalid|required|expired|blocked|not allowed|https|owner|signature|Rate limit/i.test(msg)
        ? 400
        : 500;
    sendJson(res, status, { error: msg });
  }
});

server.listen(cfg.port, () => {
  console.log(
    `[trellis-api] listening on http://0.0.0.0:${cfg.port} (relayer=${relayer.getMode()}, reconciler=${reconciler.isEnabled() ? "enabled" : "standby"})`
  );
});
