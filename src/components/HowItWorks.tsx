export function HowItWorks() {
  return (
    <div>
      <div className="hero">
        <h1>How CurveNest works</h1>
        <p>CurveNest is a learning launchpad on Solana Devnet. Everything here uses test SOL and test tokens — nothing has real value.</p>
      </div>
      <div className="how-grid">
        <div className="card">
          <div className="how-step-num">1</div>
          <h3>Create</h3>
          <p>Launch a token with a fixed supply of 1,000,000 tokens (6 decimals). The token lives on Solana Devnet and can never move to mainnet.</p>
        </div>
        <div className="card">
          <div className="how-step-num">2</div>
          <h3>Bonding curve</h3>
          <p>Price rises as supply is sold: p(s) = 1000 + 1·s lamports per token. A buy or sell pays exactly the area under the curve (the integral), not the spot price times the amount — so the same size trade costs more as supply grows.</p>
        </div>
        <div className="card">
          <div className="how-step-num">3</div>
          <h3>Graduation</h3>
          <p>When 800,000 tokens are sold (100% of the curve), the token is eligible for graduation. Anyone can call migrate: the vault SOL and the reserved 200,000 tokens seed a constant-product liquidity pool (x·y=k), the mint authority is revoked, and trading moves to pool swaps.</p>
        </div>
        <div className="card">
          <div className="how-step-num">4</div>
          <h3>Fees</h3>
          <p>Every buy, sell and swap pays a 1% protocol fee in SOL to the token creator (collectable with Collect Fees). All trades happen on Devnet with test SOL.</p>
        </div>
      </div>
      <div className="banner">
        <strong>Devnet only.</strong> Token Devnet — tidak memiliki nilai pasar nyata. Prices and market caps shown in CurveNest come from on-chain program state and are labelled On-chain; where no data exists (price history, holders) the app says so instead of inventing numbers.
      </div>
    </div>
  );
}
