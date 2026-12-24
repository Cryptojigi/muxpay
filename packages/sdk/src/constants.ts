/**
 * Verified live Stellar Protocol 30 ("Bell") Testnet infrastructure addresses.
 * Audited directly against live Testnet Wasm binaries and transactions on Dec 17, 2026.
 */
export const STELLAR_TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  friendbotUrl: "https://friendbot.stellar.org",

  /** Circle Testnet USDC Stellar Asset Contract (7 decimals). */
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",

  /** Verified Stellar Testnet native XLM SAC (7 decimals). */
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",

  /** Reflector Network Public Oracles (SEP-40, 14 decimals, timestamps in SECONDS, 300s resolution). */
  reflectorCexDex: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  reflectorFiat: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",

  /** RedStone Multi-Feed Adapter (U256 8 decimals, package_timestamp in MILLISECONDS). */
  redstoneMultiFeed: "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",

  /** Circle CCTP V2 Domain 27 Testnet contracts. */
  cctpDomain: 27,
  cctpTokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  cctpMessageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  circleIrisSandboxUrl: "https://iris-api-sandbox.circle.com",
} as const;

export const EVM_CCTP_DOMAINS = {
  ethereumSepolia: {
    domain: 0,
    chainId: 11155111,
    name: "Ethereum Sepolia",
    tokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  },
  baseSepolia: {
    domain: 6,
    chainId: 84532,
    name: "Base Sepolia",
    tokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  },
} as const;

/**
 * Canonical NIST FIPS 204 domain-separation context string matching the deployed
 * Protocol 30 v2 treasury contract (`contracts/muxpay-treasury-v2`).
 * Wire value MUST remain `"MUXPAY_PQ_V2"` for live on-chain verification compatibility.
 */
export const TRELLIS_PQ_CONTEXT_STRING = "MUXPAY_PQ_V2";
export const MUXPAY_PQ_CONTEXT_STRING = TRELLIS_PQ_CONTEXT_STRING;

/**
 * Canonical 8-byte CCTP V2 hookData magic header matching the deployed
 * Stellar Domain 27 adapter contract (`contracts/muxpay-cctp-adapter`).
 * Wire value MUST remain `"MUXPAY01"` for live on-chain verification compatibility.
 */
export const TRELLIS_CCTP_HOOK_MAGIC = "MUXPAY01";
export const MUXPAY_CCTP_HOOK_MAGIC = TRELLIS_CCTP_HOOK_MAGIC;
