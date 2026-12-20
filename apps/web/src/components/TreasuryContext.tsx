"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { Address, xdr } from "@stellar/stellar-sdk";
import { MUXPAY_CONFIG, simulateContractRead } from "@/lib/contracts";
import { useWallet } from "@/components/WalletContext";

export interface LiveTreasuryConfig {
  owner: string;
  paused: boolean;
  settlementSeq: number;
  version: number;
  pqEnabled: boolean;
  pqNonce: bigint;
}

export interface LiveSplitLeg {
  recipient: string;
  bps: number;
}

interface TreasuryContextValue {
  activeTreasuryId: string;
  isDemoTreasury: boolean;
  isOwner: boolean;
  userTreasuries: string[];
  config: LiveTreasuryConfig | null;
  rule1Legs: LiveSplitLeg[] | null;
  loading: boolean;
  selectTreasury: (id: string) => void;
  refreshTreasury: () => Promise<void>;
  registerDeployedTreasury: (newTreasuryId: string) => void;
}

const TreasuryContext = createContext<TreasuryContextValue>({
  activeTreasuryId: MUXPAY_CONFIG.demoTreasuryId,
  isDemoTreasury: true,
  isOwner: false,
  userTreasuries: [],
  config: null,
  rule1Legs: null,
  loading: false,
  selectTreasury: () => {},
  refreshTreasury: async () => {},
  registerDeployedTreasury: () => {},
});

export function TreasuryProvider({ children }: { children: React.ReactNode }) {
  const { address } = useWallet();
  const [activeTreasuryId, setActiveTreasuryId] = useState<string>(
    MUXPAY_CONFIG.demoTreasuryId
  );
  const [userTreasuries, setUserTreasuries] = useState<string[]>([]);
  const [config, setConfig] = useState<LiveTreasuryConfig | null>(null);
  const [rule1Legs, setRule1Legs] = useState<LiveSplitLeg[] | null>(null);
  const [loading, setLoading] = useState(false);

  // When wallet connects, fetch any personal treasuries deployed by this user via MuxPayFactory
  useEffect(() => {
    if (!address) {
      setUserTreasuries([]);
      setActiveTreasuryId(MUXPAY_CONFIG.demoTreasuryId);
      return;
    }

    let cancelled = false;
    const loadMerchantTreasuries = async () => {
      try {
        const list = (await simulateContractRead(
          MUXPAY_CONFIG.factoryId,
          "get_merchant_treasuries",
          [Address.fromString(address).toScVal()]
        )) as string[];
        if (cancelled) return;
        const clean = Array.isArray(list) ? list : [];
        setUserTreasuries(clean);
        if (clean.length > 0) {
          setActiveTreasuryId(clean[clean.length - 1]!);
        }
      } catch {
        // Keep demo treasury if RPC hiccups
      }
    };
    void loadMerchantTreasuries();
    return () => {
      cancelled = true;
    };
  }, [address]);

  const refreshTreasury = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRaw, ruleRaw] = await Promise.all([
        simulateContractRead(activeTreasuryId, "config") as Promise<{
          owner: string;
          paused: boolean;
          settlement_seq: bigint;
          version: number;
          pq_public_key?: Uint8Array | null;
          pq_nonce?: bigint | null;
        }>,
        simulateContractRead(activeTreasuryId, "get_split_rule", [
          xdr.ScVal.scvU32(1),
        ]).catch(() => null) as Promise<{
          legs?: Array<{ recipient: string; bps: number }>;
        } | null>,
      ]);

      setConfig({
        owner: String(cfgRaw.owner),
        paused: Boolean(cfgRaw.paused),
        settlementSeq: Number(cfgRaw.settlement_seq ?? 0n),
        version: Number(cfgRaw.version ?? 2),
        pqEnabled: Boolean(cfgRaw.pq_public_key && cfgRaw.pq_public_key.length > 0),
        pqNonce: BigInt(cfgRaw.pq_nonce ?? 0n),
      });

      if (ruleRaw && Array.isArray(ruleRaw.legs) && ruleRaw.legs.length > 0) {
        setRule1Legs(
          ruleRaw.legs.map((l) => ({
            recipient: String(l.recipient),
            bps: Number(l.bps),
          }))
        );
      } else {
        setRule1Legs(null);
      }
    } catch {
      setConfig(null);
      setRule1Legs(null);
    } finally {
      setLoading(false);
    }
  }, [activeTreasuryId]);

  useEffect(() => {
    void refreshTreasury();
  }, [refreshTreasury]);

  const registerDeployedTreasury = useCallback((newId: string) => {
    setUserTreasuries((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
    setActiveTreasuryId(newId);
  }, []);

  const isDemoTreasury = activeTreasuryId === MUXPAY_CONFIG.demoTreasuryId;
  const isOwner = Boolean(
    address && config?.owner && address.toUpperCase() === config.owner.toUpperCase()
  );

  return (
    <TreasuryContext.Provider
      value={{
        activeTreasuryId,
        isDemoTreasury,
        isOwner,
        userTreasuries,
        config,
        rule1Legs,
        loading,
        selectTreasury: setActiveTreasuryId,
        refreshTreasury,
        registerDeployedTreasury,
      }}
    >
      {children}
    </TreasuryContext.Provider>
  );
}

export function useTreasury() {
  return useContext(TreasuryContext);
}
