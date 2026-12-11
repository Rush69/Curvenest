import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { fetchCurve, fetchPool, type CurveStateData, type PoolStateData } from "../lib/solana";
import { formatSol, formatSolShort, formatTokensGrouped, sellPayout, spotPriceLamports, swapSellQuote } from "../lib/curve";
import { getLocalToken } from "../lib/store";
import { fetchMetadataForMints } from "../lib/discovery";
import { TokenAvatar } from "../components/Logo";
import type { Route } from "../App";

interface Holding {
  mint: string;
  name: string;
  symbol: string;
  balance: bigint; // base units
  curve: CurveStateData;
  pool: PoolStateData | null;
  /** Lamports you'd receive selling the whole balance now, after the 1% fee. */
  sellValue: bigint;
  /** False when neither this browser's local records nor on-chain metadata
   *  named the token (e.g. bought on another device before metadata existed). */
  known: boolean;
}

/** SOL value shown to 4 decimals for scanning; tap to copy the exact amount. */
function CopyableSol({ lamports, className, copyKey, copiedKey, onCopy }: {
  lamports: bigint;
  className: string;
  copyKey: string;
  copiedKey: string | null;
  onCopy: (key: string, exact: string) => void;
}) {
  const exact = `${formatSol(lamports)} SOL`;
  return (
    <span
      className={className}
      role="button"
      tabIndex={0}
      title={`${exact} — tap to copy exact value`}
      onClick={() => onCopy(copyKey, exact)}
      onKeyDown={(e) => { if (e.key === "Enter") onCopy(copyKey, exact); }}
    >
      {copiedKey === copyKey ? "✓ Copied" : `${formatSolShort(lamports)} SOL`}
    </span>
  );
}

export function PortfolioPage({ navigate }: { navigate: (r: Route) => void }) {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [solBalance, setSolBalance] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyExact = (key: string, exact: string) => {
    navigator.clipboard.writeText(exact).catch(() => undefined);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1200);
  };

  const load = useCallback(async () => {
    if (!publicKey) return;
    setLoading(true);
    setError(null);
    try {
      const [sol, accounts] = await Promise.all([
        connection.getBalance(publicKey),
        connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID }),
      ]);
      setSolBalance(BigInt(sol));
      const withBalance = accounts.value.filter((a) => {
        const info = (a.account.data as { parsed: { info: { tokenAmount: { amount: string } } } }).parsed.info;
        return BigInt(info.tokenAmount.amount) > 0n;
      });
      const found = await Promise.all(
        withBalance.map(async (a) => {
          const info = (a.account.data as { parsed: { info: { mint: string; tokenAmount: { amount: string } } } }).parsed.info;
          const mintStr = info.mint;
          const balance = BigInt(info.tokenAmount.amount);
          const curve = await fetchCurve(new PublicKey(mintStr));
          if (!curve) return null; // not a CurveNest token
          const pool = curve.graduated ? await fetchPool(new PublicKey(mintStr)) : null;
          const sellValue = curve.graduated
            ? (pool ? swapSellQuote(pool.reserveSol, pool.reserveToken, balance).payout : 0n)
            : sellPayout(curve.supply, balance, curve.basePrice, curve.slope).payout;
          const local = getLocalToken(mintStr);
          return {
            mint: mintStr,
            name: local?.name ?? "Unknown token",
            symbol: local?.symbol ?? mintStr.slice(0, 4),
            balance,
            curve,
            pool,
            sellValue,
            known: !!local,
          } as Holding;
        })
      );
      // Names come from on-chain Metaplex metadata first (same source as
      // Explore/TokenDetail, including the fallback names for the two
      // revoked-authority test mints), then this browser's local records.
      // Local records alone left every token bought on another device — or
      // created by a script, like Verify — as "Unknown token".
      const list = found.filter((h): h is Holding => h !== null);
      let metas = new Map<string, { name: string; symbol: string }>();
      try {
        metas = await fetchMetadataForMints(connection, list.map((h) => new PublicKey(h.mint)));
      } catch {
        /* metadata is best-effort: balances still show with local names */
      }
      setHoldings(list.map((h) => {
        const meta = metas.get(h.mint);
        return {
          ...h,
          name: meta?.name || h.name,
          symbol: meta?.symbol || h.symbol,
          known: h.known || !!meta,
        };
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [connection, publicKey]);

  useEffect(() => {
    if (connected && publicKey) load();
    else {
      setHoldings(null);
      setSolBalance(null);
    }
  }, [connected, publicKey, load]);

  const totalSellValue = holdings?.reduce((s, h) => s + h.sellValue, 0n) ?? 0n;
  const total = (solBalance ?? 0n) + totalSellValue;
  const sorted = [...(holdings ?? [])].sort((a, b) => (b.sellValue > a.sellValue ? 1 : b.sellValue < a.sellValue ? -1 : 0));

  return (
    <div>
      <div className="hero">
        <h1>Portfolio</h1>
        <p>Your CurveNest token balances and estimated sell value.</p>
      </div>
      {!connected || !publicKey ? (
        <div className="card empty">
          <h3>Connect your wallet</h3>
          <p>Connect to see your CurveNest holdings.</p>
          <button className="btn btn-primary" onClick={() => setVisible(true)}>Connect Wallet</button>
        </div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="kv"><span className="k">Total value</span>{loading && holdings === null ? <span className="v">Loading…</span> : <CopyableSol lamports={total} className="v num copyable" copyKey="total" copiedKey={copiedKey} onCopy={copyExact} />}</div>
            <div className="kv"><span className="k">SOL (Devnet test SOL)</span>{solBalance === null ? <span className="v">Loading…</span> : <CopyableSol lamports={solBalance} className="v num copyable" copyKey="sol" copiedKey={copiedKey} onCopy={copyExact} />}</div>
            <div className="kv"><span className="k">Estimated sell value</span>{loading && holdings === null ? <span className="v">Loading…</span> : <CopyableSol lamports={totalSellValue} className="v num copyable" copyKey="tokens" copiedKey={copiedKey} onCopy={copyExact} />}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 8 }}>
              <p className="tiny muted" style={{ margin: 0 }}>Devnet estimates only — no real-world value, after the 1% fee. Balances from the chain; tap a SOL value to copy it.</p>
              <button className="btn btn-ghost btn-sm" style={{ flex: "none" }} onClick={load} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
            </div>
          </div>
          {error && (
            <div className="notice err" style={{ marginBottom: 12 }}>
              Couldn&rsquo;t load holdings: {error}{" "}
              <button className="btn btn-ghost btn-sm" onClick={load}>Retry</button>
            </div>
          )}
          {loading && holdings === null ? (
            <div className="card empty"><p>Loading holdings…</p></div>
          ) : holdings && holdings.length === 0 ? (
            <div className="card empty">
              <h3>No CurveNest tokens yet</h3>
              <p>This wallet holds no CurveNest tokens. Create one or buy on Explore.</p>
              <button className="btn btn-primary" onClick={() => navigate({ page: "explore" })}>Explore tokens</button>
            </div>
          ) : (
            <div className="token-grid">
              {sorted.map((h) => {
                // Per-token price is far below 0.0001 SOL, so 4-decimal SOL would
                // round it to zero — show full-precision SOL, with exact lamports below.
                const priceLamports =
                  h.curve.graduated && h.pool
                    ? (h.pool.reserveSol * 1_000_000n) / h.pool.reserveToken
                    : h.curve.graduated
                      ? null
                      : spotPriceLamports(h.curve.supply, h.curve.basePrice, h.curve.slope);
                const share = total > 0n ? Number((h.sellValue * 1000n + total / 2n) / total) / 10 : null;
                return (
                  <article
                    key={h.mint}
                    className="card token-card"
                    onClick={() => navigate({ page: "token", mint: h.mint })}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter") navigate({ page: "token", mint: h.mint }); }}
                  >
                    <div className="card-head">
                      <TokenAvatar name={h.name} symbol={h.symbol} />
                      <div style={{ minWidth: 0 }}>
                        <h3>{h.name}</h3>
                        <div className="sym">
                          ${h.symbol} · {h.curve.graduated ? <span className="badge badge-graduated">GRADUATED</span> : <span className="badge badge-bonding">BONDING</span>}
                        </div>
                      </div>
                      <span className="card-chevron" aria-hidden>›</span>
                    </div>
                    <div className="kv"><span className="k">Balance</span><span className="v num">{formatTokensGrouped(h.balance)} {h.symbol}</span></div>
                    <div className="kv"><span className="k">Price now</span><span className="v">{priceLamports === null ? "—" : <><span className="num">{formatSol(priceLamports)} SOL / token</span><br /><span className="tiny muted">{Number(priceLamports).toLocaleString("en-US")} lamports</span></>}</span></div>
                    <div className="kv"><span className="k">{h.curve.graduated ? "Swap value" : "Sell value"}</span><span className="v"><CopyableSol lamports={h.sellValue} className="num copyable" copyKey={`sell-${h.mint}`} copiedKey={copiedKey} onCopy={copyExact} /><br /><span className="tiny muted">{share === null ? "—" : `${share.toFixed(1)}% of total`}</span></span></div>
                    {!h.known && <div className="tiny muted" style={{ marginTop: 8 }}>Not in this browser&rsquo;s records — tap to open.</div>}
                  </article>
                );
              })}
            </div>
          )}
          <p className="tiny muted" style={{ marginTop: 16 }}>Only CurveNest tokens are shown. Other tokens in this wallet are not listed.</p>
        </>
      )}
    </div>
  );
}
