import { useState } from "react";
import { LogoMark } from "./Logo";
import { WalletButton } from "./WalletButton";
import { getWatchlist } from "../lib/store";
import type { Route } from "../App";

export function TopNav({ route, navigate }: { route: Route; navigate: (r: Route) => void }) {
  const [drawer, setDrawer] = useState(false);
  const isActive = (page: string) => (route.page === page ? "active" : "");
  return (
    <>
      <header className="topnav">
        <div className="logo" onClick={() => navigate({ page: "explore" })} role="button" tabIndex={0}>
          <LogoMark />
          <span className="logo-text">CurveNest</span>
          <span className="logo-tag">From Creation to Graduation</span>
        </div>
        <nav aria-label="Primary">
          <a className={isActive("explore")} onClick={() => navigate({ page: "explore" })}>Explore</a>
          <a className={isActive("create")} onClick={() => navigate({ page: "create" })}>Create</a>
          <a className={isActive("how")} onClick={() => navigate({ page: "how" })}>How it works</a>
        </nav>
        <div className="spacer" />
        <span className="devnet-pill"><span className="dot" /><span className="devnet-pill-full">DEVNET · TEST SOL</span><span className="devnet-pill-short">DEVNET</span></span>
        <WalletButton navigate={navigate} />
        <button className="hamburger" aria-label="Open menu" onClick={() => setDrawer(true)}>☰</button>
      </header>
      {drawer && (
        <>
          <div className="drawer-overlay" onClick={() => setDrawer(false)} />
          <div className="drawer" role="dialog" aria-label="Menu">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <LogoMark size={30} />
              <strong>CurveNest</strong>
              <span className="badge badge-devnet">DEVNET</span>
              <button className="copy-btn" style={{ marginLeft: "auto" }} onClick={() => setDrawer(false)}>✕ Close</button>
            </div>
            <h4 style={{ fontSize: 11, letterSpacing: "0.08em", color: "var(--muted)" }}>NAVIGATION</h4>
            {(
              [
                ["Explore", { page: "explore" } as Route],
                ["Watchlist", { page: "watchlist" } as Route],
                ["Create Token", { page: "create" } as Route],
                ["Activity", { page: "activity" } as Route],
                ["Portfolio", { page: "portfolio" } as Route],
              ] as const
            ).map(([label, r]) => (
              <div key={label} className="side-item" onClick={() => { setDrawer(false); navigate(r); }}>
                {label}
              </div>
            ))}
            <h4 style={{ fontSize: 11, letterSpacing: "0.08em", color: "var(--muted)", marginTop: 20 }}>LEARN &amp; SUPPORT</h4>
            <div className="side-item" onClick={() => { setDrawer(false); navigate({ page: "how" }); }}>How it works</div>
            <div className="side-item" onClick={() => { setDrawer(false); navigate({ page: "help" }); }}>Help &amp; Support</div>
            <p className="tiny muted" style={{ marginTop: 24 }}>CurveNest · Devnet Version</p>
          </div>
        </>
      )}
    </>
  );
}

export function Sidebar({ route, navigate, tokenCtx }: { route: Route; navigate: (r: Route) => void; tokenCtx?: { name: string; symbol: string; status: string } }) {
  if (route.page === "token" && tokenCtx) {
    return (
      <aside className="sidebar" aria-label="Token navigation">
        <h4>Token</h4>
        <div className="side-info"><strong style={{ color: "var(--text)" }}>{tokenCtx.name}</strong><br />{tokenCtx.symbol}</div>
        <h4>Token Overview</h4>
        <div className="side-item active"><span aria-hidden>◈</span> <span className="side-label">Overview</span></div>
        <div className="side-item"><span aria-hidden>📈</span> <span className="side-label">Bonding Curve</span></div>
        <div className="side-item"><span aria-hidden>⇄</span> <span className="side-label">Transactions</span></div>
        <div className="side-item"><span aria-hidden>👥</span> <span className="side-label">Holders</span></div>
        <h4>Token Status</h4>
        <div className="side-info">Status: <strong style={{ color: "var(--text)" }}>{tokenCtx.status}</strong></div>
        <div className="side-item" onClick={() => navigate({ page: "explore" })}><span aria-hidden>←</span> <span className="side-label">Back to Explore</span></div>
      </aside>
    );
  }
  if (route.page === "create") {
    return (
      <aside className="sidebar" aria-label="Create steps">
        <h4>Create Token</h4>
        <div className="side-item"><span aria-hidden>1</span> <span className="side-label">Token Details</span></div>
        <div className="side-item"><span aria-hidden>2</span> <span className="side-label">Token Image</span></div>
        <div className="side-item"><span aria-hidden>3</span> <span className="side-label">Review &amp; Create</span></div>
        <h4>Network</h4>
        <div className="side-info">Solana Devnet · test SOL only. Supply 1,000,000 · 6 decimals · linear curve · graduation 800,000 sold.</div>
      </aside>
    );
  }
  return (
    <aside className="sidebar" aria-label="Discover navigation">
      <h4>Discover</h4>
      <div className="side-item active" onClick={() => navigate({ page: "explore" })}><span aria-hidden>🧭</span> <span className="side-label">Explore</span></div>
      <div className="side-item" onClick={() => navigate({ page: "watchlist" })}><span aria-hidden>🔖</span> <span className="side-label">Watchlist ({getWatchlist().length})</span></div>
      <div className="side-item" onClick={() => navigate({ page: "activity" })}><span aria-hidden>◷</span> <span className="side-label">My Transactions</span></div>
      <div className="side-item" onClick={() => navigate({ page: "portfolio" })}><span aria-hidden>💼</span> <span className="side-label">Portfolio</span></div>
      <h4>Help</h4>
      <div className="side-item" onClick={() => navigate({ page: "how" })}><span aria-hidden>?</span> <span className="side-label">How CurveNest Works</span></div>
      <div className="side-item" onClick={() => navigate({ page: "help" })}><span aria-hidden>?</span> <span className="side-label">Help &amp; Support</span></div>
      <div className="side-info">Devnet only. Tokens and SOL here are test assets with no real value.</div>
    </aside>
  );
}

export function BottomNav({ route, navigate }: { route: Route; navigate: (r: Route) => void }) {
  const active = (p: string) => (route.page === p ? "active" : "");
  return (
    <nav className="bottom-nav" aria-label="Mobile navigation">
      <button className={active("explore")} onClick={() => navigate({ page: "explore" })}>🧭<span>Explore</span></button>
      <button className={active("watchlist")} onClick={() => navigate({ page: "watchlist" })}>🔖<span>Watchlist</span></button>
      <button className="create-fab" aria-label="Create token" onClick={() => navigate({ page: "create" })}>+</button>
      <button className={active("activity")} onClick={() => navigate({ page: "activity" })}>◷<span>Activity</span></button>
    </nav>
  );
}
