// Trade error summarising — extracted from TradePanel so it is unit-testable
// without the wallet-adapter import chain.

/** One-line, human-readable summary for a raw trade error. The raw message is
 *  a simulation log dump; users need the cause first, details on demand. */
export function summarizeTradeError(msg: string): string {
  if (/status unknown|signature saved/i.test(msg))
    return "Status unknown — the transaction may have gone through. Check its status before trying again; do not resend.";
  if (/failed on-chain/i.test(msg))
    return "Transaction failed on-chain. No tokens or SOL were transferred (only the network fee was spent).";
  if (/user rejected|rejected by user|declined|user cancelled|cancelled by user|not signed/i.test(msg))
    return "The wallet didn't approve the transaction — nothing was sent. Unlock your wallet app first, then tap Buy/Sell again. If the wallet opened without an approval screen, it sometimes doesn't appear on the first try.";
  if (/0x1772|SlippageExceeded/i.test(msg))
    return "Price moved — the payout fell below your slippage limit. Try again or raise the slippage tolerance.";
  if (/0x1774|InsufficientSupply/i.test(msg)) return "Amount exceeds the circulating supply.";
  if (/0x1775|InsufficientVaultSol/i.test(msg))
    return "The vault doesn't hold enough SOL for this sell right now.";
  if (/0x1771|AmountZero/i.test(msg)) return "Amount must be greater than zero.";
  if (/0x1778|CurveGraduated/i.test(msg))
    return "This token has graduated — use the pool swap panel.";
  if (/0x1773|SupplyCapExceeded/i.test(msg)) return "This buy would exceed the token's max supply.";
  if (/0x1777|GraduationThresholdExceeded/i.test(msg))
    return "This buy would pass the graduation threshold. Reduce the amount — no partial fills.";
  if (/0x177f|InvalidCurvePricing/i.test(msg))
    return "Curve pricing must be the standard CurveNest curve (base price 1,000 lamports, slope 1). This creation was rejected.";
  if (/0x1780|BuyCostZero/i.test(msg))
    return "That amount is too small — it costs 0 lamports. Enter a larger amount.";
  if (/0x1781|InvalidTokenMetadata/i.test(msg))
    return "Token name must be 1–32 bytes and symbol 1–10 bytes. Shorten the name (emoji and non-English characters take more bytes).";
  if (/insufficient funds/i.test(msg))
    return "Insufficient balance for this amount. Check your balance and try a smaller amount.";
  if (/Blockhash not found|blockhash expired/i.test(msg))
    return "The transaction expired before approval. Try again.";
  if (/Simulation failed/i.test(msg))
    return "Simulation failed — nothing was sent. Your tokens and SOL are safe. Details below.";
  const code = msg.match(/custom program error: 0x([0-9a-fA-F]+)/i);
  if (code) return `The program rejected the transaction (code 0x${code[1]}). Details below — nothing was sent.`;
  return "Transaction failed. Details below.";
}
