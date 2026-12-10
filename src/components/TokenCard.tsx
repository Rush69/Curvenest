import type { LocalToken } from "../lib/store";
import { TokenAvatar } from "./Logo";
import { formatTokens } from "../lib/curve";

export function TokenCard({
  token, supply, threshold, onOpen,
}: {
  token: LocalToken;
  supply: bigint | null;
  /** On-chain graduation threshold for this token (null while loading). */
  threshold: bigint | null;
  onOpen: () => void;
}) {
  const progress = supply === null || threshold === null || threshold === 0n ? null : Number((supply * 10000n) / threshold) / 100;
  return (
    <article className="card token-card" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>
      <div className="card-head">
        <TokenAvatar name={token.name} symbol={token.symbol} />
        <div style={{ minWidth: 0 }}>
          <h3>{token.name}</h3>
          <div className="sym">${token.symbol} · <span className="badge badge-devnet">DEVNET</span></div>
        </div>
      </div>
      {token.description && <p className="small muted">{token.description}</p>}
      <div className="kv"><span className="k">Sold on curve</span><span className="v">{supply === null || threshold === null ? "Loading…" : `${formatTokens(supply)} / ${formatTokens(threshold)}`}</span></div>
      <div className="progress-wrap">
        <div className="progress-bar"><div className="progress-fill" style={{ width: `${progress === null ? 0 : Math.min(100, progress)}%` }} /></div>
      </div>
      <div className="small muted">{progress === null ? "Curve progress loading…" : `${progress.toFixed(1)}% bonded · On-chain`}</div>
      <div className="tiny muted" style={{ marginTop: 8 }}>Devnet token — has no real market value</div>
      <div className="tiny muted">Created {new Date(token.createdAt).toLocaleDateString()}</div>
    </article>
  );
}
