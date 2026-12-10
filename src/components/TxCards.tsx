import { explorerTxUrl } from "../lib/solana";
import type { LocalTx } from "../lib/store";

/** Short, familiar date form for mobile cards, e.g. "Dec 10, 5:14 PM". */
export function formatShortTime(timestampMs: number): string {
  return new Date(timestampMs).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Short date on screen; the full timestamp stays available via title / long-press and assistive text. */
function ShortTime({ ms }: { ms: number }) {
  const full = new Date(ms).toLocaleString();
  return (
    <time dateTime={new Date(ms).toISOString()} title={full} aria-label={full}>
      {formatShortTime(ms)}
    </time>
  );
}

const SIDE_BADGE: Record<LocalTx["side"], string> = {
  buy: "badge-side-buy",
  sell: "badge-side-sell",
  "swap-buy": "badge-side-swap",
  "swap-sell": "badge-side-swap",
  create: "badge-side-create",
  migrate: "badge-side-migrate",
  "collect-fees": "badge-side-fees",
};

const STATUS_BADGE: Record<LocalTx["status"], string> = {
  success: "badge-status-success",
  failed: "badge-status-failed",
  pending: "badge-status-pending",
  unknown: "badge-status-unknown",
};

/**
 * Stacked card for one trade-history row (mobile only; desktop keeps the table).
 * showToken = My Transactions (7 columns, token first); false = token detail (6 columns).
 * Every column value is shown — nothing is hidden behind an expand action.
 */
export function TxHistoryCard({
  tx,
  showToken,
  onOpenToken,
}: {
  tx: LocalTx;
  showToken: boolean;
  onOpenToken?: () => void;
}) {
  return (
    <article className="tx-card">
      <div className="tx-card-top">
        {showToken && (
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              onOpenToken?.();
            }}
            className="mono"
          >
            {tx.mint.slice(0, 8)}…
          </a>
        )}
        <span className={`badge ${SIDE_BADGE[tx.side]}`}>{tx.side}</span>
        <span className={`badge ${STATUS_BADGE[tx.status]}`}>{tx.status}</span>
      </div>
      <div className="tx-time">
        <ShortTime ms={tx.timestamp} />
      </div>
      <div className="tx-io">
        {tx.input} → {tx.output}
      </div>
      <a href={explorerTxUrl(tx.signature)} target="_blank" rel="noopener noreferrer">
        View transaction <span className="mono">{tx.signature.slice(0, 8)}…</span>
      </a>
    </article>
  );
}

/** Compact two-line row for one on-chain signature (mobile only; desktop keeps the table). */
export function OnChainSigRow({
  blockTime,
  signature,
  failed,
}: {
  blockTime: number | null;
  signature: string;
  failed: boolean;
}) {
  const ms = blockTime ? blockTime * 1000 : null;
  return (
    <div className="tx-row">
      <div className="tx-row-top">
        {ms ? <ShortTime ms={ms} /> : <span>—</span>}
        <span className={`badge ${failed ? "badge-status-failed" : "badge-status-success"}`}>
          {failed ? "failed" : "success"}
        </span>
      </div>
      <a href={explorerTxUrl(signature)} target="_blank" rel="noopener noreferrer" className="mono">
        {signature.slice(0, 12)}…
      </a>
    </div>
  );
}
