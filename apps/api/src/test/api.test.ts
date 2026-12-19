import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../config.js";
import { inspectAssetSafety } from "../horizon.js";
import { getLiveOracleSnapshots } from "../oracles.js";

test("Horizon Asset Safety Inspector verifies native XLM & live Testnet USDC flags", async () => {
  const cfg = loadConfig();

  const xlm = await inspectAssetSafety(cfg.horizonUrl, cfg.networkPassphrase, "XLM", null);
  assert.equal(xlm.isNative, true);
  assert.equal(xlm.riskLevel, "LOW");
  assert.equal(xlm.sacContractId, "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");

  // Official Circle Testnet USDC issuer
  const usdcIssuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
  const usdc = await inspectAssetSafety(cfg.horizonUrl, cfg.networkPassphrase, "USDC", usdcIssuer);
  assert.equal(usdc.sacContractId, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  assert.equal(typeof usdc.flags.authClawbackEnabled, "boolean");
  console.log("LIVE_USDC_SAFETY:", { sac: usdc.sacContractId, flags: usdc.flags, risk: usdc.riskLevel });
});

test("Live Multi-Oracle telemetry returns live Reflector + RedStone XLM/USD & USDC/USD quorum", async () => {
  const cfg = loadConfig();
  const snaps = await getLiveOracleSnapshots(cfg);
  assert.equal(snaps.length, 2);
  for (const s of snaps) {
    assert.equal(s.quorumMet, true, `Expected 2-provider quorum for ${s.pair}`);
    assert.ok(s.medianUsd !== null && s.medianUsd > 0);
    assert.ok(s.spreadBps !== null && s.spreadBps < 500);
  }
  console.log("LIVE_ORACLE_SNAPSHOTS:", snaps);
});
