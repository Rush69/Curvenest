// Quote unit tests — must match the README worked examples exactly.
// Run: npx vitest run
import { describe, expect, it } from "vitest";
import {
  buyAmountFromBudget, buyCost, buyTotal, cpBuyOut, cpSellGross, feeOf,
  sellPayout, swapBuyQuote, swapSellQuote,
} from "../src/lib/curve";

const TOK = 1_000_000n; // base units per whole token

describe("curve integral quotes (README worked examples)", () => {
  it("buy 1,000 first tokens = cost 1,500,000 + fee 15,000 = total 1,515,000", () => {
    const { cost, fee, total } = buyTotal(0n, 1_000n * TOK);
    expect(cost).toBe(1_500_000n);
    expect(fee).toBe(15_000n);
    expect(total).toBe(1_515_000n);
  });

  it("buy 1,000 second tokens = cost 2,500,000 + fee 25,000 = total 2,525,000", () => {
    const { cost, fee, total } = buyTotal(1_000n * TOK, 1_000n * TOK);
    expect(cost).toBe(2_500_000n);
    expect(fee).toBe(25_000n);
    expect(total).toBe(2_525_000n);
  });

  it("sell 500 from supply 2,000 = refund 1,375,000 - fee 13,750 = payout 1,361,250", () => {
    const { refund, fee, payout } = sellPayout(2_000n * TOK, 500n * TOK);
    expect(refund).toBe(1_375_000n);
    expect(fee).toBe(13_750n);
    expect(payout).toBe(1_361_250n);
  });

  it("fee is floored at 1% (999 -> 9)", () => {
    expect(feeOf(999n)).toBe(9n);
    expect(feeOf(0n)).toBe(0n);
  });

  it("zero amount costs zero", () => {
    expect(buyCost(5_000n * TOK, 0n)).toBe(0n);
  });

  it("buy inversion: budget 1,515,000 at supply 0 buys 1,000 tokens (floor slack < 1 token)", () => {
    const q = buyAmountFromBudget(0n, 1_515_000n);
    // On-chain cost is floored, so a few hundred extra base units cost the same
    // 1,500,000 lamports; q is therefore >= 1,000 tokens but < 1,001.
    expect(q).toBeGreaterThanOrEqual(1_000n * TOK);
    expect(q).toBeLessThan(1_001n * TOK);
    expect(buyTotal(0n, q).total).toBeLessThanOrEqual(1_515_000n);
    expect(buyTotal(0n, q + 1n).total).toBeGreaterThan(1_515_000n);
  });

  it("buy inversion: budget 2,525,000 at supply 1,000 buys 1,000 more tokens (floor slack < 1 token)", () => {
    const q = buyAmountFromBudget(1_000n * TOK, 2_525_000n);
    expect(q).toBeGreaterThanOrEqual(1_000n * TOK);
    expect(q).toBeLessThan(1_001n * TOK);
    expect(buyTotal(1_000n * TOK, q).total).toBeLessThanOrEqual(2_525_000n);
  });

  it("buy inversion never exceeds the budget (random-ish spot checks)", () => {
    for (const [supply, budget] of [
      [0n, 100_000n], [13_000n * TOK, 100_000_000n], [400_000n * TOK, 500_000_000n],
    ] as const) {
      const q = buyAmountFromBudget(supply, budget);
      expect(buyTotal(supply, q).total).toBeLessThanOrEqual(budget);
      if (q > 0n) expect(buyTotal(supply, q + 1n).total).toBeGreaterThan(budget);
    }
  });
});

describe("constant-product pool quotes (README small-curve example)", () => {
  it("swap buy 100,000 in -> fee 1,000, dy = 6,850,452", () => {
    // Pool after migrate on the small test curve: x = 2,791,320, y = 200,000,000.
    const q = swapBuyQuote(2_791_320n, 200_000_000n, 100_000n);
    expect(q.fee).toBe(1_000n);
    expect(q.dx).toBe(99_000n);
    expect(q.out).toBe(6_850_452n);
  });

  it("swap sell 100 tokens after that buy -> gross 985,954, fee 9,859, payout 976,095", () => {
    // Reserves after the buy above: x = 2,791,320 + 99,000 = 2,890,320; y = 200,000,000 - 6,850,452.
    const q = swapSellQuote(2_890_320n, 193_149_548n, 100n * TOK);
    expect(q.gross).toBe(985_954n);
    expect(q.fee).toBe(9_859n);
    expect(q.payout).toBe(976_095n);
  });

  it("cp math is floored and matches the Rust unit tests", () => {
    expect(cpBuyOut(1_000_000n, 200_000_000_000n, 99_000n)).toBe(18_016_378_525n);
    expect(cpSellGross(1_000_000n, 200_000_000_000n, 1_000_000_000n)).toBe(4_975n);
  });
});
