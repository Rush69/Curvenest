import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { PublicKey } from "@solana/web3.js";
import { TradePanel } from "./TradePanel";
import { formatSol } from "../lib/curve";
import type { CurveStateData, PoolStateData } from "../lib/solana";

/**
 * Mobile trade entry (Today-reviewed pattern): a compact Buy button fixed
 * just above the bottom nav; tapping it opens a bottom sheet with the full
 * TradePanel (Buy/Sell tabs, complete form). Buy is the primary action —
 * most users arrive intending to buy; Sell is one tap away in the sheet.
 * Desktop keeps the side-column panel: this bar is display:none above 767px.
 * The sheet header keeps token name, current price and curve progress visible,
 * and shows a Connect Wallet button when disconnected (the panel alone would
 * only show a disabled Buy button). The sheet is 92dvh and scrolls, so it
 * resizes with the on-screen keyboard instead of hiding the estimate/confirm.
 */
export function MobileTradeBar({
  mint, curve, pool, tokenBalance, solBalanceLamports, onTraded, onPreview,
  name, symbol, spot, progress,
}: {
  mint: PublicKey;
  curve: CurveStateData;
  pool: PoolStateData | null;
  tokenBalance: bigint | null;
  solBalanceLamports: bigint | null;
  onTraded: () => void;
  onPreview: (p: { side: "buy" | "sell"; amountBase: bigint } | null) => void;
  name: string;
  symbol: string;
  spot: bigint;
  progress: number;
}) {
  const [open, setOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  const graduated = curve.graduated;

  // Extra bottom padding on the page while this bar exists (mobile only, via CSS).
  useEffect(() => {
    document.body.classList.add("has-trade-bar");
    return () => document.body.classList.remove("has-trade-bar");
  }, []);

  // Lock background scroll while the sheet is open; Escape closes it.
  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [open ]);

  // Keyboard-aware sheet: don't rely on dvh alone — Android Chrome's keyboard
  // may overlay the page instead of resizing it. Size/position the sheet from
  // the visual viewport so it sits above the keyboard, and scroll the focused
  // amount field into view when the keyboard opens.
  useEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const el = sheetRef.current;
      if (!el) return;
      const kbOffset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.maxHeight = `${Math.max(240, vv.height * 0.92)}px`;
      el.style.bottom = `${kbOffset}px`;
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [open ]);

  useEffect(() => {
    if (!open) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (sheet.contains(t)) {
        window.setTimeout(() => t.scrollIntoView({ block: "nearest", behavior: "smooth" }), 250);
      }
    };
    sheet.addEventListener("focusin", onFocusIn);
    return () => sheet.removeEventListener("focusin", onFocusIn);
  }, [open ]);

  return (
    <>
      <div className="mobile-trade-bar">
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
          {graduated ? `Swap ${symbol}` : `Buy ${symbol}`}
        </button>
      </div>
      {open && (
        <>
          <div className="sheet-overlay" onClick={() => setOpen(false)} />
          <div className="trade-sheet" ref={sheetRef} role="dialog" aria-label="Trade">
            <div className="trade-sheet-head">
              <div style={{ minWidth: 0 }}>
                <strong>{name} <span className="muted">${symbol}</span></strong>
                <div className="small muted">{formatSol(spot)} SOL / token · {progress.toFixed(1)}% bonded</div>
              </div>
              {!connected ? (
                <button className="btn btn-primary btn-sm" onClick={() => setVisible(true)}>Connect Wallet</button>
              ) : (
                <button className="copy-btn" onClick={() => setOpen(false)}>✕ Close</button>
              )}
            </div>
            <TradePanel
              mint={mint} curve={curve} pool={pool}
              tokenBalance={tokenBalance} solBalanceLamports={solBalanceLamports}
              onTraded={onTraded} onPreview={onPreview}
              stickyFooter
            />
          </div>
        </>
      )}
    </>
  );
}
