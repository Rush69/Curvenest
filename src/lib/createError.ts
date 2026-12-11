// Create-page error summarising — extracted from Create.tsx so it is
// unit-testable without the wallet-adapter import chain (same pattern as
// tradeError.ts).

/** Short, readable explanation for the failures a first-time tester hits
 *  most: a locked/rejecting wallet, an expired blockhash after a long
 *  wallet-approval flow, and an empty wallet. Anything else passes through
 *  unchanged — Create's own status messages are already written for users. */
export function summarizeCreateError(msg: string): string {
  if (/user rejected|rejected by user|declined|user cancelled|cancelled by user|not signed/i.test(msg)) {
    return "The wallet didn't approve the transaction — nothing was sent. Unlock your wallet app first, then tap Create Token again. If the wallet opened without an approval screen, it sometimes doesn't appear on the first try.";
  }
  if (/blockhash not found/i.test(msg)) {
    return "The transaction expired while waiting for wallet approval — the blockhash only stays valid about a minute. Tap Try again and confirm quickly in your wallet.";
  }
  if (/insufficient (lamports|funds)|insufficient balance|attempt to debit/i.test(msg)) {
    return "Your wallet has no devnet SOL. Get free test SOL from faucet.solana.com first, then try again.";
  }
  return msg;
}
