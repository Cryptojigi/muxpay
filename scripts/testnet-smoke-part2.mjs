import fs from "node:fs";
import { execFileSync } from "node:child_process";
import {
  createVirtualAddress,
  generateMlDsa65Keypair,
  MuxKind,
  signMlDsa65PolicyPayload,
} from "../packages/sdk/dist/index.js";

const envText = fs.readFileSync("live-smoke.env", "utf8");
const envMap = Object.fromEntries(
  envText
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.indexOf("=");
      return [line.slice(0, idx), line.slice(idx + 1).trim()];
    })
);

const treasuryId = envMap.LIVE_TREASURY_ID;
const muxId = BigInt(envMap.LIVE_INVOICE_MUX_ID);

// 1. Compute real CAP-84 W... address for Invoice #1042
const { wAddress } = createVirtualAddress(treasuryId, MuxKind.Invoice, 1, 1042n);
console.log("Verified W... Address:", wAddress, "raw mux_id:", muxId.toString());

// 2. Generate real NIST FIPS 204 ML-DSA-65 keypair (1,952B PK)
const kp = generateMlDsa65Keypair();
console.log("Generated ML-DSA-65 publicKey bytes:", kp.publicKey.length);

// 3. Execute settle_muxed (W...) + enable_pq_guard + fetch exact payload via WSL stellar-cli
const out1 = execFileSync(
  "wsl",
  [
    "--",
    "bash",
    "/mnt/c/Users/Ike/.gemini/antigravity/scratch/muxpay/scripts/testnet-smoke-part2.sh",
    wAddress,
    kp.publicKeyHex,
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
);
console.log(out1);

const match = out1.match(/PQ_PAYLOAD_HEX=([0-9a-fA-F]+)/);
if (!match) {
  throw new Error("Could not extract PQ_PAYLOAD_HEX from contract simulation");
}
const payloadBytes = Buffer.from(match[1], "hex");
const sig = signMlDsa65PolicyPayload(payloadBytes, kp.secretKey);
const sigHex = Buffer.from(sig).toString("hex");
console.log("Signed ML-DSA-65 signature bytes:", sig.length, "with FIPS 204 context MUXPAY_PQ_V2");

// 4. Submit LIVE CAP-87 upsert_split_rule_pq to Stellar Protocol 30 Testnet!
const deployer = "GCNVTJKMJHX5AKLK7H4YLL6JTHJTCAKV6TJPGEW534VRUNSVQNQND26M";
const newLegs = JSON.stringify([
  { recipient: deployer, bps: 8000 },
  { recipient: envMap.TAX_ADDR, bps: 1500 },
  { recipient: envMap.FEE_ADDR, bps: 500 },
]);

const out2 = execFileSync(
  "wsl",
  [
    "--",
    "/home/xynetech/.cargo/bin/stellar",
    "contract",
    "invoke",
    "--id",
    treasuryId,
    "--source",
    "muxpay-deployer",
    "--network",
    "testnet",
    "--",
    "upsert_split_rule_pq",
    "--rule_id",
    "1",
    "--legs",
    newLegs,
    "--active",
    "true",
    "--expected_nonce",
    "0",
    "--pq_signature",
    sigHex,
  ],
  { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
);
console.log("=== 9. LIVE CAP-87 ML-DSA-65 POLICY UPDATE RESULT ===");
console.log("Next PQ Nonce returned on-chain:", out2.trim());
