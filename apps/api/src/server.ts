import http from "node:http";
import { loadConfig } from "./config.js";
import { inspectAssetSafety } from "./horizon.js";
import { HybridEventIndexer } from "./indexer.js";
import { CircleIrisWorker } from "./iris.js";
import { getLiveOracleSnapshots } from "./oracles.js";
import { FeeSponsorRelayer } from "./relayer.js";

const cfg = loadConfig();
const indexer = new HybridEventIndexer(cfg);
const irisWorker = new CircleIrisWorker(cfg);
const relayer = new FeeSponsorRelayer(cfg);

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
        service: "muxpay-api",
        indexer: indexer.getStatus(),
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

    if (req.method === "POST" && url.pathname === "/api/treasuries/watch") {
      const body = JSON.parse(await readBody(req)) as { contractId?: string };
      if (!body.contractId) return sendJson(res, 400, { error: "contractId required" });
      indexer.watchContract(body.contractId);
      return sendJson(res, 200, { watched: indexer.getWatchedContracts() });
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
        res.write(`event: muxpay_event\ndata: ${JSON.stringify(evt)}\n\n`);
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
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : "Internal server error",
    });
  }
});

server.listen(cfg.port, () => {
  console.log(`[muxpay-api] listening on http://0.0.0.0:${cfg.port} (relayer=${relayer.getMode()})`);
});
