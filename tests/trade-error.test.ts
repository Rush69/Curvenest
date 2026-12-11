// Trade error copy tests — the locked-wallet case (approval screen never
// appears) must tell the user to unlock the wallet app and retry, and must
// state that nothing was sent.
import { describe, expect, it } from "vitest";
import { summarizeTradeError } from "../src/lib/tradeError";

describe("summarizeTradeError", () => {
  it("wallet rejection / locked wallet: unlock + retry, nothing sent", () => {
    for (const raw of [
      "User rejected the request.",
      "WalletSignTransactionError: User rejected the request",
      "Transaction was not signed",
    ]) {
      const s = summarizeTradeError(raw);
      expect(s).toContain("nothing was sent");
      expect(s).toContain("Unlock your wallet app first");
      expect(s).toContain("tap Buy/Sell again");
    }
  });

  it("unknown status warns not to resend", () => {
    expect(summarizeTradeError("status unknown, signature saved")).toContain("do not resend");
  });

  it("generic failure falls back to details pointer", () => {
    expect(summarizeTradeError("something odd")).toBe("Transaction failed. Details below.");
  });
});
