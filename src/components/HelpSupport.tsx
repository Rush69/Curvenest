export function HelpSupport() {
  return (
    <div>
      <div className="hero">
        <h1>Help &amp; Support</h1>
        <p>CurveNest is a learning project on Solana Devnet, run by one person — there is no live support team. Most problems people hit are below, with the fix next to them.</p>
      </div>
      <div className="how-grid">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>How do I get test SOL?</h3>
          <p>Open <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">faucet.solana.com</a>, make sure your wallet is on Devnet, and request an airdrop. The faucet is rate-limited — if it tells you to try later, wait a bit and try again. Test SOL has no real value.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>My wallet opened but no approval screen appeared</h3>
          <p>The wallet deep link sometimes fails to show the approval prompt on the first try. Nothing was sent — a transaction only moves when you approve it. Go back to CurveNest and try again; the prompt usually appears on the retry.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>“Blockhash not found”</h3>
          <p>The transaction expired while it waited for approval (a blockhash lasts about a minute). This often happens after spending a long time on a wallet warning screen. Try again and approve promptly.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Phantom says this is a malicious dApp</h3>
          <p>CurveNest is new and unknown, and Phantom flags unknown dApps — especially on github.io. The program and the app source are public so anyone can check them (links below). A review request can be sent to review@phantom.com.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>I got fewer tokens than the spot price suggested</h3>
          <p>That is normal. A buy pays the area under the curve, not the spot price times the amount, so the price rises while your own buy executes — the exact amount you receive is shown before you confirm. Selling everything walks the price back down the same way, so the payout is below the spot price times your balance.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>I can’t find my token on Explore</h3>
          <p>Tokens you created are remembered in this browser only. Another browser or device won’t list them — open the token from Activity, or paste its mint address. The token itself still exists on Devnet.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>A buy or sell failed — did I lose anything?</h3>
          <p>A failed transaction sends nothing: no SOL leaves your wallet and no tokens move. Check the error box on the trade panel — it now scrolls into view — and try again. If the wallet never showed an approval screen, see the second item above.</p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Is any of this real money?</h3>
          <p>No. Everything here runs on Solana Devnet with test SOL and test tokens. Nothing has real value and nothing can move to mainnet.</p>
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>Still stuck?</h3>
        <p>Report it on GitHub — include what you tapped, the exact error message, a screenshot, and which wallet you used: <a href="https://github.com/Rush69/Curvenest/issues" target="_blank" rel="noreferrer">github.com/Rush69/Curvenest/issues</a></p>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Program (Devnet): <a href="https://explorer.solana.com/address/DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL?cluster=devnet" target="_blank" rel="noreferrer">DFWC…ye2FqL on Explorer</a>
          {" · "}App source: <a href="https://github.com/Rush69/Curvenest" target="_blank" rel="noreferrer">github.com/Rush69/Curvenest</a>
        </p>
      </div>
      <div className="banner">
        <strong>Devnet only.</strong> CurveNest is a learning project. Prices and market caps come from on-chain program state; where no data exists the app says so instead of inventing numbers.
      </div>
    </div>
  );
}
