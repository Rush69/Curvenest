import { describe, expect, it } from "vitest";
import { summarizeCreateError } from "../src/lib/createError";

describe("summarizeCreateError", () => {
  it("locked/rejecting wallet tells the user to unlock and tap Create Token again", () => {
    const s = summarizeCreateError("WalletSignTransactionError: User rejected the request.");
    expect(s).toContain("nothing was sent");
    expect(s).toContain("Unlock your wallet app first, then tap Create Token again");
  });

  it("expired blockhash explains the one-minute validity", () => {
    expect(summarizeCreateError("Transaction simulation failed: Blockhash not found")).toContain(
      "blockhash only stays valid about a minute",
    );
  });

  it("empty wallet points at the faucet", () => {
    expect(summarizeCreateError("Attempt to debit an account but found no record of a prior credit.")).toContain(
      "faucet.solana.com",
    );
  });

  it("already-readable status messages pass through unchanged", () => {
    const msg = "Status: confirmed on-chain, waiting for finalization — check again shortly.";
    expect(summarizeCreateError(msg)).toBe(msg);
  });
});
