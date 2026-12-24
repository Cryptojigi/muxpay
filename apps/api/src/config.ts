import { STELLAR_TESTNET } from "@trellis/sdk";

export interface ApiConfig {
  port: number;
  corsOrigin: string;
  rpcUrl: string;
  eventsRpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  factoryContractId: string;
  oracleGuardContractId: string;
  cctpAdapterContractId: string;
  demoTreasuryContractId: string;
  usdcSacId: string;
  xlmSacId: string;
  circleIrisApiUrl: string;
  relayerSignerSecret: string;
  ozRelayerApiUrl: string;
  ozRelayerApiKey: string;
  reconcilerSecret: string;
  reconcileTreasuries: string[];
  allowLocalWebhooks: boolean;
  stateFile: string;
  reconcilerStateFile: string;
  webhooksStateFile: string;
}

export function loadConfig(): ApiConfig {
  const demoTreasuryContractId =
    process.env.DEMO_TREASURY_CONTRACT_ID ||
    "CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ";
  const reconcileListRaw =
    process.env.RECONCILE_TREASURIES ?? demoTreasuryContractId;
  const reconcileTreasuries = reconcileListRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: Number(process.env.PORT ?? 4001),
    corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
    rpcUrl: process.env.STELLAR_RPC_URL ?? STELLAR_TESTNET.rpcUrl,
    eventsRpcUrl:
      process.env.STELLAR_EVENTS_RPC_URL ||
      process.env.STELLAR_RPC_URL ||
      STELLAR_TESTNET.rpcUrl,
    horizonUrl: process.env.STELLAR_HORIZON_URL ?? STELLAR_TESTNET.horizonUrl,
    networkPassphrase:
      process.env.STELLAR_NETWORK_PASSPHRASE ?? STELLAR_TESTNET.networkPassphrase,
    factoryContractId:
      process.env.FACTORY_CONTRACT_ID ||
      "CCYMKTH7RI5CKELOHANWQ5OS5VX6FYFMEO3POQLWQJZNPDOFK524AAKF",
    oracleGuardContractId:
      process.env.ORACLE_GUARD_CONTRACT_ID ||
      "CB5TP4F2U3CPG62ZKXRWZEEETPFGOWWW6SCNBAD2MRGXQMW5V2H5OJS3",
    cctpAdapterContractId:
      process.env.CCTP_ADAPTER_CONTRACT_ID ||
      "CBULRX6DYI42LAHRN2AVCHTZEQ2PZ4547DAFCUKTIZOVZKKU4MSAVBCV",
    demoTreasuryContractId,
    usdcSacId: process.env.USDC_SAC_ID || STELLAR_TESTNET.usdcSac,
    xlmSacId:
      process.env.XLM_SAC_ID ||
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    circleIrisApiUrl:
      process.env.CIRCLE_IRIS_API_URL ?? STELLAR_TESTNET.circleIrisSandboxUrl,
    relayerSignerSecret: process.env.RELAYER_SIGNER_SECRET ?? "",
    ozRelayerApiUrl: process.env.OZ_RELAYER_API_URL ?? "",
    ozRelayerApiKey: process.env.OZ_RELAYER_API_KEY ?? "",
    reconcilerSecret: process.env.RECONCILER_SECRET ?? "",
    reconcileTreasuries,
    allowLocalWebhooks: process.env.ALLOW_LOCAL_WEBHOOKS === "true",
    stateFile: process.env.INDEXER_STATE_FILE ?? "./data/trellis-indexer-state.json",
    reconcilerStateFile:
      process.env.RECONCILER_STATE_FILE ?? "./data/trellis-reconciler-state.json",
    webhooksStateFile:
      process.env.WEBHOOKS_STATE_FILE ?? "./data/trellis-webhooks-state.json",
  };
}
