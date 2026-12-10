import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { fetchCurve, fetchPool, type CurveStateData, type PoolStateData } from "../lib/solana";
import { formatSol, formatTokens, sellPayout, spotPriceLamports, swapSellQuote } from "../lib/curve";
import { getLocalToken } from "../lib/store";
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
  /** False when the token isn't in this browser's local records (e.g. bought on another device). */
  known: boolean;
}

export function PortfolioPage({ navigate }: { navigate: (r: Route) => void }) {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [solBalance, setSolBalance] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
            : sellPayout(curve.supply, balance).payout;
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
      setHoldings(found.filter((h): h is Holding => h !== null));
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

  return (
    <div>
      <div className="hero">
        <h1>Portfolio</h1>
        <p>Tokens this wallet holds on CurveNest, valued at what you&rsquo;d receive selling them now (after the 1% fee). Balances come from the chain, so tokens bought on another device show up too.</p>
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
            <div className="kv"><span className="k">Total value</span><span className="v">{loading && holdings === null ? "Loading…" : `${formatSol(total)} SOL`}</span></div>
            <div className="kv"><span className="k">SOL (Devnet test SOL)</span><span className="v">{solBalance === null ? "Loading…" : `${formatSol(solBalance)} SOL`}</span></div>
            <div className="kv"><span className="k">Tokens, if sold now</span><span className="v">{loading && holdings === null ? "Loading…" : `${formatSol(totalSellValue)} SOL`}</span></div>
            <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={load} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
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
              {holdings?.map((h) => {
                const priceNow =
                  h.curve.graduated && h.pool
                    ? (h.pool.reserveSol * 1_000_000n) / h.pool.reserveToken
                    : h.curve.graduated
                      ? null
                      : spotPriceLamports(h.curve.supply);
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
                    </div>
                    <div className="kv"><span className="k">Balance</span><span className="v">{formatTokens(h.balance)} {h.symbol}</span></div>
                    <div className="kv"><span className="k">Price now</span><span className="v">{priceNow === null ? "—" : `${formatSol(priceNow)} SOL / token`}</span></div>
                    <div className="kv"><span className="k">{h.curve.graduated ? "Swap value" : "Sell value"}</span><span className="v">{formatSol(h.sellValue)} SOL</span></div>
                    {!h.known && <div className="tiny muted" style={{ marginTop: 8 }}>Not in this browser&rsquo;s records — tap to open.</div>}
                    <div className="tiny muted" style={{ marginTop: 8 }}>Devnet token — has no real market value</div>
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
