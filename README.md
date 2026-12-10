# CurveNest — Frontend (Solana Devnet)

Learning launchpad: create an SPL token on a linear bonding curve, buy/sell
against the curve, graduate at 800,000 tokens sold into a constant-product
liquidity pool, then swap against the pool. **Devnet only, test SOL, $0 —
never mainnet, never a real wallet, never real funds.**

- Program ID (devnet): `DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL`
  (changed 10 Dec 2026 — the original program keypair was lost during a
  clean rebuild; see the project README. The IDL in `src/idl/` matches this ID.)
- RPC: `https://api.devnet.solana.com`
- UI spec: `../docs/ui-design-today-verified.md` (source of truth for visuals)
- Program: `../programs/pump-learn/src/lib.rs`

## Run

```bash
npm install
npm run dev      # Vite dev server
npm run build    # tsc + vite build (must be green)
npm run preview  # serve the production build locally
npm test         # vitest — curve quote unit tests
```

If npm hits TLS errors through the egress proxy:

```bash
export SSL_CERT_FILE=/run/hatch/egress-tls/ca-bundle.pem
```

## Stack

Vite 5 + React 19 + TypeScript, plain CSS (no Tailwind), `@solana/web3.js`,
`@solana/wallet-adapter-react` + `-react-ui` + `-wallets` (Phantom, Solflare),
`@coral-xyz/anchor` 0.31.0. State-based routing (no router library).

## Architecture

```
src/
  main.tsx            Wallet providers (Connection/Wallet/Modal) + Buffer polyfill
  App.tsx             App shell + state-based routes (explore / token / create / how / watchlist / activity)
  index.css           Design tokens: Midnight Navy #101827, Slate Navy #182438,
                      Nest Lime #A3E635, Cloud White #F1F5F9 (Inter, Google Fonts)
  idl/pump_learn.json Program IDL (copied from ../target/idl/ — must match the deployed program ID)
  lib/
    curve.ts          Quote math — bigint mirror of the on-chain integral:
                      cost = (base*amount*SCALE + slope*(supply*amount + amount²/2)) / SCALE²,
                      1% fee floored, buy inversion from a SOL budget (validated by
                      recomputing the integral), constant-product pool quotes.
                      NEVER spot-price division.
    solana.ts         Connection, PDAs (curve/vault/fee_vault/pool), Anchor client
                      (initialize_curve / buy / sell / migrate / swap / collect_fees),
                      balance + signature-status helpers, on-chain history via
                      getSignaturesForAddress.
    store.ts          localStorage: tokens created via this app, local tx history,
                      watchlist, create draft, auto-avatar palette.
  components/
    Chrome.tsx        TopNav (72px desktop / 64px mobile), contextual Sidebar (240px),
                      BottomNav (mobile, Create prominent), hamburger drawer.
    WalletButton.tsx  3 wallet states (Disconnected / Connecting / Connected chip with
                      truncated address + SOL balance + DEVNET badge + dropdown:
                      Copy Address / View on Explorer / Refresh / Disconnect).
                      RPC failure shows "Balance unavailable", never 0.
    Logo.tsx          "The Curved Nest" mark + auto TokenAvatar (initials, Violet/Aqua/Lime).
    CurveChart.tsx    SVG bonding-curve chart: P(S)=a+bS, current marker, graduation
                      line at 800,000, translucent Buy (lime) / Sell (slate) preview.
    TradePanel.tsx    Curve Buy/Sell panel (SOL/token input, 0.1/0.5/1 SOL presets,
                      MAX, integral quote, avg price, price impact, 1% protocol fee,
                      network-fee estimate, slippage 0.5/1/2/Custom default 1%,
                      confirmation preview, tx states awaiting → submitted →
                      confirming → success (finalized only) / failed / unknown with
                      "Periksa status") + post-graduation pool Swap panel (x·y=k)
                      + Migrate button when eligible + Collect Fees (creator only).
    HowItWorks.tsx    Short bonding-curve explainer (create → curve → graduation → fees).
    TokenCard.tsx     Explore card: avatar, name/symbol, DEVNET badge, on-chain progress.
  pages/
    Explore.tsx       Hero + Devnet banner, search, filters (Baru/Aktif/Lulus kurva),
                      sort (Terbaru/Aktivitas), token grid from localStorage.
    TokenDetail.tsx   Header + price/market-cap (On-chain) + tabs (Overview / Bonding
                      Curve / Transactions / Holders) + Trade/Swap panel.
    Create.tsx        3 steps (Details → Image → Review & Create), inline validation,
                      auto-avatar (no upload in v1), draft autosave, tx states with
                      signature recovery ("Periksa status", never auto-resend).
    Activity.tsx      My Transactions + Watchlist (local data only, "Coming soon" when empty).
tests/quote.test.ts   Vitest: quotes must match the README worked examples exactly.
```

## Curve parameters (fixed — do not change in the UI)

| Parameter | Value |
|---|---|
| base_price / slope | 1,000 lamports / 1 lamport per token² |
| decimals | 6 |
| max supply | 1,000,000 tokens |
| graduation threshold | 800,000 tokens (80%) |
| pool reserve | 200,000 tokens (20%) |
| fee | 1% (fee_bps 100) on buy / sell / swap |

## Limitations (v1, by design)

- **No indexer.** Tokens are listed from this browser's localStorage (tokens
  created through this app). Opening a token without local metadata shows
  "Unknown Token" + a mint-address-derived symbol — never an invented name.
- **No price-history chart.** The detail page says "Tidak ada data grafik"
  and shows the bonding-curve function instead; never a fake chart.
- **No holder data.** Holders tab says "Data holder belum tersedia".
- **Auto-avatar only.** No image upload in v1; the upload field is disabled
  with "Upload gambar (segera hadir)".
- **Metadata in localStorage.** The program stores no name/symbol/description
  on-chain; metadata lives in this browser only.
- **Live:** https://rush69.github.io/Curvenest/ (GitHub Pages, repo
  `Rush69/Curvenest`, published 10 Dec 2026). Source on `main`, built site
  on `gh-pages`. The site starts empty — token list comes from this
  browser's localStorage, so the two smoke-test tokens do not appear until
  a token is created through the app (v1 behaviour, not a bug).
- **Republish:** set Vite `base` to `/Curvenest/` in `vite.config.ts`,
  `npm run build`, push `app/` source (no `node_modules`, no `dist`) to
  `main`, push `app/dist/` contents to `gh-pages`. GitHub Pages must be
  enabled once in repo Settings → Pages → Source "Deploy from a branch" →
  branch `gh-pages` → Save (no API tool can do this step).
- **Devnet only.** The app hardcodes the devnet RPC and the devnet program
  ID; mainnet is never referenced as a target.

## Notes

- All SOL/token figures shown come from confirmed on-chain state (curve/pool
  accounts, `getBalance`, `getTokenAccountBalance`); balances/supply are never
  updated from frontend estimates.
- Buy/sell quotes use the curve integral with bigint; the buy inversion from a
  SOL budget is validated by recomputing `cost(q)` and adjusting until the
  largest fitting amount is found.
- Success is only shown after `finalized` confirmation. An RPC timeout leaves
  the transaction in "unknown" with the saved signature and a "Periksa status"
  button — the app never resends automatically.
- Every price/market-cap is labelled with its source (On-chain vs local), and
  cards/detail/confirmations carry "Token Devnet — tidak memiliki nilai pasar
  nyata".
