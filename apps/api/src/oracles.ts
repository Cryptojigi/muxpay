import { Contract, Keypair, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { STELLAR_TESTNET } from "@trellis/sdk";
import type { ApiConfig } from "./config.js";

export interface LiveOraclePairSnapshot {
  pair: "XLM_USD" | "USDC_USD";
  reflector: {
    priceUsd: number | null;
    timestampSecs: number | null;
    ageSecs: number | null;
    error?: string;
  };
  redstone: {
    priceUsd: number | null;
    timestampSecs: number | null;
    ageSecs: number | null;
    error?: string;
  };
  medianUsd: number | null;
  spreadBps: number | null;
  quorumMet: boolean;
  checkedAt: string;
}

const dummySource = Keypair.random().publicKey();
const dummyAccount = {
  accountId: () => dummySource,
  sequenceNumber: () => "0",
  incrementSequenceNumber: () => {},
};

async function simulateRead(
  server: rpc.Server,
  networkPassphrase: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<unknown> {
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(dummyAccount, {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationSuccess(sim) && sim.result) {
    return scValToNative(sim.result.retval);
  }
  throw new Error("error" in sim ? sim.error : "Oracle simulation failed");
}

async function fetchPairSnapshot(
  server: rpc.Server,
  networkPassphrase: string,
  symbol: "XLM" | "USDC"
): Promise<LiveOraclePairSnapshot> {
  const nowSecs = Math.floor(Date.now() / 1000);
  const pair: "XLM_USD" | "USDC_USD" = symbol === "XLM" ? "XLM_USD" : "USDC_USD";

  let reflPrice: number | null = null;
  let reflTs: number | null = null;
  let reflErr: string | undefined;

  let redPrice: number | null = null;
  let redTs: number | null = null;
  let redErr: string | undefined;

  await Promise.all([
    simulateRead(server, networkPassphrase, STELLAR_TESTNET.reflectorCexDex, "lastprice", [
      xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]),
    ])
      .then((raw) => {
        const obj = raw as { price: bigint; timestamp: bigint } | null;
        if (obj) {
          reflPrice = Number(obj.price) / 1e14;
          reflTs = Number(obj.timestamp);
        }
      })
      .catch((e: unknown) => {
        reflErr = e instanceof Error ? e.message : String(e);
      }),

    simulateRead(
      server,
      networkPassphrase,
      STELLAR_TESTNET.redstoneMultiFeed,
      "read_price_data_for_feed",
      [xdr.ScVal.scvString(symbol)]
    )
      .then((raw) => {
        const obj = raw as { price: bigint; package_timestamp: bigint } | null;
        if (obj) {
          redPrice = Number(obj.price) / 1e8;
          // Normalize RedStone millisecond timestamp -> seconds!
          redTs = Math.floor(Number(obj.package_timestamp) / 1000);
        }
      })
      .catch((e: unknown) => {
        redErr = e instanceof Error ? e.message : String(e);
      }),
  ]);

  const rawPrices: Array<number | null> = [reflPrice, redPrice];
  const prices = rawPrices.filter((v): v is number => v !== null && v > 0);
  const medianUsd =
    prices.length === 2
      ? (prices[0]! + prices[1]!) / 2
      : prices.length === 1
        ? prices[0]!
        : null;

  let spreadBps: number | null = null;
  if (reflPrice && redPrice && medianUsd) {
    const diff = Math.abs(reflPrice - redPrice);
    spreadBps = Math.ceil((diff / medianUsd) * 10_000);
  }

  return {
    pair,
    reflector: {
      priceUsd: reflPrice,
      timestampSecs: reflTs,
      ageSecs: reflTs !== null ? Math.max(0, nowSecs - reflTs) : null,
      error: reflErr,
    },
    redstone: {
      priceUsd: redPrice,
      timestampSecs: redTs,
      ageSecs: redTs !== null ? Math.max(0, nowSecs - redTs) : null,
      error: redErr,
    },
    medianUsd,
    spreadBps,
    quorumMet: prices.length >= 2,
    checkedAt: new Date().toISOString(),
  };
}

export async function getLiveOracleSnapshots(cfg: ApiConfig): Promise<LiveOraclePairSnapshot[]> {
  const server = new rpc.Server(cfg.rpcUrl);
  return Promise.all([
    fetchPairSnapshot(server, cfg.networkPassphrase, "XLM"),
    fetchPairSnapshot(server, cfg.networkPassphrase, "USDC"),
  ]);
}
