import { STELLAR_TESTNET } from "@muxpay/sdk";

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
  usdcSacId: string;
  xlmSacId: string;
  circleIrisApiUrl: string;
  relayerSignerSecret: string;
  ozRelayerApiUrl: string;
  ozRelayerApiKey: string;
  stateFile: string;
}

export function loadConfig(): ApiConfig {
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
    factoryContractId: process.env.FACTORY_CONTRACT_ID ?? "",
    oracleGuardContractId: process.env.ORACLE_GUARD_CONTRACT_ID ?? "",
    cctpAdapterContractId: process.env.CCTP_ADAPTER_CONTRACT_ID ?? "",
    usdcSacId: process.env.USDC_SAC_ID ?? STELLAR_TESTNET.usdcSac,
    xlmSacId: process.env.XLM_SAC_ID ?? "",
    circleIrisApiUrl:
      process.env.CIRCLE_IRIS_API_URL ?? STELLAR_TESTNET.circleIrisSandboxUrl,
    relayerSignerSecret: process.env.RELAYER_SIGNER_SECRET ?? "",
    ozRelayerApiUrl: process.env.OZ_RELAYER_API_URL ?? "",
    ozRelayerApiKey: process.env.OZ_RELAYER_API_KEY ?? "",
    stateFile: process.env.INDEXER_STATE_FILE ?? "./data/muxpay-indexer-state.json",
  };
}
