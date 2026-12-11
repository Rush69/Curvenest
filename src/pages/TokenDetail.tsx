import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { formatSol, formatTokens, spotPriceLamports } from "../lib/curve";
import {
  explorerAddressUrl, explorerTxUrl, fetchCurve, fetchOnChainHistory, fetchPool,
  getTokenBalance, type CurveStateData, type PoolStateData,
} from "../lib/solana";
import { getLocalToken, getLocalTxs, getWatchlist, toggleWatchlist, type LocalTx } from "../lib/store";
import { fetchTokenMetadata, invalidateDiscoveryCache } from "../lib/discovery";
import { CurveChart } from "../components/CurveChart";
import { TradePanel } from "../components/TradePanel";
import { MobileTradeBar } from "../components/MobileTradeBar";
import { OnChainSigRow, TxHistoryCard } from "../components/TxCards";
import { useIsMobile } from "../lib/useIsMobile";
import { TokenAvatar } from "../components/Logo";
import type { Route } from "../App";

type Tab = "overview" | "curve" | "txs" | "holders";

export function TokenDetailPage({ mintStr, navigate }: { mintStr: string; navigate: (r: Route) => void }) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [curve, setCurve] = useState<CurveStateData | null>(null);
  const [pool, setPool] = useState<PoolStateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [tokenBalance, setTokenBalance] = useState<bigint | null>(null);
  const [tokenBalanceError, setTokenBalanceError] = useState(false);
  const [solBalance, setSolBalance] = useState<bigint | null>(null);
  const [solError, setSolError] = useState(false);
  const [preview, setPreview] = useState<{ side: "buy" | "sell"; amountBase: bigint } | null>(null);
  const compact = useIsMobile();
  const [onChainTxs, setOnChainTxs] = useState<{ signature: string; slot: number; err: boolean; blockTime: number | null }[]>([]);
  const [localTxs, setLocalTxs] = useState<LocalTx[]>(() => getLocalTxs(mintStr));
  const [watchlisted, setWatchlisted] = useState(() => getWatchlist().includes(mintStr));
  const [copied, setCopied] = useState(false);
  // On-chain name/symbol from the mint's Metaplex Metadata account (when it
  // exists). It outranks the local record: the local record only exists in
  // the creator's browser, the metadata is visible to everyone.
  const [onChainMeta, setOnChainMeta] = useState<{ name: string; symbol: string } | null>(null);

  const meta = getLocalToken(mintStr);
  const name = onChainMeta?.name || meta?.name || "Unknown Token";
  const symbol = onChainMeta?.symbol || meta?.symbol || mintStr.slice(0, 4).toUpperCase();
  const mint = (() => { try { return new PublicKey(mintStr); } catch { return null; } })();

  const refresh = useCallback(async () => {
    if (!mint) { setLoading(false); setLoadError("Invalid mint address."); return; }
    setLoadError(null);
    // Metadata is best-effort: a missing account just means "Unknown token".
    fetchTokenMetadata(connection, mint)
      .then((m) => setOnChainMeta(m && (m.name || m.symbol) ? { name: m.name, symbol: m.symbol } : null))
      .catch(() => setOnChainMeta(null));
    const c = await fetchCurve(mint);
    if (!c) { setLoading(false); setLoadError("Unable to load curve data from RPC. The curve may not exist on Devnet, or the RPC is unreachable."); return; }
    setCurve(c);
    if (c.graduated) setPool(await fetchPool(mint));
    setUpdatedAt(new Date());
    setLoading(false);
    if (publicKey) {
      // getTokenBalance returns null only on RPC error (a missing ATA is 0n),
      // so null here means "unknown" — never present it as a zero balance.
      const tb = await getTokenBalance(mint, publicKey);
      setTokenBalance(tb);
      setTokenBalanceError(tb === null);
      try { setSolBalance(BigInt(await connection.getBalance(publicKey))); setSolError(false); }
      catch { setSolError(true); }
    } else {
      // Disconnected: clear the previous wallet's balances instead of
      // leaving them on screen.
      setTokenBalance(null);
      setTokenBalanceError(false);
      setSolBalance(null);
      setSolError(false);
    }
    setOnChainTxs(await fetchOnChainHistory(mint));
    setLocalTxs(getLocalTxs(mintStr));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mintStr, publicKey]);

  useEffect(() => { refresh(); }, [refresh]);

  // A confirmed trade changes on-chain supply, so the Explore snapshot taken
  // before the trade is stale: invalidate it (Explore rescans at once on the
  // next visit instead of showing pre-trade numbers for up to 5 minutes),
  // then refresh this page. TradePanel calls this after every confirmed
  // buy/sell/migrate/collect-fees, including a late "unknown" tx resolved
  // to finalized via Check status.
  const handleTraded = useCallback(() => {
    invalidateDiscoveryCache();
    refresh();
  }, [refresh]);

  if (!mint) {
    return <div className="card empty"><h3>Invalid mint address</h3><p>This link does not contain a valid Solana mint address.</p></div>;
  }

  // Progress and prices use this token's OWN on-chain parameters, not the
  // standard 1000/1/800,000 — a token created with different parameters
  // displays its real numbers.
  const progress = curve ? Number((curve.supply * 10000n) / curve.graduationThreshold) / 100 : 0;
  const status = !curve ? "Loading" : curve.graduated ? "Graduated" : curve.supply >= curve.graduationThreshold ? "Eligible" : "Bonding";
  const spot = curve ? spotPriceLamports(curve.supply, curve.basePrice, curve.slope) : 0n;
  const marketCapSol = curve ? (Number(spot) / 1_000_000_000) * (Number(curve.supply) / 1_000_000) : 0;
  const gradPct = curve && curve.maxSupply > 0n ? Number((curve.graduationThreshold * 10000n) / curve.maxSupply) / 100 : 0;

  return (
    <div>
      <button className="btn btn-ghost btn-sm" onClick={() => navigate({ page: "explore" })}>← Back to Explore</button>
      {loading && !curve && (
        <div className="card" style={{ marginTop: 16 }}><span className="spinner" /> Loading bonding curve data…</div>
      )}
      {loadError && (
        <div className="banner error" style={{ marginTop: 16 }}>{loadError} <button className="btn btn-ghost btn-sm" onClick={() => { setLoading(true); refresh(); }}>Retry</button></div>
      )}
      {curve && (
        <>
          <div style={{ display: "flex", gap: 16, alignItems: "center", margin: "16px 0", flexWrap: "wrap" }}>
            <TokenAvatar name={name} symbol={symbol} size="lg" />
            <div style={{ flex: 1, minWidth: 200 }}>
              <h1 style={{ margin: 0 }}>{name} <span className="muted">${symbol}</span></h1>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                <span className="badge badge-devnet">DEVNET</span>
                <span className={`badge ${status === "Graduated" ? "badge-graduated" : status === "Eligible" ? "badge-eligible" : "badge-bonding"}`}>{status}</span>
                <span className="mono small">{mintStr.slice(0, 8)}…{mintStr.slice(-8)}</span>
                <button className="copy-btn" onClick={() => { navigator.clipboard.writeText(mintStr).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied ✓" : "Copy mint"}</button>
                <a href={explorerAddressUrl(mintStr)} target="_blank" rel="noopener noreferrer" className="small">Explorer ↗</a>
              </div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => setWatchlisted(toggleWatchlist(mintStr).includes(mintStr))}>
              {watchlisted ? "★ Watchlisted" : "☆ Watchlist"}
            </button>
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
              <div><div className="tiny muted">PRICE (MARGINAL, ON-CHAIN)</div><div style={{ fontSize: 24, fontWeight: 700 }}>{formatSol(spot)} SOL</div></div>
              <div><div className="tiny muted">MARKET CAP (ON-CHAIN)</div><div style={{ fontSize: 24, fontWeight: 700 }}>{marketCapSol.toFixed(4)} SOL</div><div className="tiny muted">price × supply · On-chain</div></div>
              <div><div className="tiny muted">SUPPLY SOLD</div><div style={{ fontSize: 24, fontWeight: 700 }}>{formatTokens(curve.supply)} / {formatTokens(curve.graduationThreshold)}</div></div>
            </div>
            <p className="small muted" style={{ marginTop: 8 }}>Source: On-chain · updated {updatedAt ? updatedAt.toLocaleTimeString() : "—"} · Devnet token — has no real market value.</p>
            <div className="progress-wrap">
              <div className="progress-bar"><div className="progress-fill" style={{ width: `${Math.min(100, progress)}%` }} /></div>
            </div>
            <div className="small">{progress.toFixed(1)}% bonded · {status === "Graduated" ? "Graduated — trading via liquidity pool" : status === "Eligible" ? "Eligible for graduation — migrate to pool" : `Bonding — graduation at ${formatTokens(curve.graduationThreshold)} sold`}</div>
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={refresh}>Refresh on-chain data</button>
          </div>

          <div className="tabs" role="tablist">
            {(["overview", "curve", "txs", "holders"] as const).map((t) => (
              <button key={t} role="tab" className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                {t === "overview" ? "Overview" : t === "curve" ? "Bonding Curve" : t === "txs" ? "Transactions" : "Holders"}
              </button>
            ))}
          </div>

          {tab === "overview" && (
            <div className="two-col">
              <div>
                <div className="card" style={{ marginBottom: 16 }}>
                  <h3>About</h3>
                  <p>{meta?.description || "No description recorded for this token (metadata is stored locally in this browser)."}</p>
                  <div className="kv"><span className="k">Mint address</span><span className="v mono">{mintStr}</span></div>
                  <div className="kv"><span className="k">Creator</span><span className="v mono">{curve.creator.toBase58().slice(0, 8)}…{curve.creator.toBase58().slice(-8)}</span></div>
                  <div className="kv"><span className="k">Mint authority</span><span className="v">{curve.graduated ? "Revoked (graduated)" : "Curve PDA"}</span></div>
                </div>
                <div className="card">
                  <h3>Price chart</h3>
                  <p className="muted">No chart data — past prices aren&rsquo;t recorded for Devnet tokens. The bonding-curve chart below shows the price function instead.</p>
                </div>
              </div>
              <TradePanel mint={mint} curve={curve} pool={pool} tokenBalance={tokenBalance} tokenBalanceError={tokenBalanceError} solBalanceLamports={solBalance} onTraded={handleTraded} onPreview={setPreview} />
            </div>
          )}

          {tab === "curve" && (
            <div className="two-col">
              <div className="card">
                <h3>Bonding Curve</h3>
                <p className="small muted">P(S) = {curve.basePrice.toString()} + {curve.slope.toString()}·S lamports per token. Price rises linearly with supply sold. This is the price function — not a price prediction.</p>
                <CurveChart supply={curve.supply} preview={preview} basePrice={curve.basePrice} slope={curve.slope} threshold={curve.graduationThreshold} graduationPct={gradPct} />
                <div className="kv"><span className="k">Base price</span><span className="v">{Number(curve.basePrice).toLocaleString("en-US")} lamports / token</span></div>
                <div className="kv"><span className="k">Slope</span><span className="v">{Number(curve.slope).toLocaleString("en-US")} lamport / token²</span></div>
                <div className="kv"><span className="k">Graduation threshold</span><span className="v">{formatTokens(curve.graduationThreshold)} tokens ({gradPct}% of {formatTokens(curve.maxSupply)})</span></div>
                <div className="kv"><span className="k">Pool reserve</span><span className="v">{formatTokens(curve.maxSupply - curve.graduationThreshold)} tokens</span></div>
                <div className="kv"><span className="k">Fee</span><span className="v">1% on buy / sell / swap</span></div>
                {curve.graduated && pool && (
                  <div className="banner" style={{ marginTop: 12 }}>
                    <strong>Graduated.</strong> Curve trading is closed. Pool reserves: {formatSol(pool.reserveSol)} SOL · {formatTokens(pool.reserveToken)} tokens.
                  </div>
                )}
              </div>
              <TradePanel mint={mint} curve={curve} pool={pool} tokenBalance={tokenBalance} tokenBalanceError={tokenBalanceError} solBalanceLamports={solBalance} onTraded={handleTraded} onPreview={setPreview} />
            </div>
          )}

          {tab === "txs" && (
            <div className="card">
              <h3>Transactions</h3>
              {solError && <p className="notice warn">Balance unavailable — RPC error, not a zero balance.</p>}
              {localTxs.length === 0 && onChainTxs.length === 0 && <p className="muted">No transactions yet — no transactions recorded for this token yet.</p>}
              {localTxs.length > 0 && (compact ? (
                <div>
                  {localTxs.map((t) => (
                    <TxHistoryCard key={t.signature} tx={t} showToken={false} />
                  ))}
                </div>
              ) : (
                <table className="table">
                  <thead><tr><th>Time</th><th>Side</th><th>Input</th><th>Output</th><th>Status</th><th>Signature</th></tr></thead>
                  <tbody>
                    {localTxs.map((t) => (
                      <tr key={t.signature}>
                        <td>{new Date(t.timestamp).toLocaleString()}</td>
                        <td>{t.side}</td>
                        <td>{t.input}</td>
                        <td>{t.output}</td>
                        <td>{t.status}</td>
                        <td><a href={explorerTxUrl(t.signature)} target="_blank" rel="noopener noreferrer" className="mono">{t.signature.slice(0, 8)}…</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
              {onChainTxs.length > 0 && (
                <>
                  <h3 style={{ marginTop: 20 }}>On-chain signatures (mint address)</h3>
                  <p className="small muted">From RPC getSignaturesForAddress — side/amount are not available from this call, so they are not shown.</p>
                  {compact ? (
                    <div>
                      {onChainTxs.map((t) => (
                        <OnChainSigRow key={t.signature} blockTime={t.blockTime} signature={t.signature} failed={t.err} />
                      ))}
                    </div>
                  ) : (
                  <table className="table">
                    <thead><tr><th>Time</th><th>Signature</th><th>Status</th></tr></thead>
                    <tbody>
                      {onChainTxs.map((t) => (
                        <tr key={t.signature}>
                          <td>{t.blockTime ? new Date(t.blockTime * 1000).toLocaleString() : "—"}</td>
                          <td><a href={explorerTxUrl(t.signature)} target="_blank" rel="noopener noreferrer" className="mono">{t.signature.slice(0, 12)}…</a></td>
                          <td>{t.err ? "failed" : "success"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  )}
                </>
              )}
            </div>
          )}

          {tab === "holders" && (
            <div className="card">
              <h3>Holders</h3>
              <p className="muted">Holder data not available — holder records aren&rsquo;t kept for Devnet tokens. Holder counts and distribution are not shown rather than invented.</p>
              {publicKey && tokenBalanceError && <p className="notice warn">Balance unavailable — RPC error, not a zero balance.</p>}
              {publicKey && tokenBalance !== null && (
                <div className="kv"><span className="k">Your balance</span><span className="v">{formatTokens(tokenBalance)} {symbol} (On-chain)</span></div>
              )}
            </div>
          )}

          <MobileTradeBar
            mint={mint} curve={curve} pool={pool}
            tokenBalance={tokenBalance} solBalanceLamports={solBalance}
            onTraded={handleTraded} onPreview={setPreview}
            name={name} symbol={symbol} spot={spot} progress={progress}
          />
        </>
      )}
    </div>
  );
}
