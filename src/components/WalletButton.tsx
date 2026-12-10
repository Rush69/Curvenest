import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { explorerAddressUrl } from "../lib/solana";
import type { Route } from "../App";

function shortAddr(addr: string) {
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function WalletButton({ navigate }: { navigate: (r: Route) => void }) {
  const { publicKey, connected, connecting, disconnect } = useWallet();
  const { connection } = useConnection();
  const { setVisible } = useWalletModal();
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceError, setBalanceError] = useState(false);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const refreshBalance = async () => {
    if (!publicKey) return;
    try {
      const lamports = await connection.getBalance(publicKey);
      setBalance(lamports / LAMPORTS_PER_SOL);
      setBalanceError(false);
    } catch {
      setBalanceError(true);
    }
  };

  useEffect(() => {
    if (connected && publicKey) refreshBalance();
    else setBalance(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, publicKey]);

  // Refresh balance when the tab becomes active again (stale-balance guard).
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && connected) refreshBalance();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  if (connecting) {
    return (
      <button className="btn btn-ghost btn-sm" disabled>
        <span className="spinner" /> Connecting…
      </button>
    );
  }

  if (!connected || !publicKey) {
    return (
      <button className="btn btn-primary btn-sm" onClick={() => setVisible(true)}>
        <span aria-hidden>◈</span> <span className="connect-label-full">Connect Wallet</span>
      </button>
    );
  }

  const addr = publicKey.toBase58();
  return (
    <div className="dropdown">
      <button className="wallet-chip" onClick={() => setOpen((o) => !o)} aria-haspopup="true" aria-expanded={open}>
        <span className="dot" /> <span className="wallet-addr">{shortAddr(addr)}</span>
        <span className="wallet-balance">
          <span className="muted">·</span>{" "}
          {balanceError ? <span>Balance unavailable</span> : balance === null ? <span className="spinner" /> : <span>{balance.toFixed(4)} SOL</span>}
        </span>
        <span className="badge badge-devnet">DEVNET</span>
      </button>
      {open && (
        <div className="dropdown-menu" role="menu">
          <div style={{ padding: "8px 12px" }}>
            <div className="tiny muted">SOLANA DEVNET</div>
            <div className="mono">{addr}</div>
            <div className="small" style={{ marginTop: 6 }}>
              {balanceError ? "Balance unavailable" : balance === null ? "Loading balance…" : `${balance.toFixed(4)} SOL (Devnet test SOL)`}
            </div>
          </div>
          <button
            onClick={() => {
              navigator.clipboard.writeText(addr).catch(() => undefined);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "✓ Address copied" : "Copy Address"}
          </button>
          <button onClick={() => window.open(explorerAddressUrl(addr), "_blank", "noopener")}>View on Explorer (Devnet)</button>
          <button onClick={refreshBalance}>Refresh balance</button>
          <button
            onClick={() => {
              setOpen(false);
              navigate({ page: "portfolio" });
            }}
          >
            Portfolio
          </button>
          <button
            className="danger"
            onClick={() => {
              setOpen(false);
              disconnect().catch(() => undefined);
            }}
          >
            Disconnect Wallet
          </button>
        </div>
      )}
    </div>
  );
}
