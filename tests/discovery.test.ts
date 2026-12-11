// Discovery unit tests — decode/validation must match the on-chain layout
// exactly (CurveState 183 bytes; see src/lib/discovery.ts). Run: npx vitest run
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  CURVE_ACCOUNT_SIZE, CURVE_DISCRIMINATOR, decodeCurveAccount, decodeMetadata, discoveryCacheKey,
  fallbackMetadataForMint, fetchMetadataForMints, fetchTokenMetadata,
  invalidateDiscoveryCache, retryDelayMs, takeDiscoveryCacheInvalidated,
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
    expect(key).toContain("decoder-v3");
    expect(key).toContain("devnet");
  });
});

describe("decodeMetadata", () => {
  // Build a Metadata account the way the on-chain program stores it: key 4,
  // update_authority, mint, then name/symbol/uri as Borsh strings padded to
  // their max lengths (32/10/200) with zero bytes (verified vs USDC mainnet).
  function makeMetadataBuffer(over: { name?: string; symbol?: string; uri?: string } = {}): Buffer {
    const put = (s: string, max: number): Buffer => {
      const content = Buffer.from(s, "utf8");
      const padded = Buffer.alloc(max);
      content.copy(padded);
      const out = Buffer.alloc(4 + max);
      out.writeUInt32LE(max, 0);
      padded.copy(out, 4);
      return out;
    };
    return Buffer.concat([
      Buffer.from([4]),
      Keypair.generate().publicKey.toBuffer(),
      Keypair.generate().publicKey.toBuffer(),
      put(over.name ?? "Curah", 32),
      put(over.symbol ?? "CRH", 10),
      put(over.uri ?? "", 200),
    ]);
  }

  it("decodes name/symbol/uri, stripping the zero-byte padding", () => {
    const m = decodeMetadata(makeMetadataBuffer());
    expect(m).not.toBeNull();
    expect(m!.name).toBe("Curah");
    expect(m!.symbol).toBe("CRH");
    expect(m!.uri).toBe("");
  });

  it("decodes a non-empty uri", () => {
    const m = decodeMetadata(makeMetadataBuffer({ uri: "https://example.com/m.json" }));
    expect(m!.uri).toBe("https://example.com/m.json");
  });

  it("rejects a wrong key byte", () => {
    const buf = makeMetadataBuffer();
    buf[0] = 3;
    expect(decodeMetadata(buf)).toBeNull();
  });

  it("rejects a truncated account", () => {
    expect(decodeMetadata(makeMetadataBuffer().subarray(0, 40))).toBeNull();
    expect(decodeMetadata(new Uint8Array(0))).toBeNull();
  });
});

describe("fallbackMetadataForMint", () => {
  // The two devnet test curves whose mint authority was revoked (verified
  // 11 Dec 2026): no on-chain Metadata account can ever exist for them.
  const REVOKED_A = "8CDudNtfeXqUqX9a3P92DFGHVyutN6bYvP4CuTFWULKQ";
  const REVOKED_B = "HuMY7bkPR8QjPwrP5oKwcAcsMuQUx9tjL1uY8RxrW1tj";

  it("returns Test Curve/TEST for both revoked-authority mints", () => {
    for (const mint of [REVOKED_A, REVOKED_B]) {
      const m = fallbackMetadataForMint(mint);
      expect(m).not.toBeNull();
      expect(m!.name).toBe("Test Curve");
      expect(m!.symbol).toBe("TEST");
    }
  });

  it("returns null for any other mint", () => {
    expect(fallbackMetadataForMint(Keypair.generate().publicKey.toBase58())).toBeNull();
  });

  it("fetchTokenMetadata falls back when the Metadata account is absent", async () => {
    const conn = { getAccountInfo: async () => null } as unknown as Parameters<
      typeof fetchTokenMetadata
    >[0];
    const m = await fetchTokenMetadata(conn, new PublicKey(REVOKED_A));
    expect(m).not.toBeNull();
    expect(m!.name).toBe("Test Curve");
    expect(m!.symbol).toBe("TEST");
    const other = await fetchTokenMetadata(conn, Keypair.generate().publicKey);
    expect(other).toBeNull();
  });

  it("fetchMetadataForMints fills the fallback in a batch, on-chain wins", async () => {
    const onChainMint = Keypair.generate().publicKey;
    const onChainBuf = (() => {
      const put = (s: string, max: number): Buffer => {
        const content = Buffer.from(s, "utf8");
        const padded = Buffer.alloc(max);
        content.copy(padded);
        const out = Buffer.alloc(4 + max);
        out.writeUInt32LE(max, 0);
        padded.copy(out, 4);
        return out;
      };
      return Buffer.concat([
        Buffer.from([4]),
        Keypair.generate().publicKey.toBuffer(),
        onChainMint.toBuffer(),
        put("Curah", 32),
        put("CRH", 10),
        put("", 200),
      ]);
    })();
    const conn = {
      getMultipleAccountsInfo: async () => [{ data: onChainBuf }, null, null],
    } as unknown as Parameters<typeof fetchMetadataForMints>[0];
    const out = await fetchMetadataForMints(conn, [
      onChainMint,
      new PublicKey(REVOKED_A),
      Keypair.generate().publicKey,
    ]);
    expect(out.get(onChainMint.toBase58())?.name).toBe("Curah");
    expect(out.get(REVOKED_A)?.name).toBe("Test Curve");
    expect(out.size).toBe(2);
  });
});

describe("post-trade invalidation", () => {
  it("flag starts false, is true once after invalidation, then false again", () => {
    expect(takeDiscoveryCacheInvalidated()).toBe(false);
    invalidateDiscoveryCache();
    expect(takeDiscoveryCacheInvalidated()).toBe(true);
    expect(takeDiscoveryCacheInvalidated()).toBe(false);
  });

  it("invalidateDiscoveryCache never throws without a browser (no IndexedDB/localStorage)", () => {
    expect(() => invalidateDiscoveryCache()).not.toThrow();
    // The flag was set even though the storage backends are absent.
    expect(takeDiscoveryCacheInvalidated()).toBe(true);
  });
});
