import { useEffect, useMemo, useRef, useState } from "react";
import { useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import {
  buyAmountFromBudget, buyTotal, formatSol, formatTokens,
  parseSolToLamports, parseTokensToBase, priceImpactPct, sellPayout,
  spotPriceLamports, swapBuyQuote, swapSellQuote,
} from "../lib/curve";
import {
  ATA_RENT_LAMPORTS, buyTx, checkSignatureStatus, collectFeesTx, connection as devConnection,
  doesTokenAccountExist, explorerTxUrl, fetchCurve, fetchPool, getTokenBalance,
  isBlockhashExpiredError, isTxExpired, makeProvider, migrateTx, sellTx, swapTx,
  type CurveStateData, type PoolStateData, type SentTx,
} from "../lib/solana";
import { saveLocalTx, type LocalTx } from "../lib/store";

export type TradeStatus = "idle" | "awaiting" | "submitted" | "confirming" | "success" | "failed" | "unknown";

const NETWORK_FEE_EST = 5_000n; // ~0.000005 SOL, estimated network fee (labelled as estimate)

interface CurveQuote {
  kind: "buy" | "sell";
  amount: bigint;
  cost: bigint;
  refund: bigint;
  fee: bigint;
  total: bigint; // buy: cost+fee
  payout: bigint; // sell: refund-fee
  maxLamports: bigint; // buy slippage guard
  minOut: bigint; // sell slippage guard
  spot: bigint;
  avg: number;
  impact: number;
  overThreshold: boolean;
  overSupply: boolean;
}

/** One-line, human-readable summary for a raw trade error. The raw message is
 *  a simulation log dump; users need the cause first, details on demand. */
function summarizeTradeError(msg: string): string {
  if (/status unknown|signature saved/i.test(msg))
    return "Status unknown — the transaction may have gone through. Check its status before trying again; do not resend.";
  if (/failed on-chain/i.test(msg))
    return "Transaction failed on-chain. No tokens or SOL were transferred (only the network fee was spent).";
  if (/user rejected|rejected by user|declined|user cancelled|cancelled by user|not signed/i.test(msg))
    return "The wallet didn't approve the transaction — nothing was sent. If the wallet app opened without an approval screen, try again: it sometimes doesn't appear on the first try.";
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

/** Readable error box: summary first, raw log behind "Show details" + Copy.
 *  The raw message contains long unbroken program IDs, so the details block
 *  wraps anywhere and scrolls instead of running off the screen.
 *  `summarize` lets other pages (Create) reuse the box with their own mapper. */
export function TradeErrorBox({ message, summarize = summarizeTradeError }: { message: string; summarize?: (msg: string) => string }) {
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="error-box" role="alert">
      <div className="error-summary">{summarize(message)}</div>
      <div className="error-actions">
        <button className="btn btn-ghost btn-sm" onClick={() => setShowDetails((s) => !s)}>
          {showDetails ? "Hide details" : "Show details"}
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => {
            navigator.clipboard
              .writeText(message)
              .then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })
              .catch(() => undefined);
          }}
        >
          {copied ? "✓ Copied" : "Copy error"}
        </button>
      </div>
      {showDetails && <pre className="error-details">{message}</pre>}
    </div>
  );
}

/** Does the connected wallet already have an ATA for this mint? null = unknown
 *  (not loaded yet, or the RPC check failed). Depends on the base58 strings, not
 *  the PublicKey objects, so a parent re-render doesn't refetch. */
function useHasTokenAccount(mint: PublicKey, owner: PublicKey | null) {
  const [hasAta, setHasAta] = useState<boolean | null>(null);
  const mintKey = mint.toBase58();
  const ownerKey = owner?.toBase58() ?? null;
  useEffect(() => {
    if (!ownerKey) { setHasAta(null); return; }
    let cancelled = false;
    setHasAta(null);
    doesTokenAccountExist(new PublicKey(mintKey), new PublicKey(ownerKey)).then((v) => {
      if (!cancelled) setHasAta(v);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mintKey, ownerKey]);
  return hasAta;
}

export function TradePanel({
  mint, curve, pool, tokenBalance, tokenBalanceError, solBalanceLamports, onTraded, onPreview,
  stickyFooter,
}: {
  mint: PublicKey;
  curve: CurveStateData;
  pool: PoolStateData | null;
  tokenBalance: bigint | null;
  /** True when the token-balance fetch failed (RPC error) — null then means
   *  "unknown", not zero. Undefined/false while still loading. */
  tokenBalanceError?: boolean;
  solBalanceLamports: bigint | null;
  onTraded: () => void;
  onPreview: (p: { side: "buy" | "sell"; amountBase: bigint } | null) => void;
  /** When true (mobile bottom sheet), the confirm button + compact summary
   *  render as a sticky footer at the end of the card instead of in-flow. */
  stickyFooter?: boolean;
}) {
  const { publicKey, connected } = useWallet();
  const anchorWallet = useAnchorWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [input, setInput] = useState("");
  const [slippage, setSlippage] = useState("1");
  const [customSlip, setCustomSlip] = useState("");
  const [showConfirm, setShowConfirm] = useState(false);
  const [status, setStatus] = useState<TradeStatus>("idle");
  const [sig, setSig] = useState<string | null>(null);
  const [lastValidBlockHeight, setLastValidBlockHeight] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actual, setActual] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [collecting, setCollecting] = useState(false);
  /** The tx recorded as "unknown" (if any), so Check status can resolve its
   *  stored entry to success/failed instead of leaving a stale record. */
  const unknownTxRef = useRef<LocalTx | null>(null);
  /** The error box wrapper: when an error appears (e.g. the wallet sign
   *  failed), scroll it into view — in the mobile bottom sheet it otherwise
   *  sits below the quote rows, below the fold, and the user sees only an
   *  idle Buy button with no message. */
  const errorBoxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (error) errorBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [error]);

  // Custom slippage must be a number in (0, 50]. Anything else is rejected
  // with an inline error instead of silently becoming 0% (a guard so tight
  // the trade would almost certainly revert) or a guaranteed revert.
  const customSlipNum = Number(customSlip);
  const customSlipValid = slippage !== "custom" || (Number.isFinite(customSlipNum) && customSlipNum > 0 && customSlipNum <= 50);
  const slipPct = slippage === "custom" ? (customSlipValid ? customSlipNum : 1) : parseFloat(slippage);
  const slipError = customSlipValid ? null : "Enter a slippage between 0 and 50% (e.g. 3).";
  const graduated = curve.graduated;
  const eligible = !graduated && curve.supply >= curve.graduationThreshold;
  const remaining = curve.graduationThreshold - curve.supply;
  /** First buy/swap-buy for this wallet pays the ATA rent (~0.00204 SOL) when
   *  the buyer has no token account yet. Unknown (null) reserves nothing. */
  const hasAta = useHasTokenAccount(mint, publicKey);
  const ataRent = side === "buy" && hasAta === false ? ATA_RENT_LAMPORTS : 0n;

  // --- quote (math is synchronous bigint, so no RPC; live from on-chain state) ---
  // Quotes use the token's OWN on-chain parameters (basePrice/slope), not the
  // standard 1000/1 — a token created with different parameters quotes correctly.
  const quote: CurveQuote | null = useMemo(() => {
    if (graduated) return null;
    const spot = spotPriceLamports(curve.supply, curve.basePrice, curve.slope);
    if (side === "buy") {
      const budget = parseSolToLamports(input);
      if (budget === null || budget <= 0n) return null;
      const amount = buyAmountFromBudget(curve.supply, budget, curve.basePrice, curve.slope);
      if (amount <= 0n) return null;
      const { cost, fee, total } = buyTotal(curve.supply, amount, curve.basePrice, curve.slope);
      const avg = (Number(cost) / Number(amount)) * 1_000_000;
      const maxLamports = (total * BigInt(Math.round((1 + slipPct / 100) * 1000))) / 1000n;
      return {
        kind: "buy", amount, cost, refund: 0n, fee, total, payout: 0n, maxLamports, minOut: 0n, spot,
        avg, impact: priceImpactPct(spot, avg), overThreshold: amount > remaining, overSupply: false,
      };
    }
    const amount = parseTokensToBase(input);
    if (amount === null || amount <= 0n) return null;
    if (amount > curve.supply) {
      return {
        kind: "sell", amount, cost: 0n, refund: 0n, fee: 0n, total: 0n, payout: 0n,
        maxLamports: 0n, minOut: 0n, spot, avg: 0, impact: 0, overThreshold: false, overSupply: true,
      };
    }
    const { refund, fee, payout } = sellPayout(curve.supply, amount, curve.basePrice, curve.slope);
    const minOut = (payout * BigInt(Math.max(0, Math.round((1 - slipPct / 100) * 1000)))) / 1000n;
    const avg = (Number(refund) / Number(amount)) * 1_000_000;
    return {
      kind: "sell", amount, cost: 0n, refund, fee, total: 0n, payout, maxLamports: 0n, minOut, spot,
      avg, impact: priceImpactPct(spot, avg), overThreshold: false, overSupply: false,
    };
  }, [input, side, curve.supply, curve.basePrice, curve.slope, curve.graduationThreshold, slipPct, graduated, remaining]);

  useEffect(() => {
    if (!graduated && quote && !quote.overSupply) onPreview({ side, amountBase: quote.amount });
    else onPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, side, graduated]);

  const validation: string | null = (() => {
    if (!connected) return "Connect your wallet to trade (Devnet).";
    if (slipError) return slipError;
    if (!quote) return null;
    if (graduated) return "This token has graduated — use the pool swap panel.";
    if (quote.overSupply) return "Sell amount exceeds the circulating supply.";
    if (side === "buy") {
      if (quote.overThreshold) return `This buy would pass the graduation threshold (${formatTokens(remaining)} left on the curve). Reduce the amount — no partial fills.`;
      if (solBalanceLamports !== null && quote.total + NETWORK_FEE_EST + ataRent > solBalanceLamports)
        return "Insufficient test SOL balance (including network fee" + (ataRent > 0n ? " and ~0.00204 SOL token-account rent for your first buy" : "") + ").";
    } else {
      if (tokenBalance !== null && quote.amount > tokenBalance) return "Insufficient token balance.";
      if (quote.payout <= 0n) return "Output too small.";
    }
    return null;
  })();

  async function executeTrade() {
    if (!anchorWallet || !publicKey || !quote || quote.overSupply) return;
    setShowConfirm(false);
    setError(null);
    setActual(null);
    setStatus("awaiting");
    const provider = makeProvider(anchorWallet);
    // Local, not state: the signature of THIS trade. State `sig` is stale
    // inside this closure until the next render, so the catch must test this
    // variable — never the state — to decide "unknown" vs "failed".
    let sent: SentTx | null = null;
    try {
      if (side === "buy") {
        sent = await buyTx(provider, mint, quote.amount, quote.maxLamports);
      } else {
        sent = await sellTx(provider, mint, quote.amount, quote.minOut);
      }
      setSig(sent.signature);
      setLastValidBlockHeight(sent.lastValidBlockHeight);
      setStatus("submitted");
      setStatus("confirming");
      // Confirm with the blockhash strategy: a timeout here means the tx may
      // still land, while a blockhash-expiry error means it never can.
      const conf = await devConnection.confirmTransaction(
        { signature: sent.signature, blockhash: sent.blockhash, lastValidBlockHeight: sent.lastValidBlockHeight },
        "finalized",
      );
      if (conf.value.err) throw new Error("Transaction failed on-chain.");
      setStatus("success");
      setActual(side === "buy" ? `Bought ${formatTokens(quote.amount)} tokens` : `Sold ${formatTokens(quote.amount)} tokens`);
      saveLocalTx({
        signature: sent.signature, mint: mint.toBase58(), side,
        input: side === "buy" ? `${formatSol(quote.total)} SOL` : `${formatTokens(quote.amount)} tokens`,
        output: side === "buy" ? `${formatTokens(quote.amount)} tokens` : `${formatSol(quote.payout)} SOL`,
        status: "success", timestamp: Date.now(), wallet: publicKey.toBase58(),
      });
      onTraded();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isBlockhashExpiredError(msg)) {
        // The blockhash expired: the transaction can never land. Nothing was sent.
        setStatus("failed");
        setError("Transaction expired before it could confirm — the blockhash is no longer valid. Nothing was sent. Try again.");
      } else if (sent) {
        // Sent but confirmation timed out: it may have landed. Record it as
        // unknown (Check status can resolve the stored entry) and do NOT
        // report it as failed — the user must not resend blindly.
        setStatus("unknown");
        const tx: LocalTx = {
          signature: sent.signature, mint: mint.toBase58(), side,
          input: side === "buy" ? `${formatSol(quote.total)} SOL` : `${formatTokens(quote.amount)} tokens`,
          output: side === "buy" ? `${formatTokens(quote.amount)} tokens` : `${formatSol(quote.payout)} SOL`,
          status: "unknown", timestamp: Date.now(), wallet: publicKey.toBase58(),
        };
        unknownTxRef.current = tx;
        saveLocalTx(tx);
        setError(`Transaction status unknown (RPC timeout or wallet issue). Signature saved — check its status, do not resend automatically. ${msg}`);
      } else {
        setStatus("failed");
        setError(msg);
      }
    }
  }

  async function checkStatus() {
    if (!sig) return;
    const st = await checkSignatureStatus(sig);
    if (st === "finalized") {
      setStatus("success");
      setError(null);
      if (unknownTxRef.current?.signature === sig) {
        saveLocalTx({ ...unknownTxRef.current, status: "success" });
        unknownTxRef.current = null;
      }
      onTraded();
    } else if (st === "confirmed") {
      // Confirmed but not finalized: still interim. Do not record success —
      // the transaction can still be dropped before finalization. Status
      // stays "unknown" so Check status remains available.
      setError("Status: confirmed on-chain, waiting for finalization — success is only recorded after finalized. Check again shortly.");
    } else if (st === "failed") {
      setStatus("failed");
      setError("Transaction failed on-chain.");
      if (unknownTxRef.current?.signature === sig) {
        saveLocalTx({ ...unknownTxRef.current, status: "failed" });
        unknownTxRef.current = null;
      }
    } else if (st === "not-found") {
      // Not found yet: it may still land, or it may have been dropped. The
      // blockhash validity decides which — once the block height passes
      // lastValidBlockHeight, it can never land.
      if (lastValidBlockHeight !== null && (await isTxExpired(lastValidBlockHeight))) {
        setStatus("failed");
        setError("Transaction was dropped — its blockhash expired before it landed. Nothing was sent; you can try again.");
        if (unknownTxRef.current?.signature === sig) {
          saveLocalTx({ ...unknownTxRef.current, status: "failed" });
          unknownTxRef.current = null;
        }
      } else {
        setError("Status: not found yet — it may still land, or it may have been dropped; check the explorer link above.");
      }
    } else {
      setError(`Status: ${st}. Still pending — check again shortly.`);
    }
  }

  async function doMigrate() {
    if (!anchorWallet) return;
    setMigrating(true);
    setError(null);
    let sent: SentTx | null = null;
    try {
      sent = await migrateTx(makeProvider(anchorWallet), mint);
      setSig(sent.signature);
      setLastValidBlockHeight(sent.lastValidBlockHeight);
      const conf = await devConnection.confirmTransaction(
        { signature: sent.signature, blockhash: sent.blockhash, lastValidBlockHeight: sent.lastValidBlockHeight },
        "finalized",
      );
      if (conf.value.err) throw new Error("Transaction failed on-chain.");
      setStatus("success");
      setActual("Migrated to liquidity pool");
      saveLocalTx({ signature: sent.signature, mint: mint.toBase58(), side: "migrate", input: "—", output: "Graduated to pool", status: "success", timestamp: Date.now() });
      onTraded();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isBlockhashExpiredError(msg)) {
        setStatus("failed");
        setError("Transaction expired before it could confirm — the blockhash is no longer valid. Nothing was sent. Try again.");
      } else if (sent) {
        setStatus("unknown");
        const tx: LocalTx = { signature: sent.signature, mint: mint.toBase58(), side: "migrate", input: "—", output: "Graduated to pool", status: "unknown", timestamp: Date.now() };
        unknownTxRef.current = tx;
        saveLocalTx(tx);
        setError(`Migration status unknown — signature saved, check it before trying again. ${msg}`);
      } else {
        setStatus("failed");
        setError(msg);
      }
    } finally {
      setMigrating(false);
    }
  }

  async function doCollectFees() {
    if (!anchorWallet) return;
    setCollecting(true);
    setError(null);
    let sent: SentTx | null = null;
    try {
      sent = await collectFeesTx(makeProvider(anchorWallet), mint);
      setSig(sent.signature);
      setLastValidBlockHeight(sent.lastValidBlockHeight);
      const conf = await devConnection.confirmTransaction(
        { signature: sent.signature, blockhash: sent.blockhash, lastValidBlockHeight: sent.lastValidBlockHeight },
        "finalized",
      );
      if (conf.value.err) throw new Error("Transaction failed on-chain.");
      setStatus("success");
      setActual("Fees collected");
      saveLocalTx({ signature: sent.signature, mint: mint.toBase58(), side: "collect-fees", input: "—", output: "Fees collected", status: "success", timestamp: Date.now() });
      onTraded();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isBlockhashExpiredError(msg)) {
        setStatus("failed");
        setError("Transaction expired before it could confirm — the blockhash is no longer valid. Nothing was sent. Try again.");
      } else if (sent) {
        setStatus("unknown");
        const tx: LocalTx = { signature: sent.signature, mint: mint.toBase58(), side: "collect-fees", input: "—", output: "Fees collected", status: "unknown", timestamp: Date.now() };
        unknownTxRef.current = tx;
        saveLocalTx(tx);
        setError(`Fee-collection status unknown — signature saved, check it before trying again. ${msg}`);
      } else {
        setStatus("failed");
        setError(msg);
      }
    } finally {
      setCollecting(false);
    }
  }

  const maxBuySol = solBalanceLamports !== null
    ? Math.max(0, Number(solBalanceLamports - 10_000_000n) / LAMPORTS_PER_SOL)
    : null;

  const confirmButton = (
    <button
      className={`btn btn-block ${side === "sell" ? "btn-danger" : "btn-primary"}`}
      disabled={!connected || !quote || !!validation || status === "awaiting" || status === "confirming" || status === "unknown"}
      onClick={() => setShowConfirm(true)}
    >
      {status === "awaiting" ? "Waiting for wallet approval…" : status === "confirming" ? "Confirming…" : status === "unknown" ? "Check status above before trading again" : side === "buy" ? "Buy" : "Sell"}
    </button>
  );
  const footerSummary = !quote
    ? "Enter an amount to see the estimate."
    : side === "buy"
      ? `Max. pay ${formatSol(quote.maxLamports)} SOL · Total ${formatSol(quote.total)} SOL (incl. 1% fee)`
      : `Min. receive ${formatSol(quote.minOut)} SOL · Fee ${formatSol(quote.fee)} SOL (1%)`;

  if (graduated) {
    return <SwapPanel mint={mint} pool={pool} tokenBalance={tokenBalance} tokenBalanceError={tokenBalanceError} solBalanceLamports={solBalanceLamports} onTraded={onTraded} stickyFooter={stickyFooter} />;
  }

  return (
    <div className="card" aria-label="Trade panel">
      <h3 style={{ marginTop: 0 }}>Trade</h3>
      {eligible && (
        <div className="banner warn">
          <strong>Eligible for graduation.</strong> Supply reached {formatTokens(curve.graduationThreshold)} tokens (100% of the curve).
          Anyone can migrate this token to the liquidity pool.
          <div style={{ marginTop: 10 }}>
            <button className="btn btn-primary btn-sm" disabled={!connected || migrating || status === "unknown"} onClick={doMigrate}>
              {migrating ? <><span className="spinner" /> Migrating…</> : "Migrate to Liquidity Pool"}
            </button>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Migrating costs ~0.001 SOL pool rent, which joins the pool reserves.</div>
        </div>
      )}
      <div className="tabs" role="tablist">
        <button role="tab" className={side === "buy" ? "active" : ""} onClick={() => { setSide("buy"); setInput(""); }}>Buy</button>
        <button role="tab" className={side === "sell" ? "active" : ""} onClick={() => { setSide("sell"); setInput(""); }}>Sell</button>
      </div>

      <div className="field">
        <label htmlFor="trade-input">{side === "buy" ? "You pay (SOL)" : "You sell (tokens)"}</label>
        <input
          id="trade-input" className="input" inputMode="decimal" placeholder={side === "buy" ? "0.1" : "100"}
          value={input} onChange={(e) => setInput(e.target.value)} maxLength={20}
        />
        <div className="small muted" style={{ marginTop: 6 }}>
          {side === "buy"
            ? `Balance: ${solBalanceLamports === null ? "—" : `${formatSol(solBalanceLamports)} SOL`} (Devnet test SOL)`
            : `Balance: ${tokenBalance === null ? (tokenBalanceError ? "unavailable (RPC error)" : "—") : `${formatTokens(tokenBalance)} tokens`}`}
          {" · "}
          <button className="copy-btn" onClick={() => {
            if (side === "buy" && maxBuySol !== null) setInput(maxBuySol.toFixed(4).replace(/0+$/, "").replace(/\.$/, ""));
            else if (side === "sell" && tokenBalance !== null) setInput(formatTokens(tokenBalance));
          }}>MAX</button>
        </div>
        {side === "sell" && tokenBalanceError && (
          <p className="notice warn" style={{ marginTop: 8 }}>Token balance unavailable — RPC error, not a zero balance. A sell will be checked on-chain.</p>
        )}
      </div>

      {side === "buy" && (
        <div className="preset-row" role="group" aria-label="Amount presets">
          {(["0.1", "0.5", "1"] as const).map((p) => (
            <button key={p} className="chip" onClick={() => setInput(p)}>{p} SOL</button>
          ))}
        </div>
      )}

      {quote && !quote.overSupply && (
        <div>
          <div className="kv"><span className="k">Estimated {side === "buy" ? "receive" : "receive"}</span><span className="v">{side === "buy" ? `${formatTokens(quote.amount)} tokens` : `${formatSol(quote.payout)} SOL`}</span></div>
          <div className="kv"><span className="k">{side === "buy" ? "Curve cost" : "Curve refund"}</span><span className="v">{formatSol(side === "buy" ? quote.cost : quote.refund)} SOL</span></div>
          <div className="kv"><span className="k">Protocol fee (1%)</span><span className="v">{formatSol(quote.fee)} SOL</span></div>
          <div className="kv"><span className="k">Average price</span><span className="v">{formatSol(Math.round(quote.avg))} SOL / token</span></div>
          <div className="kv"><span className="k">Price impact</span><span className="v">{quote.impact >= 0 ? "+" : ""}{quote.impact.toFixed(2)}% (vs spot — different from slippage)</span></div>
          <div className="kv"><span className="k">Network fee</span><span className="v">~{formatSol(NETWORK_FEE_EST)} SOL (estimated)</span></div>
          {side === "buy" && ataRent > 0n && <div className="kv"><span className="k">Token account rent (first buy, one-time)</span><span className="v">~{formatSol(ATA_RENT_LAMPORTS)} SOL</span></div>}
          {side === "buy" && <div className="kv"><span className="k">Total to pay</span><span className="v">{formatSol(quote.total + ataRent)} SOL</span></div>}
          {side === "buy" && <div className="kv"><span className="k">Max lamports (slippage guard)</span><span className="v">{quote.maxLamports.toString()} lamports</span></div>}
          {side === "sell" && <div className="kv"><span className="k">Minimum received (slippage guard)</span><span className="v">{formatSol(quote.minOut)} SOL</span></div>}
          <p className="notice">Estimated — not the execution price. Quote is computed from the on-chain curve integral.</p>
        </div>
      )}

      <div className="field" style={{ marginTop: 14 }}>
        <label>Slippage tolerance</label>
        <div className="slip-row">
          {(["0.5", "1", "2"] as const).map((s) => (
            <button key={s} className={`chip ${slippage === s ? "active" : ""}`} onClick={() => setSlippage(s)}>{s}%</button>
          ))}
          <button className={`chip ${slippage === "custom" ? "active" : ""}`} onClick={() => setSlippage("custom")}>Custom</button>
          {slippage === "custom" && (
            <input className="input" style={{ width: 100, minHeight: 40 }} inputMode="decimal" placeholder="e.g. 3" value={customSlip} onChange={(e) => setCustomSlip(e.target.value)} aria-label="Custom slippage percent" maxLength={6} />
          )}
        </div>
        {slipError && <p className="notice err">{slipError}</p>}
        {!slipError && slipPct >= 5 && <p className="notice warn">High slippage tolerance — the trade may execute at a much worse price.</p>}
      </div>

      {validation && <p className="notice err">{validation}</p>}
      {error && (<div ref={errorBoxRef}><TradeErrorBox message={error} /></div>)}

      {!stickyFooter && confirmButton}
      <p className="notice" style={{ marginTop: 10 }}>Devnet token — has no real market value. Devnet only — no real funds move here.</p>

      {status !== "idle" && sig && (
        <div className={`tx-status ${status === "success" ? "success" : status === "failed" ? "failed" : status === "unknown" ? "unknown" : ""}`}>
          <strong>
            {status === "awaiting" && "Awaiting wallet approval…"}
            {status === "submitted" && "Transaction submitted"}
            {status === "confirming" && "Confirming on-chain… (success only after finalized)"}
            {status === "success" && `✓ Confirmed — ${actual ?? "trade complete"}`}
            {status === "failed" && "✗ Transaction failed"}
            {status === "unknown" && "Checking transaction status"}
          </strong>
          <div className="small" style={{ marginTop: 6 }}>
            Signature: <a href={explorerTxUrl(sig)} target="_blank" rel="noopener noreferrer" className="mono">{sig.slice(0, 20)}…{sig.slice(-8)}</a>
          </div>
          {status === "unknown" && (
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={checkStatus}>Check status</button>
          )}
        </div>
      )}

      {publicKey && curve.creator.equals(publicKey) && (
        <div style={{ marginTop: 14 }}>
          <button className="btn btn-ghost btn-sm" disabled={collecting || status === "unknown"} onClick={doCollectFees}>
            {collecting ? "Collecting…" : "Collect accrued fees (creator only)"}
          </button>
        </div>
      )}

      {stickyFooter && (
        <div className="trade-footer">
          <div className="trade-footer-summary">{footerSummary}</div>
          {confirmButton}
        </div>
      )}

      {showConfirm && quote && !quote.overSupply && (
        <div className="modal-overlay" role="dialog" aria-label="Confirm trade">
          <div className="modal">
            <h3>Review before approval</h3>
            <div className="kv"><span className="k">You pay</span><span className="v">{side === "buy" ? `${formatSol(quote.total + ataRent)} SOL` : `${formatTokens(quote.amount)} tokens`}</span></div>
            {side === "buy" && ataRent > 0n && <div className="kv"><span className="k">— incl. token account rent</span><span className="v">~{formatSol(ATA_RENT_LAMPORTS)} SOL (first buy, one-time)</span></div>}
            <div className="kv"><span className="k">Estimated receive</span><span className="v">{side === "buy" ? `${formatTokens(quote.amount)} tokens` : `${formatSol(quote.payout)} SOL`}</span></div>
            <div className="kv"><span className="k">{side === "buy" ? "You receive (exact)" : "Minimum received"}</span><span className="v">{side === "buy" ? `${formatTokens(quote.amount)} tokens` : `${formatSol(quote.minOut)} SOL`}</span></div>
            <div className="kv"><span className="k">Price impact</span><span className="v">{quote.impact >= 0 ? "+" : ""}{quote.impact.toFixed(2)}%</span></div>
            <div className="kv"><span className="k">Slippage</span><span className="v">{slipPct}%</span></div>
            <div className="kv"><span className="k">Protocol fee (1%)</span><span className="v">{formatSol(quote.fee)} SOL</span></div>
            <div className="kv"><span className="k">Network fee</span><span className="v">~{formatSol(NETWORK_FEE_EST)} SOL (estimated)</span></div>
            <p className="notice">Devnet token — has no real market value.</p>
            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setShowConfirm(false)}>Cancel</button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={executeTrade}>Confirm</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Post-graduation pool swap panel (constant-product x*y=k, fee 1%). */
function SwapPanel({ mint, pool, tokenBalance, tokenBalanceError, solBalanceLamports, onTraded, stickyFooter }: {
  mint: PublicKey; pool: PoolStateData | null; tokenBalance: bigint | null; tokenBalanceError?: boolean;
  solBalanceLamports: bigint | null; onTraded: () => void; stickyFooter?: boolean;
}) {
  const { publicKey, connected } = useWallet();
  const anchorWallet = useAnchorWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [input, setInput] = useState("");
  const [slippage, setSlippage] = useState("1");
  const [status, setStatus] = useState<TradeStatus>("idle");
  const [sig, setSig] = useState<string | null>(null);
  const [lastValidBlockHeight, setLastValidBlockHeight] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unknownTxRef = useRef<LocalTx | null>(null);
  /** Same as the curve panel: scroll the error box into view when it appears. */
  const swapErrorBoxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (error) swapErrorBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [error]);

  const slipPct = parseFloat(slippage) || 1;
  const quote = useMemo(() => {
    if (!pool) return null;
    if (side === "buy") {
      const solIn = parseSolToLamports(input);
      if (solIn === null || solIn <= 0n) return null;
      const q = swapBuyQuote(pool.reserveSol, pool.reserveToken, solIn);
      if (q.out <= 0n) return null;
      const minOut = (q.out * BigInt(Math.max(0, Math.round((1 - slipPct / 100) * 1000)))) / 1000n;
      return { kind: "buy" as const, solIn, ...q, minOut };
    }
    const tokIn = parseTokensToBase(input);
    if (tokIn === null || tokIn <= 0n) return null;
    const q = swapSellQuote(pool.reserveSol, pool.reserveToken, tokIn);
    if (q.payout <= 0n) return null;
    const minOut = (q.payout * BigInt(Math.max(0, Math.round((1 - slipPct / 100) * 1000)))) / 1000n;
    return { kind: "sell" as const, tokIn, ...q, minOut };
  }, [input, side, pool, slipPct]);

  /** First swap-buy for this wallet pays the ATA rent when it has no token account yet. */
  const swapHasAta = useHasTokenAccount(mint, publicKey);
  const swapAtaRent = side === "buy" && swapHasAta === false ? ATA_RENT_LAMPORTS : 0n;

  const swapValidation: string | null = (() => {
    if (!connected) return "Connect your wallet to trade (Devnet).";
    if (!quote) return null;
    if (quote.kind === "buy") {
      if (solBalanceLamports !== null && quote.solIn + NETWORK_FEE_EST + swapAtaRent > solBalanceLamports)
        return "Insufficient test SOL balance (including network fee" + (swapAtaRent > 0n ? " and ~0.00204 SOL token-account rent for your first buy" : "") + ").";
    } else {
      if (tokenBalance !== null && quote.tokIn > tokenBalance) return "Insufficient token balance.";
      if (quote.payout <= 0n) return "Output too small.";
    }
    return null;
  })();

  async function executeSwap() {
    if (!anchorWallet || !publicKey || !quote || !pool) return;
    setError(null);
    setStatus("awaiting");
    // Local, not state: the signature of THIS swap (see executeTrade).
    let sent: SentTx | null = null;
    try {
      sent = quote.kind === "buy"
        ? await swapTx(makeProvider(anchorWallet), mint, quote.solIn, quote.minOut, true)
        : await swapTx(makeProvider(anchorWallet), mint, quote.tokIn, quote.minOut, false);
      setSig(sent.signature);
      setLastValidBlockHeight(sent.lastValidBlockHeight);
      setStatus("confirming");
      const conf = await devConnection.confirmTransaction(
        { signature: sent.signature, blockhash: sent.blockhash, lastValidBlockHeight: sent.lastValidBlockHeight },
        "finalized",
      );
      if (conf.value.err) throw new Error("Transaction failed on-chain.");
      setStatus("success");
      saveLocalTx({
        signature: sent.signature, mint: mint.toBase58(), side: side === "buy" ? "swap-buy" : "swap-sell",
        input: quote.kind === "buy" ? `${formatSol(quote.solIn)} SOL` : `${formatTokens(quote.tokIn)} tokens`,
        output: quote.kind === "buy" ? `${formatTokens(quote.out)} tokens` : `${formatSol(quote.payout)} SOL`,
        status: "success", timestamp: Date.now(), wallet: publicKey.toBase58(),
      });
      onTraded();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isBlockhashExpiredError(msg)) {
        setStatus("failed");
        setError("Transaction expired before it could confirm — the blockhash is no longer valid. Nothing was sent. Try again.");
      } else if (sent) {
        setStatus("unknown");
        const tx: LocalTx = {
          signature: sent.signature, mint: mint.toBase58(), side: side === "buy" ? "swap-buy" : "swap-sell",
          input: quote.kind === "buy" ? `${formatSol(quote.solIn)} SOL` : `${formatTokens(quote.tokIn)} tokens`,
          output: quote.kind === "buy" ? `${formatTokens(quote.out)} tokens` : `${formatSol(quote.payout)} SOL`,
          status: "unknown", timestamp: Date.now(), wallet: publicKey.toBase58(),
        };
        unknownTxRef.current = tx;
        saveLocalTx(tx);
        setError(`Status unknown — signature saved, check it, do not resend automatically. ${msg}`);
      } else {
        setStatus("failed");
        setError(msg);
      }
    }
  }

  async function checkSwapStatus() {
    if (!sig) return;
    const st = await checkSignatureStatus(sig);
    if (st === "finalized") {
      setStatus("success");
      setError(null);
      if (unknownTxRef.current?.signature === sig) {
        saveLocalTx({ ...unknownTxRef.current, status: "success" });
        unknownTxRef.current = null;
      }
      onTraded();
    } else if (st === "confirmed") {
      // Confirmed but not finalized: still interim — see checkStatus above.
      setError("Status: confirmed on-chain, waiting for finalization — success is only recorded after finalized. Check again shortly.");
    } else if (st === "failed") {
      setStatus("failed");
      setError("Transaction failed on-chain.");
      if (unknownTxRef.current?.signature === sig) {
        saveLocalTx({ ...unknownTxRef.current, status: "failed" });
        unknownTxRef.current = null;
      }
    } else if (st === "not-found") {
      if (lastValidBlockHeight !== null && (await isTxExpired(lastValidBlockHeight))) {
        setStatus("failed");
        setError("Transaction was dropped — its blockhash expired before it landed. Nothing was sent; you can try again.");
        if (unknownTxRef.current?.signature === sig) {
          saveLocalTx({ ...unknownTxRef.current, status: "failed" });
          unknownTxRef.current = null;
        }
      } else {
        setError("Status: not found yet — it may still land, or it may have been dropped; check the explorer link above.");
      }
    } else {
      setError(`Status: ${st}. Still pending — check again shortly.`);
    }
  }

  return (
    <div className="card" aria-label="Pool swap panel">
      <h3 style={{ marginTop: 0 }}>Swap (Liquidity Pool)</h3>
      <p className="notice">This token has graduated. Trading now uses the constant-product pool (x·y=k), fee 1%.</p>
      {pool ? (
        <>
          <div className="kv"><span className="k">Pool reserve SOL</span><span className="v">{formatSol(pool.reserveSol)} SOL (On-chain)</span></div>
          <div className="kv"><span className="k">Pool reserve tokens</span><span className="v">{formatTokens(pool.reserveToken)}</span></div>
          <div className="kv"><span className="k">Pool account</span><span className="v"><a href={`https://explorer.solana.com/address/${pool.mint.toBase58()}?cluster=devnet`} target="_blank" rel="noopener noreferrer">Explorer ↗</a></span></div>
        </>
      ) : (
        <p className="notice warn">Pool data could not be loaded from RPC. Try refreshing.</p>
      )}
      <div className="tabs" role="tablist" style={{ marginTop: 14 }}>
        <button role="tab" className={side === "buy" ? "active" : ""} onClick={() => { setSide("buy"); setInput(""); }}>Buy (SOL → token)</button>
        <button role="tab" className={side === "sell" ? "active" : ""} onClick={() => { setSide("sell"); setInput(""); }}>Sell (token → SOL)</button>
      </div>
      <div className="field">
        <label>{side === "buy" ? "You pay (SOL)" : "You sell (tokens)"}</label>
        <input className="input" inputMode="decimal" placeholder={side === "buy" ? "0.1" : "100"} value={input} onChange={(e) => setInput(e.target.value)} maxLength={20} />
        <div className="small muted" style={{ marginTop: 6 }}>
          {side === "buy" ? `Balance: ${solBalanceLamports === null ? "—" : `${formatSol(solBalanceLamports)} SOL`}` : `Balance: ${tokenBalance === null ? (tokenBalanceError ? "unavailable (RPC error)" : "—") : `${formatTokens(tokenBalance)} tokens`}`}
        </div>
        {side === "sell" && tokenBalanceError && (
          <p className="notice warn" style={{ marginTop: 8 }}>Token balance unavailable — RPC error, not a zero balance. A sell will be checked on-chain.</p>
        )}
      </div>
      {quote && (
        <div>
          <div className="kv"><span className="k">Estimated receive</span><span className="v">{quote.kind === "buy" ? `${formatTokens(quote.out)} tokens` : `${formatSol(quote.payout)} SOL`}</span></div>
          <div className="kv"><span className="k">Protocol fee (1%)</span><span className="v">{formatSol(quote.fee)} SOL</span></div>
          <div className="kv"><span className="k">Minimum received (slippage guard)</span><span className="v">{side === "buy" ? `${formatTokens(quote.minOut)} tokens` : `${formatSol(quote.minOut)} SOL`}</span></div>
          {quote.kind === "buy" && swapAtaRent > 0n && <div className="kv"><span className="k">Token account rent (first buy, one-time)</span><span className="v">~{formatSol(ATA_RENT_LAMPORTS)} SOL</span></div>}
          {quote.kind === "buy" && <div className="kv"><span className="k">Total to pay</span><span className="v">{formatSol(quote.solIn + swapAtaRent)} SOL</span></div>}
          <p className="notice">Estimated — constant-product quote from on-chain pool reserves.</p>
        </div>
      )}
      <div className="field">
        <label>Slippage tolerance</label>
        <div className="slip-row">
          {(["0.5", "1", "2"] as const).map((s) => (
            <button key={s} className={`chip ${slippage === s ? "active" : ""}`} onClick={() => setSlippage(s)}>{s}%</button>
          ))}
        </div>
      </div>
      {swapValidation && <p className="notice err">{swapValidation}</p>}
      {error && (<div ref={swapErrorBoxRef}><TradeErrorBox message={error} /></div>)}
      {!stickyFooter && (
        <button className={`btn btn-block ${side === "sell" ? "btn-danger" : "btn-primary"}`} disabled={!connected || !quote || !!swapValidation || status === "awaiting" || status === "confirming" || status === "unknown"} onClick={executeSwap}>
          {status === "awaiting" ? "Waiting for wallet approval…" : status === "confirming" ? "Confirming…" : status === "unknown" ? "Check status above before trading again" : side === "buy" ? "Swap Buy" : "Swap Sell"}
        </button>
      )}
      {sig && status !== "idle" && (
        <div className={`tx-status ${status === "success" ? "success" : status === "failed" ? "failed" : "unknown"}`}>
          <strong>{status === "success" ? "✓ Confirmed (finalized)" : status === "failed" ? "✗ Failed" : status === "unknown" ? "Checking transaction status" : "Confirming…"}</strong>
          <div className="small" style={{ marginTop: 6 }}>Signature: <a href={explorerTxUrl(sig)} target="_blank" rel="noopener noreferrer" className="mono">{sig.slice(0, 20)}…{sig.slice(-8)}</a></div>
          {status === "unknown" && (
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={checkSwapStatus}>Check status</button>
          )}
        </div>
      )}
      <p className="notice" style={{ marginTop: 10 }}>Devnet token — has no real market value.</p>
      {stickyFooter && (
        <div className="trade-footer">
          <div className="trade-footer-summary">
            {!quote
              ? "Enter an amount to see the estimate."
              : `Min. receive ${quote.kind === "buy" ? `${formatTokens(quote.minOut)} tokens` : `${formatSol(quote.minOut)} SOL`} · Fee ${formatSol(quote.fee)} SOL (1%)`}
          </div>
          <button className={`btn btn-block ${side === "sell" ? "btn-danger" : "btn-primary"}`} disabled={!connected || !quote || !!swapValidation || status === "awaiting" || status === "confirming" || status === "unknown"} onClick={executeSwap}>
            {status === "awaiting" ? "Waiting for wallet approval…" : status === "confirming" ? "Confirming…" : status === "unknown" ? "Check status above before trading again" : side === "buy" ? "Swap Buy" : "Swap Sell"}
          </button>
        </div>
      )}
    </div>
  );
}

// Re-exported helpers used by pages (kept here to avoid a second import site).
export { fetchCurve, fetchPool, getTokenBalance };
export type { CurveStateData, PoolStateData };
