// Discovery unit tests — decode/validation must match the on-chain layout
// exactly (CurveState 183 bytes; see src/lib/discovery.ts). Run: npx vitest run
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  CURVE_ACCOUNT_SIZE, CURVE_DISCRIMINATOR, decodeCurveAccount, discoveryCacheKey,
  retryDelayMs,
} from "../src/lib/discovery";
import { pdas } from "../src/lib/solana";

const DISC = [...CURVE_DISCRIMINATOR];

function makeCurveBuffer(over: {
  mint?: PublicKey; vault?: PublicKey; basePrice?: bigint; slope?: bigint;
  supply?: bigint; maxSupply?: bigint; threshold?: bigint; graduated?: number;
  decimals?: number; creator?: PublicKey; feeVault?: PublicKey; feeBps?: number;
} = {}): { buf: Buffer; mint: PublicKey } {
  const mint = over.mint ?? Keypair.generate().publicKey;
  const derived = pdas(mint);
  const buf = Buffer.alloc(CURVE_ACCOUNT_SIZE);
  Buffer.from(DISC).copy(buf, 0);
  (over.mint ?? mint).toBuffer().copy(buf, 8);
  (over.vault ?? derived.vault).toBuffer().copy(buf, 40);
  buf.writeBigUInt64LE(over.basePrice ?? 1000n, 72);
  buf.writeBigUInt64LE(over.slope ?? 1n, 80);
  buf.writeBigUInt64LE(over.supply ?? 500_000_000_000n, 88);
  buf.writeBigUInt64LE(over.maxSupply ?? 1_000_000_000_000n, 96);
  buf.writeBigUInt64LE(over.threshold ?? 800_000_000_000n, 104);
  buf.writeUInt8(over.graduated ?? 0, 112);
  buf.writeUInt8(over.decimals ?? 6, 113);
  buf.writeUInt8(255, 114); // curve bump (not validated)
  buf.writeUInt8(254, 115); // vault bump (not validated)
  (over.creator ?? Keypair.generate().publicKey).toBuffer().copy(buf, 116);
  (over.feeVault ?? derived.feeVault).toBuffer().copy(buf, 148);
  buf.writeUInt16LE(over.feeBps ?? 100, 180);
  buf.writeUInt8(253, 182); // fee-vault bump (not validated)
  return { buf, mint };
}

describe("decodeCurveAccount", () => {
  it("decodes a genuine curve with exact field values", () => {
    const { buf, mint } = makeCurveBuffer();
    const { curve } = pdas(mint);
    const d = decodeCurveAccount(curve, buf);
    expect(d).not.toBeNull();
    expect(d!.mint).toBe(mint.toBase58());
    expect(d!.curveAddress).toBe(curve.toBase58());
    expect(d!.supply).toBe(500_000_000_000n);
    expect(d!.maxSupply).toBe(1_000_000_000_000n);
    expect(d!.graduationThreshold).toBe(800_000_000_000n);
    expect(d!.graduated).toBe(false);
    expect(d!.basePrice).toBe(1000n);
    expect(d!.slope).toBe(1n);
    expect(d!.decimals).toBe(6);
    expect(d!.feeBps).toBe(100);
  });

  it("accepts non-standard pricing (pre-audit-fix curves are genuine)", () => {
    const { buf, mint } = makeCurveBuffer({ basePrice: 500n, slope: 2n });
    expect(decodeCurveAccount(pdas(mint).curve, buf)).not.toBeNull();
  });

  it("accepts a graduated curve", () => {
    const { buf, mint } = makeCurveBuffer({ graduated: 1, supply: 800_000_000_000n });
    const d = decodeCurveAccount(pdas(mint).curve, buf);
    expect(d).not.toBeNull();
    expect(d!.graduated).toBe(true);
  });

  it("rejects a wrong discriminator", () => {
    const { buf, mint } = makeCurveBuffer();
    buf[0] = (buf[0] + 1) % 256;
    expect(decodeCurveAccount(pdas(mint).curve, buf)).toBeNull();
  });

  it("rejects the wrong size", () => {
    const { buf, mint } = makeCurveBuffer();
    expect(decodeCurveAccount(pdas(mint).curve, buf.subarray(0, 182))).toBeNull();
    expect(decodeCurveAccount(pdas(mint).curve, Buffer.concat([buf, Buffer.alloc(1)]))).toBeNull();
  });

  it("rejects an address that is not the curve PDA for the mint", () => {
    const { buf } = makeCurveBuffer();
    expect(decodeCurveAccount(Keypair.generate().publicKey, buf)).toBeNull();
  });

  it("rejects a vault field that is not the vault PDA", () => {
    const { buf, mint } = makeCurveBuffer({ vault: Keypair.generate().publicKey });
    expect(decodeCurveAccount(pdas(mint).curve, buf)).toBeNull();
  });

  it("rejects supply past the threshold", () => {
    const { buf, mint } = makeCurveBuffer({ supply: 800_000_000_001n });
    expect(decodeCurveAccount(pdas(mint).curve, buf)).toBeNull();
  });

  it("rejects threshold at or above max supply", () => {
    const { buf, mint } = makeCurveBuffer({ threshold: 1_000_000_000_000n });
    expect(decodeCurveAccount(pdas(mint).curve, buf)).toBeNull();
  });

  it("rejects wrong decimals or fee", () => {
    const a = makeCurveBuffer({ decimals: 5 });
    expect(decodeCurveAccount(pdas(a.mint).curve, a.buf)).toBeNull();
    const b = makeCurveBuffer({ feeBps: 200 });
    expect(decodeCurveAccount(pdas(b.mint).curve, b.buf)).toBeNull();
  });
});

describe("retryDelayMs", () => {
  it("backs off 1s / 2s / 4s with jitter, then stops", () => {
    const d0 = retryDelayMs(0)!;
    const d1 = retryDelayMs(1)!;
    const d2 = retryDelayMs(2)!;
    expect(d0).toBeGreaterThanOrEqual(1000);
    expect(d0).toBeLessThan(1500);
    expect(d1).toBeGreaterThanOrEqual(2000);
    expect(d1).toBeLessThan(2500);
    expect(d2).toBeGreaterThanOrEqual(4000);
    expect(d2).toBeLessThan(4500);
    expect(retryDelayMs(3)).toBeNull();
  });
});

describe("discoveryCacheKey", () => {
  it("is keyed by program id and decoder version", () => {
    const key = discoveryCacheKey();
    expect(key).toContain("DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL");
    expect(key).toContain("decoder-v1");
    expect(key).toContain("devnet");
  });
});
