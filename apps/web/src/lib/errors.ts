/**
 * Translates raw Soroban contract errors (#100-#417), wallet errors, and RPC errors
 * into clear, human-friendly messages with actionable next steps.
 */
export interface FriendlyError {
  title: string;
  message: string;
  hint?: string;
}

const CONTRACT_ERROR_MAP: Record<number, FriendlyError> = {
  103: {
    title: "Rate Service Temporarily Paused",
    message: "Exchange rate checks are currently paused for safety.",
    hint: "Try again shortly or check the Rate Protection tab.",
  },
  107: {
    title: "Not Enough Live Price Sources",
    message: "Fewer than two independent price feeds responded in time.",
    hint: "Wait a few seconds for the next oracle update and retry.",
  },
  108: {
    title: "Price Protection Triggered",
    message:
      "The price sources disagreed by more than the allowed safety margin, so the payment was blocked to protect your funds.",
    hint: "Check Rate Protection to inspect live feed spreads.",
  },
  109: {
    title: "Exchange Rate Outdated",
    message: "One of the live price feeds is older than the allowed freshness limit.",
    hint: "Refresh live rates and retry once the feed updates.",
  },
  202: {
    title: "Not Authorized",
    message: "This action can only be approved by the treasury owner.",
    hint: "Make sure you connected the owner wallet for this treasury.",
  },
  203: {
    title: "Treasury Is Paused",
    message: "Incoming settlements are currently paused on this treasury.",
    hint: "Resume the treasury from Security & Upgrades before settling.",
  },
  207: {
    title: "Invalid Split Percentages",
    message: "Split percentages must be positive and add up to exactly 100%.",
    hint: "Adjust your recipients so the total equals 100.00%.",
  },
  210: {
    title: "Currency Not Enabled",
    message: "This token has not been approved in your Accepted Assets list.",
    hint: "Inspect and enable the currency under Accepted Assets first.",
  },
  213: {
    title: "Invoice Already Settled or Cancelled",
    message: "This payment link is no longer open for payment.",
    hint: "Create a new virtual account or invoice from Virtual Accounts.",
  },
  214: {
    title: "Invoice Expired",
    message: "The payment deadline for this invoice has passed.",
    hint: "Ask the merchant for a fresh payment link.",
  },
  215: {
    title: "Exchange Rate Moved",
    message: "The live exchange rate shifted past your maximum slippage limit.",
    hint: "Refresh the quote and confirm again.",
  },
  219: {
    title: "Deposit Already Reconciled",
    message: "This direct deposit has already been credited and split.",
  },
  220: {
    title: "No Unallocated Balance Available",
    message: "There are no new unallocated funds in the treasury to reconcile.",
  },
  223: {
    title: "Quantum-Safe Approval Required",
    message:
      "Quantum-Safe Protection is enabled on this treasury. Standard wallet signatures cannot change split rules.",
    hint: "Sign the policy update using your Quantum-Safe key under Security & Upgrades.",
  },
  412: {
    title: "Invalid Deposit Address",
    message: "The cross-chain routing payload did not contain a valid Trellis address.",
    hint: "Re-copy the payment address from Checkout Links.",
  },
};

export function translateError(err: unknown): FriendlyError {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "Something unexpected happened.";

  // Match Soroban HostError: Error(Contract, #NNN)
  const codeMatch = raw.match(/Error\(Contract,\s*#(\d+)\)/i);
  if (codeMatch) {
    const code = Number(codeMatch[1]);
    if (CONTRACT_ERROR_MAP[code]) {
      return CONTRACT_ERROR_MAP[code]!;
    }
  }

  const lower = raw.toLowerCase();
  if (
    lower.includes("user rejected") ||
    lower.includes("declined") ||
    lower.includes("cancelled") ||
    lower.includes("closed modal")
  ) {
    return {
      title: "Request Cancelled",
      message: "You closed or declined the wallet prompt. No funds were moved.",
    };
  }
  if (
    lower.includes("not installed") ||
    lower.includes("no wallet") ||
    lower.includes("extension")
  ) {
    return {
      title: "Stellar Wallet Needed",
      message: "No compatible Stellar browser wallet was detected.",
      hint: "Install Varial (Freighter) or MetaMask with the Stellar network enabled, then try again.",
    };
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return {
      title: "Network Connection Issue",
      message: "Could not reach Stellar Testnet right now.",
      hint: "Check your internet connection and click Refresh.",
    };
  }

  return {
    title: "Action Could Not Complete",
    message: raw.length > 180 ? `${raw.slice(0, 180)}…` : raw,
    hint: "Verify your inputs and try again.",
  };
}
