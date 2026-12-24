"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { TRELLIS_CONFIG } from "@/lib/contracts";

const WALLET_SESSION_KEY = "trellis_wallet_session_v1";
const LEGACY_WALLET_SESSION_KEY = "muxpay_wallet_session_v1";

interface SavedWalletSession {
  address: string;
  walletId?: string;
}

interface WalletContextValue {
  address: string | null;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<string>;
  disconnect: () => void;
  fundFriendbot: () => Promise<string>;
  signTransaction: (txXdr: string) => Promise<string>;
  signMessage: (message: string) => Promise<string>;
}

const WalletContext = createContext<WalletContextValue>({
  address: null,
  connecting: false,
  error: null,
  connect: async () => "",
  disconnect: () => {},
  fundFriendbot: async () => "",
  signTransaction: async () => "",
  signMessage: async () => "",
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kitInitializedRef = useRef(false);
  const savedWalletIdRef = useRef<string | undefined>(undefined);

  const ensureKit = useCallback(async (preferredWalletId?: string) => {
    const { StellarWalletsKit, Networks } = await import(
      "@creit.tech/stellar-wallets-kit"
    );
    if (!kitInitializedRef.current) {
      const { defaultModules } = await import(
        "@creit.tech/stellar-wallets-kit/modules/utils"
      );
      StellarWalletsKit.init({
        network: Networks.TESTNET,
        modules: defaultModules(),
        selectedWalletId: preferredWalletId || savedWalletIdRef.current,
      });
      kitInitializedRef.current = true;
    } else if (preferredWalletId) {
      try {
        StellarWalletsKit.setWallet(preferredWalletId);
      } catch {
        // Ignore unknown wallet ID
      }
    }
    return StellarWalletsKit;
  }, []);

  // Restore connected wallet session on page reload so refreshes NEVER log the user out
  useEffect(() => {
    try {
      const raw =
        window.localStorage.getItem(WALLET_SESSION_KEY) ||
        window.localStorage.getItem(LEGACY_WALLET_SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SavedWalletSession;
      if (parsed?.address && parsed.address.startsWith("G")) {
        savedWalletIdRef.current = parsed.walletId;
        setAddress(parsed.address);
        // Pre-warm StellarWalletsKit with the previously selected wallet module (e.g. "varial")
        void ensureKit(parsed.walletId);
      }
    } catch {
      // Ignore malformed storage
    }
  }, [ensureKit]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const StellarWalletsKit = await ensureKit();
      const { address: pubKey } = await StellarWalletsKit.authModal();
      let walletId: string | undefined;
      try {
        walletId = StellarWalletsKit.selectedModule?.productId;
      } catch {
        walletId = undefined;
      }
      savedWalletIdRef.current = walletId;
      setAddress(pubKey);
      try {
        window.localStorage.setItem(
          WALLET_SESSION_KEY,
          JSON.stringify({ address: pubKey, walletId } satisfies SavedWalletSession)
        );
      } catch {
        // Ignore quota errors
      }
      return pubKey;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Install Varial (Freighter) or MetaMask to connect.";
      setError(msg);
      throw err;
    } finally {
      setConnecting(false);
    }
  }, [ensureKit]);

  const disconnect = useCallback(() => {
    setAddress(null);
    setError(null);
    savedWalletIdRef.current = undefined;
    try {
      window.localStorage.removeItem(WALLET_SESSION_KEY);
      window.localStorage.removeItem(LEGACY_WALLET_SESSION_KEY);
    } catch {
      // Ignore
    }
    void import("@creit.tech/stellar-wallets-kit")
      .then(({ StellarWalletsKit }) => StellarWalletsKit.disconnect())
      .catch(() => {});
  }, []);

  const fundFriendbot = useCallback(async () => {
    if (!address) throw new Error("Connect a Stellar wallet first.");
    const res = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`
    );
    if (!res.ok) {
      const text = await res.text();
      if (text.includes("createAccountAlreadyExist")) {
        return "Account is already funded on Stellar Testnet.";
      }
      throw new Error(`Friendbot error (${res.status})`);
    }
    return `Funded ${address.slice(0, 8)}… with free Stellar Testnet XLM.`;
  }, [address]);

  const signTransaction = useCallback(
    async (txXdr: string) => {
      if (!address) {
        throw new Error("Connect your Stellar wallet before signing.");
      }
      const StellarWalletsKit = await ensureKit(savedWalletIdRef.current);
      // If user refreshed and selectedModule wasn't set yet, re-select saved wallet or default to varial
      try {
        void StellarWalletsKit.selectedModule;
      } catch {
        StellarWalletsKit.setWallet(savedWalletIdRef.current || "varial");
      }
      const { signedTxXdr } = await StellarWalletsKit.signTransaction(txXdr, {
        networkPassphrase: TRELLIS_CONFIG.networkPassphrase,
        address,
      });
      if (!signedTxXdr) {
        throw new Error("Wallet did not return a signed transaction.");
      }
      return signedTxXdr;
    },
    [address, ensureKit]
  );

  const signMessage = useCallback(
    async (message: string) => {
      if (!address) {
        throw new Error("Connect your Stellar wallet before signing.");
      }
      const StellarWalletsKit = await ensureKit(savedWalletIdRef.current);
      try {
        void StellarWalletsKit.selectedModule;
      } catch {
        StellarWalletsKit.setWallet(savedWalletIdRef.current || "varial");
      }
      const { signedMessage } = await StellarWalletsKit.signMessage(message, {
        address,
        networkPassphrase: TRELLIS_CONFIG.networkPassphrase,
      });
      if (!signedMessage) {
        throw new Error("Wallet did not return a signed message.");
      }
      return signedMessage;
    },
    [address, ensureKit]
  );

  return (
    <WalletContext.Provider
      value={{
        address,
        connecting,
        error,
        connect,
        disconnect,
        fundFriendbot,
        signTransaction,
        signMessage,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
