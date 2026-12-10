import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getLocalTokens, getLocalTxs, getWatchlist } from "../lib/store";
import { explorerTxUrl, fetchCurve } from "../lib/solana";
import { TokenCard } from "../components/TokenCard";
import { TxHistoryCard } from "../components/TxCards";
import { useIsMobile } from "../lib/useIsMobile";
import type { Route } from "../App";

export function ActivityPage({ navigate }: { navigate: (r: Route) => void }) {
  const txs = getLocalTxs();
  const compact = useIsMobile();
  return (
    <div>
      <div className="hero"><h1>My Transactions</h1><p>Transactions made through this app, from this browser's local record. On-chain status is only shown after finalization.</p></div>
      {txs.length === 0 ? (
        <div className="card empty">
          <h3>Coming soon — no activity yet</h3>
          <p>No local transactions recorded. Buy, sell, swap or create a token and it will appear here.</p>
          <button className="btn btn-primary" onClick={() => navigate({ page: "explore" })}>Explore tokens</button>
        </div>
      ) : compact ? (
        <div>
          {txs.map((t) => (
            <TxHistoryCard key={t.signature} tx={t} showToken onOpenToken={() => navigate({ page: "token", mint: t.mint })} />
          ))}
        </div>
      ) : (
        <div className="card">
          <table className="table">
            <thead><tr><th>Time</th><th>Side</th><th>Token</th><th>Input</th><th>Output</th><th>Status</th><th>Signature</th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.signature}>
                  <td>{new Date(t.timestamp).toLocaleString()}</td>
                  <td>{t.side}</td>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); navigate({ page: "token", mint: t.mint }); }} className="mono">{t.mint.slice(0, 8)}…</a></td>
                  <td>{t.input}</td>
                  <td>{t.output}</td>
                  <td>{t.status}</td>
                  <td><a href={explorerTxUrl(t.signature)} target="_blank" rel="noopener noreferrer" className="mono">{t.signature.slice(0, 8)}…</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function WatchlistPage({ navigate }: { navigate: (r: Route) => void }) {
  const list = getWatchlist();
  const tokens = getLocalTokens().filter((t) => list.includes(t.mint));
  const [curveInfo, setCurveInfo] = useState<Record<string, { supply: bigint; threshold: bigint } | null>>({});
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out: Record<string, { supply: bigint; threshold: bigint } | null> = {};
      for (const t of tokens) {
        try {
          const c = await fetchCurve(new PublicKey(t.mint));
          out[t.mint] = c ? { supply: c.supply, threshold: c.graduationThreshold } : null;
        } catch {
          out[t.mint] = null;
        }
      }
      if (!cancelled) setCurveInfo(out);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.join(",")]);
  return (
    <div>
      <div className="hero"><h1>Watchlist</h1><p>Tokens you starred. Stored locally in this browser.</p></div>
      {tokens.length === 0 ? (
        <div className="card empty">
          <h3>Coming soon — watchlist is empty</h3>
          <p>Star a token on its detail page and it will appear here.</p>
          <button className="btn btn-primary" onClick={() => navigate({ page: "explore" })}>Explore tokens</button>
        </div>
      ) : (
        <div className="token-grid">
          {tokens.map((t) => (
            <TokenCard key={t.mint} token={t} supply={curveInfo[t.mint]?.supply ?? null} threshold={curveInfo[t.mint]?.threshold ?? null} onOpen={() => navigate({ page: "token", mint: t.mint })} />
          ))}
        </div>
      )}
    </div>
  );
}
