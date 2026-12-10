import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getLocalTokens, getLocalTxs, type LocalToken } from "../lib/store";
import { fetchCurve } from "../lib/solana";
import { TokenCard } from "../components/TokenCard";
import type { Route } from "../App";

type Filter = "all" | "new" | "active" | "graduated";
type Sort = "newest" | "activity";

export function ExplorePage({ navigate }: { navigate: (r: Route) => void }) {
  const [tokens, setTokens] = useState<LocalToken[]>(() => getLocalTokens());
  const [supplies, setSupplies] = useState<Record<string, bigint | null>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");

  useEffect(() => {
    setTokens(getLocalTokens());
    let cancelled = false;
    (async () => {
      const out: Record<string, bigint | null> = {};
      for (const t of getLocalTokens()) {
        try {
          const c = await fetchCurve(new PublicKey(t.mint));
          out[t.mint] = c ? c.supply : null;
        } catch {
          out[t.mint] = null;
        }
      }
      if (!cancelled) setSupplies(out);
    })();
    return () => { cancelled = true; };
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = tokens.filter((t) => !q || t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q));
    if (filter === "new") list = list.filter((t) => Date.now() - t.createdAt < 7 * 24 * 3600 * 1000);
    if (filter === "active") list = list.filter((t) => (supplies[t.mint] ?? 0n) > 0n);
    if (filter === "graduated") list = list.filter((t) => (supplies[t.mint] ?? 0n) >= 800_000_000_000n);
    list = [...list].sort((a, b) => {
      if (sort === "activity") return getLocalTxs(b.mint).length - getLocalTxs(a.mint).length || b.createdAt - a.createdAt;
      return b.createdAt - a.createdAt;
    });
    return list;
  }, [tokens, search, filter, sort, supplies]);

  return (
    <div>
      <div className="hero">
        <h1>Find your next community.</h1>
        <p>Launch and trade tokens on a bonding curve — from creation to graduation. All on Solana Devnet, with test SOL.</p>
      </div>
      <div className="banner">
        <strong>You're on Devnet — this is a test playground.</strong><br />
        Eksperimen dengan token di Devnet. Token dan SOL di sini adalah untuk pengujian, bukan uang sungguhan.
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
            {f === "all" ? "All" : f === "new" ? "Baru" : f === "active" ? "Aktif" : "Lulus kurva"}
          </button>
        ))}
        <a className="chip" href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Get test SOL (faucet ↗)</a>
      </div>

      {tokens.length === 0 ? (
        <div className="card empty">
          <h3>Belum ada token — buat token pertama</h3>
          <p>No tokens have been created through this app yet. Tokens are listed from this browser's local record — there is no indexer.</p>
          <button className="btn btn-primary" onClick={() => navigate({ page: "create" })}>Create your first token</button>
        </div>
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
              <TokenCard key={t.mint} token={t} supply={supplies[t.mint] ?? null} onOpen={() => navigate({ page: "token", mint: t.mint })} />
            ))}
          </div>
        </>
      )}
      <p className="footer-note">All prices, market caps and progress shown are from on-chain program state (labelled On-chain) or local records. Token Devnet — tidak memiliki nilai pasar nyata.</p>
    </div>
  );
}
