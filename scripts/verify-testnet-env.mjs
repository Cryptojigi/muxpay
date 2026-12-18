import { Asset, Contract, Keypair, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { STELLAR_TESTNET } from "../packages/sdk/dist/index.js";

const server = new rpc.Server(STELLAR_TESTNET.rpcUrl);
const xlmSac = Asset.native().contractId(STELLAR_TESTNET.networkPassphrase);
console.log("Verified Testnet XLM SAC:", xlmSac);
console.log("Verified Testnet USDC SAC:", STELLAR_TESTNET.usdcSac);

// Simulate read-only queries on Circle CCTP TokenMessengerMinter for Domain 0 (Eth Sepolia) and Domain 6 (Base Sepolia)
const dummySource = Keypair.random().publicKey();
const account = {
  accountId: () => dummySource,
  sequenceNumber: () => "0",
  incrementSequenceNumber: () => {},
};

async function simRead(contractId, method, args) {
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: STELLAR_TESTNET.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationSuccess(sim) && sim.result) {
    return scValToNative(sim.result.retval);
  }
  return { error: "error" in sim ? sim.error : "simulation failed" };
}

// Check Reflector CEX/DEX XLM & USDC live prices
const reflXlm = await simRead(STELLAR_TESTNET.reflectorCexDex, "lastprice", [
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("XLM")]),
]);
const reflUsdc = await simRead(STELLAR_TESTNET.reflectorCexDex, "lastprice", [
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("USDC")]),
]);
console.log("Live Reflector CEX/DEX XLM:", reflXlm);
console.log("Live Reflector CEX/DEX USDC:", reflUsdc);

// Check RedStone Multi-Feed XLM & USDC live prices
const redXlm = await simRead(STELLAR_TESTNET.redstoneMultiFeed, "read_price_data_for_feed", [
  xdr.ScVal.scvString("XLM"),
]);
const redUsdc = await simRead(STELLAR_TESTNET.redstoneMultiFeed, "read_price_data_for_feed", [
  xdr.ScVal.scvString("USDC"),
]);
console.log("Live RedStone XLM:", redXlm);
console.log("Live RedStone USDC:", redUsdc);

// Check Circle CCTP RemoteTokenMessenger for Domain 0 (Eth Sepolia) and Domain 6 (Base Sepolia)
const remote0 = await simRead(STELLAR_TESTNET.cctpTokenMessengerMinter, "remote_token_messenger", [
  xdr.ScVal.scvU32(0),
]);
const remote6 = await simRead(STELLAR_TESTNET.cctpTokenMessengerMinter, "remote_token_messenger", [
  xdr.ScVal.scvU32(6),
]);
console.log("Live CCTP RemoteTokenMessenger Domain 0 (Eth Sepolia):", remote0);
console.log("Live CCTP RemoteTokenMessenger Domain 6 (Base Sepolia):", remote6);
