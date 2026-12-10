import type { LocalToken } from "../lib/store";
import { TokenAvatar } from "./Logo";
import { formatTokens } from "../lib/curve";

export function TokenCard({
  token, supply, onOpen,
}: {
  token: LocalToken;
  supply: bigint | null;
  onOpen: () => void;
}) {
  const progress = supply === null ? null : Number((supply * 10000n) / 800_000_000_000n) / 100;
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
      <div className="kv"><span className="k">Sold on curve</span><span className="v">{supply === null ? "Loading…" : `${formatTokens(supply)} / 800,000`}</span></div>
      <div className="progress-wrap">
        <div className="progress-bar"><div className="progress-fill" style={{ width: `${progress === null ? 0 : Math.min(100, progress)}%` }} /></div>
      </div>
      <div className="small muted">{progress === null ? "Curve progress loading…" : `${progress.toFixed(1)}% bonded · On-chain`}</div>
      <div className="tiny muted" style={{ marginTop: 8 }}>Token Devnet — tidak memiliki nilai pasar nyata</div>
      <div className="tiny muted">Created {new Date(token.createdAt).toLocaleDateString()}</div>
    </article>
  );
}
