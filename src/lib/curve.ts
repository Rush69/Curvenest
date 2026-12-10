// CurveNest — bonding-curve quote math (bigint mirror of programs/pump-learn/src/lib.rs).
// NEVER use spot-price division for quotes: every buy/sell quote is the integral
//   cost = (base*amount*SCALE + slope*(supply*amount + amount^2/2)) / SCALE^2
// with SCALE = 1_000_000 (6 decimals), SCALE^2 = 1_000_000_000_000.
// Fee = floor(amount * 100 / 10_000) (1%, fee_bps = 100).

export const BASE_PRICE = 1000n; // lamports per whole token at supply 0
export const SLOPE = 1n; // lamports per token^2
export const DECIMALS = 6;
export const SCALE = 1_000_000n; // base units per whole token
export const SCALE_SQ = 1_000_000_000_000n;
export const FEE_BPS = 100n;
export const BPS_DENOMINATOR = 10_000n;
export const MAX_SUPPLY_BASE = 1_000_000_000_000n; // 1,000,000 tokens
export const GRADUATION_THRESHOLD_BASE = 800_000_000_000n; // 800,000 tokens (80%)
export const RESERVE_BASE = 200_000_000_000n; // 200,000 tokens (20%)
export const LAMPORTS_PER_SOL = 1_000_000_000n;

/** Integral cost (lamports) of buying `amount` base units at `supply` base units. */
export function buyCost(supply: bigint, amount: bigint, basePrice = BASE_PRICE, slope = SLOPE): bigint {
  if (amount === 0n) return 0n;
  const termBase = basePrice * amount * SCALE;
  const termSlope = slope * (supply * amount + (amount * amount) / 2n);
  return (termBase + termSlope) / SCALE_SQ;
}

/** 1% fee on a lamport amount, floored (at most 1 lamport in the trader's favour). */
export function feeOf(amount: bigint, feeBps = FEE_BPS): bigint {
  return (amount * feeBps) / BPS_DENOMINATOR;
}

/** Total a buyer pays for `amount` at `supply`: cost + fee.
 *  `basePrice`/`slope` default to the standard curve; pass the on-chain values
 *  for tokens created with non-standard parameters. */
export function buyTotal(supply: bigint, amount: bigint, basePrice = BASE_PRICE, slope = SLOPE): { cost: bigint; fee: bigint; total: bigint } {
  const cost = buyCost(supply, amount, basePrice, slope);
  const fee = feeOf(cost);
  return { cost, fee, total: cost + fee };
}

/** Refund (lamports, before fee) for selling `amount` at `supply` = integral over [supply-amount, supply]. */
export function sellRefund(supply: bigint, amount: bigint, basePrice = BASE_PRICE, slope = SLOPE): bigint {
  return buyCost(supply - amount, amount, basePrice, slope);
}

/** What a seller receives for `amount` at `supply`: refund - fee. */
export function sellPayout(supply: bigint, amount: bigint, basePrice = BASE_PRICE, slope = SLOPE): { refund: bigint; fee: bigint; payout: bigint } {
  const refund = sellRefund(supply, amount, basePrice, slope);
  const fee = feeOf(refund);
  return { refund, fee, payout: refund - fee };
}

/** Spot (marginal) price per whole token at `supply`, in lamports. */
export function spotPriceLamports(supply: bigint, basePrice = BASE_PRICE, slope = SLOPE): bigint {
  return basePrice + slope * (supply / SCALE);
}

/**
 * Invert a buy: how many base units of token can `budgetLamports` (total the user
 * pays, cost + fee) buy at `supply`? Uses the quadratic inversion with number
 * math for the square root, then floors to base units and VALIDATES by recomputing
 * cost(q) via the bigint integral — decrementing (and, if room, incrementing)
 * until cost(q) + fee is the largest amount that fits the budget.
 */
export function buyAmountFromBudget(supply: bigint, budgetLamports: bigint, basePrice = BASE_PRICE, slope = SLOPE): bigint {
  if (budgetLamports <= 0n) return 0n;
  // A budget too large to represent as a float (e.g. a pasted 300-digit number)
  // cannot be inverted — return 0 instead of throwing inside a render.
  if (!Number.isFinite(Number(budgetLamports))) return 0n;
  // Cost cap: cost + floor(cost/100) <= budget  =>  cost <= budget * 100 / 101 (approx, floor-safe).
  const costCap = (budgetLamports * 100n) / 101n;
  let q: bigint;
  if (slope === 0n) {
    // Flat price: cost = basePrice * q / SCALE — invert exactly in bigint
    // (the float path below would divide by zero).
    q = basePrice === 0n ? 0n : (costCap * SCALE) / basePrice;
  } else {
    const a = Number(basePrice);
    const b = Number(slope);
    const s = Number(supply) / 1_000_000;
    const c = Number(costCap);
    const disc = (a + b * s) * (a + b * s) + 2 * b * c;
    const qWhole = (-(a + b * s) + Math.sqrt(disc)) / b;
    q = BigInt(Math.max(0, Math.floor(qWhole * 1_000_000)));
  }
  // Validate + adjust against the exact bigint integral.
  let downGuard = 0;
  while (q > 0n && buyTotal(supply, q, basePrice, slope).total > budgetLamports && downGuard < 1_000_000) {
    q -= 1n;
    downGuard += 1;
  }
  // q can only be a few base units short of the true max (fee floor <= 1 lamport
  // of slack); step up while the next base unit still fits. Bounded loop guard.
  let guard = 0;
  while (guard < 10_000 && buyTotal(supply, q + 1n, basePrice, slope).total <= budgetLamports) {
    q += 1n;
    guard += 1;
  }
  return q;
}

/** Price impact % = (avgPrice - spotPrice) / spotPrice * 100, as a number. */
export function priceImpactPct(spotLamports: bigint, avgLamportsPerToken: number): number {
  const spot = Number(spotLamports);
  if (spot <= 0) return 0;
  return ((avgLamportsPerToken - spot) / spot) * 100;
}

/** Average price (lamports per whole token) for a trade of `amount` base units costing `lamports`. */
export function avgPriceLamports(lamports: bigint, amount: bigint): number {
  if (amount === 0n) return 0;
  return (Number(lamports) / Number(amount)) * 1_000_000;
}

// ---- Constant-product pool (post-graduation swap, x*y=k, floored) ----

/** Tokens out (base units) for paying `dxSol` lamports (after fee) into the pool. */
export function cpBuyOut(reserveSol: bigint, reserveToken: bigint, dxSol: bigint): bigint {
  if (dxSol <= 0n) return 0n;
  return (reserveToken * dxSol) / (reserveSol + dxSol);
}

/** Gross SOL out (lamports, before fee) for selling `dxToken` base units into the pool. */
export function cpSellGross(reserveSol: bigint, reserveToken: bigint, dxToken: bigint): bigint {
  if (dxToken <= 0n) return 0n;
  return (reserveSol * dxToken) / (reserveToken + dxToken);
}

/** Swap buy quote: SOL in -> tokens out (fee 1% taken from SOL input). */
export function swapBuyQuote(reserveSol: bigint, reserveToken: bigint, solIn: bigint) {
  const fee = feeOf(solIn);
  const dx = solIn - fee;
  const out = cpBuyOut(reserveSol, reserveToken, dx);
  return { fee, dx, out };
}

/** Swap sell quote: tokens in -> SOL out (fee 1% taken from SOL output). */
export function swapSellQuote(reserveSol: bigint, reserveToken: bigint, tokenIn: bigint) {
  const gross = cpSellGross(reserveSol, reserveToken, tokenIn);
  const fee = feeOf(gross);
  return { gross, fee, payout: gross - fee };
}

// ---- Parsing / formatting (display layer only; math above stays bigint) ----

/** Parse a decimal SOL string ("0.5", "1.25") to lamports bigint. Returns null on bad input.
 *  Grouping characters (commas, underscores, spaces — e.g. a balance copied from
 *  the Portfolio page, "16,925.852754") are stripped first, so a paste still quotes. */
export function parseSolToLamports(input: string): bigint | null {
  const s = input.trim().replace(/[,_\s]/g, "");
  if (!/^\d+(\.\d{1,9})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * LAMPORTS_PER_SOL + BigInt(frac.padEnd(9, "0") || "0");
}

/** Parse a decimal token string (max 6 decimals) to base units bigint. Returns null on bad input.
 *  Grouping characters are stripped first (see parseSolToLamports). */
export function parseTokensToBase(input: string): bigint | null {
  const s = input.trim().replace(/[,_\s]/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * SCALE + BigInt(frac.padEnd(6, "0") || "0");
}

/** Format lamports as SOL with up to 9 decimals, trimming trailing zeros. */
export function formatSol(lamports: bigint | number): string {
  const v = typeof lamports === "bigint" ? lamports : BigInt(Math.round(lamports));
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / LAMPORTS_PER_SOL;
  const frac = (abs % LAMPORTS_PER_SOL).toString().padStart(9, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? "." + frac : ""}`;
}

/** Format token base units like formatTokens, but with thousands separators
 *  on the whole part ("16,925.852754") for scanning. Display-only — do not
 *  feed back into amount inputs (the parser does not accept commas). */
export function formatTokensGrouped(base: bigint | number): string {
  const s = formatTokens(base);
  const dot = s.indexOf(".");
  const whole = dot === -1 ? s : s.slice(0, dot);
  const frac = dot === -1 ? "" : s.slice(dot);
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = sign ? whole.slice(1) : whole;
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + frac;
}

/** Format lamports as SOL rounded to 4 decimals (e.g. "2.9797"), for quick scanning.
 *  Trailing zeros are trimmed ("2.5", not "2.5000"). Use formatSol for the exact value. */
export function formatSolShort(lamports: bigint | number): string {
  const v = typeof lamports === "bigint" ? lamports : BigInt(Math.round(lamports));
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const rounded = (abs + 50_000n) / 100_000n; // nearest 0.0001 SOL, half up
  const whole = rounded / 10_000n;
  const frac = (rounded % 10_000n).toString().padStart(4, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? "." + frac : ""}`;
}

/** Format token base units as whole tokens with up to 6 decimals. */
export function formatTokens(base: bigint | number): string {
  const v = typeof base === "bigint" ? base : BigInt(Math.round(base));
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? "." + frac : ""}`;
}

/** Compact number for market cap / supply display, e.g. 1,234,567 -> "1.23M". */
export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toFixed(2);
}
