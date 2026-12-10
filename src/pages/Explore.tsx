import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { getLocalTokens, getLocalTxs, type LocalToken } from "../lib/store";
import { fetchCurve } from "../lib/solana";
import { TokenCard } from "../components/TokenCard";
import type { Route } from "../App";

type Filter = "all" | "new" | "active" | "graduated";
type Sort = "newest" | "activity";

export function ExplorePage({ navigate }: { navigate: (r: Route) => void }) {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [tokens, setTokens] = useState<LocalToken[]>(() => getLocalTokens());
  const [curveInfo, setCurveInfo] = useState<Record<string, { supply: bigint; threshold: bigint } | null>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");

  useEffect(() => {
    setTokens(getLocalTokens());
    let cancelled = false;
    (async () => {
      const out: Record<string, { supply: bigint; threshold: bigint } | null> = {};
      for (const t of getLocalTokens()) {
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
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = tokens.filter((t) => !q || t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q));
    if (filter === "new") list = list.filter((t) => Date.now() - t.createdAt < 7 * 24 * 3600 * 1000);
    if (filter === "active") list = list.filter((t) => (curveInfo[t.mint]?.supply ?? 0n) > 0n);
    if (filter === "graduated") list = list.filter((t) => {
      const c = curveInfo[t.mint];
      return c ? c.supply >= c.threshold : false;
    });
    list = [...list].sort((a, b) => {
      if (sort === "activity") return getLocalTxs(b.mint).length - getLocalTxs(a.mint).length || b.createdAt - a.createdAt;
      return b.createdAt - a.createdAt;
    });
    return list;
  }, [tokens, search, filter, sort, curveInfo]);

  return (
    <div>
      <div className="hero">
        <h1>Create and trade tokens on Solana Devnet</h1>
        <p>Buy and sell tokens on a curve: the price changes as people buy. Use test SOL only. Devnet tokens have no real-world value.</p>
      </div>
      <div className="banner">
        <strong>You're on Devnet — this is a test playground.</strong><br />
        Experiment with tokens on Devnet. Tokens and SOL here are for testing, not real money.
      </div>
      <div className="toolbar">
        <input className="input search" placeholder="Search by name or symbol…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tokens" />
        <select className="select" style={{ width: 180 }} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort tokens">
          <option value="newest">Recently launched</option>
          <option value="activity">Most active</option>
        </select>
        <button className="btn btn-primary" onClick={() => navigate({ page: "create" })}>+ Create token</button>
      </div>
      <div className="chip-row" style={{ marginBottom: 18 }} role="group" aria-label="Filters">
        {(["all", "new", "active", "graduated"] as const).map((f) => (
          <button key={f} className={`chip ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
            {f === "all" ? "All" : f === "new" ? "New" : f === "active" ? "Active" : "Graduated"}
          </button>
        ))}
        <a className="chip" href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Get test SOL (faucet ↗)</a>
      </div>

      {tokens.length === 0 ? (
        <>
          <div className="card empty">
            <h3>Get started on Devnet</h3>
            <p>
              {connected
                ? <>You&rsquo;re connected. Get free test SOL from <a href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">faucet.solana.com</a> if your balance is low — you&rsquo;ll need test SOL before you can create or trade tokens.</>
                : <>First, connect Phantom or Solflare and switch to Solana Devnet. Then get free test SOL from <a href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">faucet.solana.com</a>. You&rsquo;ll need both before you can create or trade tokens.</>}
            </p>
            {connected
              ? <a className="btn btn-primary" href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">Get test SOL</a>
              : <button className="btn btn-primary" onClick={() => setVisible(true)}>Connect wallet</button>}
          </div>
          <p className="small muted" style={{ marginTop: 12 }}>Explore only shows tokens recorded in this browser. Tokens created in another browser or on another device won&rsquo;t appear here.</p>
        </>
      ) : visible.length === 0 ? (
        <div className="card empty">
          <h3>No tokens match</h3>
          <p>Try a different search or filter.</p>
        </div>
      ) : (
        <>
          <p className="small muted">{visible.length} token{visible.length === 1 ? "" : "s"} · prices and progress from on-chain state where available.</p>
          <div className="token-grid">
            {visible.map((t) => (
              <TokenCard key={t.mint} token={t} supply={curveInfo[t.mint]?.supply ?? null} threshold={curveInfo[t.mint]?.threshold ?? null} onOpen={() => navigate({ page: "token", mint: t.mint })} />
            ))}
          </div>
        </>
      )}
      <p className="footer-note">All prices, market caps and progress shown are from on-chain program state (labelled On-chain) or local records. Devnet token — has no real market value.</p>
    </div>
  );
}
