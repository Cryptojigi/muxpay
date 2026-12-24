"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { TRELLIS_CONFIG, simulateContractRead } from "@/lib/contracts";
import { useWallet } from "@/components/WalletContext";

const ACTIVE_TREASURY_STORAGE_KEY = "trellis_active_treasury_v1";
const LEGACY_ACTIVE_TREASURY_STORAGE_KEY = "muxpay_active_treasury_v1";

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
  activeTreasuryId: TRELLIS_CONFIG.demoTreasuryId,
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
  const [activeTreasuryId, setActiveTreasuryIdState] = useState<string>(
    TRELLIS_CONFIG.demoTreasuryId
  );
  const [userTreasuries, setUserTreasuries] = useState<string[]>([]);
  const [config, setConfig] = useState<LiveTreasuryConfig | null>(null);
  const [rule1Legs, setRule1Legs] = useState<LiveSplitLeg[] | null>(null);
  const [loading, setLoading] = useState(false);
  const refreshSeqRef = useRef(0);
  const userManuallySelectedRef = useRef(false);

  const selectTreasury = useCallback((id: string) => {
    userManuallySelectedRef.current = true;
    setActiveTreasuryIdState(id);
    try {
      window.localStorage.setItem(ACTIVE_TREASURY_STORAGE_KEY, id);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Restore last viewed treasury on mount so refreshes stay pinned to the same treasury
  useEffect(() => {
    try {
      const saved =
        window.localStorage.getItem(ACTIVE_TREASURY_STORAGE_KEY) ||
        window.localStorage.getItem(LEGACY_ACTIVE_TREASURY_STORAGE_KEY);
      if (saved && StrKey.isValidContract(saved)) {
        userManuallySelectedRef.current = true;
        setActiveTreasuryIdState(saved);
      }
    } catch {
      // Ignore
    }
  }, []);

  // When wallet connects, fetch any personal treasuries deployed by this user via Trellis Factory
  useEffect(() => {
    if (!address) {
      setUserTreasuries([]);
      return;
    }

    let cancelled = false;
    const loadMerchantTreasuries = async () => {
      try {
        const list = (await simulateContractRead(
          TRELLIS_CONFIG.factoryId,
          "get_merchant_treasuries",
          [Address.fromString(address).toScVal()]
        )) as string[];
        if (cancelled) return;
        const clean = Array.isArray(list) ? list : [];
        setUserTreasuries(clean);
        if (clean.length > 0 && !userManuallySelectedRef.current) {
          const latest = clean[clean.length - 1]!;
          setActiveTreasuryIdState(latest);
          try {
            window.localStorage.setItem(ACTIVE_TREASURY_STORAGE_KEY, latest);
          } catch {
            // Ignore
          }
        }
      } catch {
        // Keep current treasury if RPC hiccups
      }
    };
    void loadMerchantTreasuries();
    return () => {
      cancelled = true;
    };
  }, [address]);

  const refreshTreasury = useCallback(async () => {
    const reqId = ++refreshSeqRef.current;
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

      if (reqId !== refreshSeqRef.current) return;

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
      if (reqId !== refreshSeqRef.current) return;
      setConfig(null);
      setRule1Legs(null);
    } finally {
      if (reqId === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeTreasuryId]);

  useEffect(() => {
    void refreshTreasury();
  }, [refreshTreasury]);

  const registerDeployedTreasury = useCallback(
    (newId: string) => {
      setUserTreasuries((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
      selectTreasury(newId);
    },
    [selectTreasury]
  );

  const isDemoTreasury = activeTreasuryId === TRELLIS_CONFIG.demoTreasuryId;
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
        selectTreasury,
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
