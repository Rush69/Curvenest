import { useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { getLocalTokens, getLocalTxs, type LocalToken } from "../lib/store";
import { fetchCurve } from "../lib/solana";
import {
  CACHE_STALE_MS, canScanNow, loadCachedSnapshot, recordScanAttempt, saveSnapshot,
  scanCooldownRemainingMs, scanCurves, takeDiscoveryCacheInvalidated, type DiscoverySnapshot,
} from "../lib/discovery";
import { TokenCard } from "../components/TokenCard";
import type { Route } from "../App";

type Filter = "all" | "new" | "active" | "graduated";
type Sort = "newest" | "activity";
type ScanStatus = "loading" | "scanning" | "ready" | "failed";

/** A token row: either a local record, or a curve found by the on-chain scan.
 *  Discovered rows take their name/symbol from the mint's Metaplex Metadata
 *  account when it exists; only curves with no metadata yet show
 *  "Unknown token". Discovered rows carry createdAt 0: the creation time is
 *  genuinely unknown (finding it would need paging the mint's history), so
 *  they sort last under "Recently launched" and never appear under "New". */
interface ExploreToken extends LocalToken {
  source: "local" | "discovered";
}

export function ExplorePage({ navigate }: { navigate: (r: Route) => void }) {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [localTokens, setLocalTokens] = useState<LocalToken[]>(() => getLocalTokens());
  const [snapshot, setSnapshot] = useState<DiscoverySnapshot | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [scanStatus, setScanStatus] = useState<ScanStatus>("loading");
  const [notice, setNotice] = useState("");
  const [fallbackCurveInfo, setFallbackCurveInfo] = useState<Record<string, { supply: bigint; threshold: bigint } | null>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const scanningRef = useRef(false);

  // One controlled scan: a single getProgramAccounts call with retries.
  // On success the snapshot is saved to IndexedDB; on failure the old cache
  // (if any) stays on screen and the failure is shown, never a partial list.
  const runScan = async (reason: string) => {
    if (scanningRef.current) return;
    if (!canScanNow()) {
      setNotice(`Scan cooldown — try again in ${Math.ceil(scanCooldownRemainingMs() / 1000)}s.`);
      return;
    }
    scanningRef.current = true;
    setScanStatus("scanning");
    setNotice("");
    recordScanAttempt();
    try {
      const snap = await scanCurves();
      await saveSnapshot(snap);
      setSnapshot(snap);
      setFromCache(false);
      setScanStatus("ready");
    } catch {
      setScanStatus(snapshot ? "ready" : "failed");
      if (!snapshot) setNotice("");
    } finally {
      scanningRef.current = false;
    }
    void reason;
  };

  // Mount: show the cached snapshot at once (stale-while-revalidate), then
  // scan in the background when there is no cache or it is older than 5 min
  // — or when a trade landed after the snapshot was taken (the invalidation
  // flag): the cached numbers are pre-trade, so rescan at once instead of
  // showing them for up to 5 more minutes.
  useEffect(() => {
    setLocalTokens(getLocalTokens());
    let cancelled = false;
    (async () => {
      const cached = await loadCachedSnapshot();
      if (cancelled) return;
      const invalidated = takeDiscoveryCacheInvalidated();
      if (cached) {
        setSnapshot(cached);
        setFromCache(true);
        setScanStatus("ready");
        if (invalidated || Date.now() - cached.scannedAt > CACHE_STALE_MS) {
          void runScan(invalidated ? "trade-invalidation" : "stale-cache");
        }
      } else {
        void runScan("no-cache");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Returning to the tab revalidates only when the cache is older than 5 min
  // — or when a trade landed while this page was mounted.
  useEffect(() => {
    const onFocus = () => {
      if (takeDiscoveryCacheInvalidated()) {
        void runScan("trade-invalidation");
        return;
      }
      if (snapshot && Date.now() - snapshot.scannedAt > CACHE_STALE_MS) void runScan("focus");
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  // Curve progress comes from the scan when available; local tokens the scan
  // did not return (scan failed, or the curve was created after the scan)
  // fall back to one fetchCurve call each, as before.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out: Record<string, { supply: bigint; threshold: bigint } | null> = {};
      const scanned = new Set((snapshot?.curves ?? []).map((c) => c.mint));
      for (const t of localTokens) {
        if (scanned.has(t.mint)) continue;
        try {
          const c = await fetchCurve(new PublicKey(t.mint));
          out[t.mint] = c ? { supply: c.supply, threshold: c.graduationThreshold } : null;
        } catch {
          out[t.mint] = null;
        }
      }
      if (!cancelled) setFallbackCurveInfo(out);
    })();
    return () => { cancelled = true; };
  }, [localTokens, snapshot]);

  const tokens: ExploreToken[] = useMemo(() => {
    const localMints = new Set(localTokens.map((t) => t.mint));
    const discovered: ExploreToken[] = (snapshot?.curves ?? [])
      .filter((c) => !localMints.has(c.mint))
      .map((c) => ({
        mint: c.mint,
        name: c.name ?? "Unknown token",
        symbol: c.symbol ?? "",
        description: "",
        creator: c.creator,
        createdAt: 0,
        source: "discovered" as const,
      }));
    return [
      ...localTokens.map((t) => ({ ...t, source: "local" as const })),
      ...discovered,
    ];
  }, [localTokens, snapshot]);

  const curveInfo = useMemo(() => {
    const out: Record<string, { supply: bigint; threshold: bigint } | null> = { ...fallbackCurveInfo };
    for (const c of snapshot?.curves ?? []) {
      out[c.mint] = { supply: c.supply, threshold: c.graduationThreshold };
    }
    return out;
  }, [snapshot, fallbackCurveInfo]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = tokens.filter((t) => !q || t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q) || t.mint.toLowerCase().includes(q));
    if (filter === "new") list = list.filter((t) => t.createdAt > 0 && Date.now() - t.createdAt < 7 * 24 * 3600 * 1000);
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

  const scanLine = (() => {
    if (scanStatus === "loading" || scanStatus === "scanning") return "Scanning Devnet for tokens…";
    if (scanStatus === "failed") return "Scan failed — showing tokens saved in this browser.";
    if (!snapshot) return "";
    const time = new Date(snapshot.scannedAt).toLocaleTimeString();
    // A cached snapshot younger than 5 min is fresh, not stale: label it like
    // a fresh scan. Only an older cache gets "may be outdated".
    const stale = Date.now() - snapshot.scannedAt > CACHE_STALE_MS;
    if (fromCache && stale) return `Saved scan · ${snapshot.curves.length} token${snapshot.curves.length === 1 ? "" : "s"} · updated ${time} · may be outdated`;
    return `On-chain scan · ${snapshot.curves.length} token${snapshot.curves.length === 1 ? "" : "s"} · updated ${time} · complete`;
  })();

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
        <input className="input search" placeholder="Search by name, symbol or mint…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tokens" />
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

      <p className="small muted" style={{ marginBottom: 12 }}>
        {scanLine}
        {(scanStatus === "ready" || scanStatus === "failed") && (
          <>{" "}<button className="copy-btn" onClick={() => void runScan("manual")}>
            {scanStatus === "failed" ? "Try again" : "Refresh"}
          </button></>
        )}
        {notice && <>{" "}<span>{notice}</span></>}
      </p>

      {tokens.length === 0 && (scanStatus === "loading" || scanStatus === "scanning") ? (
        <div className="card empty">
          <h3>Scanning Devnet…</h3>
          <p>Looking for tokens created on CurveNest. This takes a few seconds.</p>
        </div>
      ) : tokens.length === 0 && scanStatus === "failed" ? (
        <div className="card empty">
          <h3>Couldn&rsquo;t scan Devnet</h3>
          <p>The token list couldn&rsquo;t be loaded. Check your connection and try again — nothing was lost.</p>
          <button className="btn btn-primary" onClick={() => void runScan("manual-retry")}>Try again</button>
        </div>
      ) : tokens.length === 0 ? (
        <div className="card empty">
          <h3>No tokens on Devnet yet</h3>
          <p>
            {connected
              ? <>You&rsquo;re connected. Get free test SOL from <a href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">faucet.solana.com</a> if your balance is low — you&rsquo;ll need test SOL before you can create or trade tokens.</>
              : <>First, connect Phantom or Solflare and switch to Solana Devnet. Then get free test SOL from <a href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">faucet.solana.com</a>. You&rsquo;ll need both before you can create or trade tokens.</>}
          </p>
          {connected
            ? <a className="btn btn-primary" href="https://faucet.solana.com" target="_blank" rel="noopener noreferrer">Get test SOL</a>
            : <button className="btn btn-primary" onClick={() => setVisible(true)}>Connect wallet</button>}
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
              <TokenCard key={t.mint} token={t} supply={curveInfo[t.mint]?.supply ?? null} threshold={curveInfo[t.mint]?.threshold ?? null} onOpen={() => navigate({ page: "token", mint: t.mint })} />
            ))}
          </div>
        </>
      )}
      <p className="footer-note">All prices, market caps and progress shown are from on-chain program state (labelled On-chain) or local records. Devnet token — has no real market value.</p>
    </div>
  );
}
