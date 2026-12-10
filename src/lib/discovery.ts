// On-chain token discovery for CurveNest (devnet only, frontend-only, $0).
// One getProgramAccounts scan for Curve accounts, strict client-side
// validation, and an IndexedDB snapshot cache (stale-while-revalidate).
// There is no server and no indexer: the list may only claim "complete"
// when a full scan + validation succeeded.
//
// Layout verified against programs/pump-learn/src/lib.rs, the IDL, and a
// live on-chain read (curve PDA len 183, vault PDA len 0):
//   CurveState = 8-byte Anchor discriminator + 175 bytes:
//     mint(32) vault(32) basePrice(u64) slope(u64) supply(u64)
//     maxSupply(u64) graduationThreshold(u64) graduated(u8) decimals(u8)
//     curveBump(u8) vaultBump(u8) creator(32) feeVault(32) feeBps(u16)
//     feeVaultBump(u8)  =>  total 183 bytes.
//   The program also owns PoolState accounts (73 bytes) and zero-data vault /
//   fee-vault PDAs (0 bytes, 2 per token), so an unfiltered scan returns all
//   of them. The dataSize + memcmp filters below return Curve accounts only.
import { Connection, PublicKey } from "@solana/web3.js";
import { PROGRAM_ID, connection, pdas } from "./solana";

export const CURVE_ACCOUNT_SIZE = 183;
export const CURVE_DISCRIMINATOR = [198, 152, 48, 255, 91, 4, 10, 197] as const;
export const CURVE_DISCRIMINATOR_BASE58 = "aDchCHMSCQU";
/** Bump whenever the decoder or the account layout it understands changes;
 *  cached snapshots from another version are ignored, never trusted. */
export const DECODER_VERSION = 1;

/** One full scan costs a single RPC call. A manual refresh sooner than this
 *  after the last attempt is refused (the button shows the wait). */
export const SCAN_COOLDOWN_MS = 60_000;
/** A cached snapshot older than this is revalidated when Explore regains
 *  focus or remounts; younger cache is shown as-is. */
export const CACHE_STALE_MS = 5 * 60_000;
const SCAN_RETRIES = 3;
const LAST_SCAN_KEY = "curvenest.discovery.last-scan.v1";

export interface DiscoveredCurve {
  curveAddress: string;
  mint: string;
  supply: bigint;
  maxSupply: bigint;
  graduationThreshold: bigint;
  graduated: boolean;
  basePrice: bigint;
  slope: bigint;
  decimals: number;
  creator: string;
  feeBps: number;
}

export interface DiscoverySnapshot {
  slot: number;
  /** True only when the RPC returned a full response and every account in it
   *  passed validation. Never claim "complete" on a partial result. */
  complete: boolean;
  scannedAt: number; // ms epoch
  curves: DiscoveredCurve[];
  /** Accounts the RPC returned that failed validation (0 with the filters
   *  below — they only match Curve accounts — but counted, never hidden). */
  ignored: number;
}

type StoredCurve = {
  curveAddress: string;
  mint: string;
  supply: string;
  maxSupply: string;
  graduationThreshold: string;
  graduated: boolean;
  basePrice: string;
  slope: string;
  decimals: number;
  creator: string;
  feeBps: number;
};

type StoredSnapshot = {
  slot: number;
  complete: boolean;
  scannedAt: number;
  ignored: number;
  curves: StoredCurve[];
};

/** Cache key: cluster + program + decoder version, so a change to any of them
 *  never lets an old snapshot pose as current data. */
export function discoveryCacheKey(): string {
  return `devnet:${PROGRAM_ID.toBase58()}:decoder-v${DECODER_VERSION}`;
}

function toStored(s: DiscoverySnapshot): StoredSnapshot {
  return {
    slot: s.slot,
    complete: s.complete,
    scannedAt: s.scannedAt,
    ignored: s.ignored,
    curves: s.curves.map((c) => ({
      curveAddress: c.curveAddress,
      mint: c.mint,
      supply: c.supply.toString(),
      maxSupply: c.maxSupply.toString(),
      graduationThreshold: c.graduationThreshold.toString(),
      graduated: c.graduated,
      basePrice: c.basePrice.toString(),
      slope: c.slope.toString(),
      decimals: c.decimals,
      creator: c.creator,
      feeBps: c.feeBps,
    })),
  };
}

function fromStored(s: StoredSnapshot): DiscoverySnapshot {
  return {
    slot: s.slot,
    complete: s.complete,
    scannedAt: s.scannedAt,
    ignored: s.ignored,
    curves: s.curves.map((c) => ({
      curveAddress: c.curveAddress,
      mint: c.mint,
      supply: BigInt(c.supply),
      maxSupply: BigInt(c.maxSupply),
      graduationThreshold: BigInt(c.graduationThreshold),
      graduated: c.graduated,
      basePrice: BigInt(c.basePrice),
      slope: BigInt(c.slope),
      decimals: c.decimals,
      creator: c.creator,
      feeBps: c.feeBps,
    })),
  };
}

/** Strict decode + validation of one program-owned account. Returns null for
 *  anything that is not a genuine Curve account for this program version:
 *  wrong size, wrong discriminator, an address that is not the ["curve",
 *  mint] PDA, vault/fee-vault fields that are not the matching PDAs, or state
 *  the program can never produce (threshold outside (0, maxSupply), supply
 *  past the threshold, decimals/fee not the program constants).
 *  basePrice/slope are NOT constrained: curves created before the audit fix
 *  may carry non-standard pricing, and they are genuine curves. */
export function decodeCurveAccount(address: PublicKey, data: Buffer): DiscoveredCurve | null {
  if (data.length !== CURVE_ACCOUNT_SIZE) return null;
  for (let i = 0; i < 8; i++) {
    if (data[i] !== CURVE_DISCRIMINATOR[i]) return null;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u64 = (off: number) => view.getBigUint64(off, true);
  const pubkey = (off: number) => new PublicKey(data.subarray(off, off + 32));
  const mint = pubkey(8);
  const vault = pubkey(40);
  const basePrice = u64(72);
  const slope = u64(80);
  const supply = u64(88);
  const maxSupply = u64(96);
  const graduationThreshold = u64(104);
  const graduated = data[112] === 1;
  const decimals = data[113];
  const creator = pubkey(116);
  const feeVault = pubkey(148);
  const feeBps = view.getUint16(180, true);

  // The address must be the ["curve", mint] PDA, and the stored vault /
  // fee-vault must be the matching PDAs. Only initialize_curve can create
  // an account that passes all three.
  const derived = pdas(mint);
  if (!derived.curve.equals(address)) return null;
  if (!derived.vault.equals(vault)) return null;
  if (!derived.feeVault.equals(feeVault)) return null;

  // State the program can never produce (see initialize_curve + buy in
  // lib.rs: threshold is 80% of maxSupply, supply never passes threshold,
  // decimals and fee are program constants).
  if (maxSupply <= 0n) return null;
  if (graduationThreshold <= 0n || graduationThreshold >= maxSupply) return null;
  if (supply > graduationThreshold) return null;
  if (decimals !== 6 || feeBps !== 100) return null;

  return {
    curveAddress: address.toBase58(),
    mint: mint.toBase58(),
    supply,
    maxSupply,
    graduationThreshold,
    graduated,
    basePrice,
    slope,
    decimals,
    creator: creator.toBase58(),
    feeBps,
  };
}

/** Backoff for a failed scan attempt (1s / 2s / 4s + up to 500ms jitter).
 *  Returns null when no retry is left. */
export function retryDelayMs(attempt: number): number | null {
  const base = [1000, 2000, 4000][attempt];
  if (base === undefined) return null;
  return base + Math.floor(Math.random() * 500);
}

async function withScanRetries<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= SCAN_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (attempt === SCAN_RETRIES) throw e;
      const delay = retryDelayMs(attempt) ?? 1000;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

/** One full scan: every Curve account owned by the program, validated.
 *  A single RPC call (filters: dataSize 183 + Curve discriminator at offset
 *  0). Throws after the retries are exhausted — the caller keeps the old
 *  cache and shows the failure, it never shows a partial list as complete. */
export async function scanCurves(conn: Connection = connection): Promise<DiscoverySnapshot> {
  const res = await withScanRetries(() =>
    conn.getProgramAccounts(PROGRAM_ID, {
      commitment: "confirmed",
      withContext: true,
      filters: [
        { dataSize: CURVE_ACCOUNT_SIZE },
        { memcmp: { offset: 0, bytes: CURVE_DISCRIMINATOR_BASE58 } },
      ],
    }),
  );
  const curves: DiscoveredCurve[] = [];
  let ignored = 0;
  for (const { pubkey, account } of res.value) {
    // getProgramAccounts guarantees the owner; assert it anyway — a wrong
    // owner here would mean the RPC lied, and the account must not be shown.
    if (!account.owner.equals(PROGRAM_ID)) {
      ignored++;
      continue;
    }
    const decoded = decodeCurveAccount(pubkey, account.data as Buffer);
    if (decoded) curves.push(decoded);
    else ignored++;
  }
  curves.sort((a, b) => (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));
  return { slot: res.context.slot, complete: true, scannedAt: Date.now(), curves, ignored };
}

// ---- IndexedDB snapshot cache (stale-while-revalidate) ----

const DB_NAME = "curvenest-discovery";
const STORE_NAME = "snapshots";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadCachedSnapshot(): Promise<DiscoverySnapshot | null> {
  try {
    const db = await openDb();
    try {
      const rec = await new Promise<StoredSnapshot | undefined>((resolve, reject) => {
        const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(discoveryCacheKey());
        req.onsuccess = () => resolve(req.result as StoredSnapshot | undefined);
        req.onerror = () => reject(req.error);
      });
      return rec ? fromStored(rec) : null;
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB unavailable (private mode, cleared storage, old browser):
    // discovery still works, it just scans every time. Never crash the page.
    return null;
  }
}

/** Atomic snapshot write: only ever stores a fully validated snapshot, never
 *  a partial result over the old one. Failures are swallowed (see above). */
export async function saveSnapshot(snap: DiscoverySnapshot): Promise<void> {
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const req = tx.objectStore(STORE_NAME).put(toStored(snap), discoveryCacheKey());
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    /* cache is an accelerator, not the source of truth */
  }
}

// ---- Scan cooldown (shared across tabs via localStorage) ----

export function getLastScanAttemptMs(): number {
  try {
    return Number(localStorage.getItem(LAST_SCAN_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function recordScanAttempt(now: number = Date.now()): void {
  try {
    localStorage.setItem(LAST_SCAN_KEY, String(now));
  } catch {
    /* ignore */
  }
}

export function canScanNow(now: number = Date.now()): boolean {
  return now - getLastScanAttemptMs() >= SCAN_COOLDOWN_MS;
}

export function scanCooldownRemainingMs(now: number = Date.now()): number {
  return Math.max(0, SCAN_COOLDOWN_MS - (now - getLastScanAttemptMs()));
}
