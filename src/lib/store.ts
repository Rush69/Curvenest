// Local-only storage for CurveNest v1. There is NO indexer: tokens created through
// this app, watchlist entries, local tx history and the create draft all live in
// localStorage. Nothing here is presented as on-chain data unless it came from RPC.

export interface LocalToken {
  mint: string;
  name: string;
  symbol: string;
  description: string;
  creator: string;
  createdAt: number; // ms epoch
  signature?: string;
}

export interface LocalTx {
  signature: string;
  mint: string;
  side: "buy" | "sell" | "swap-buy" | "swap-sell" | "create" | "migrate" | "collect-fees";
  input: string; // human-readable, e.g. "0.5 SOL" / "100 TOKEN"
  output: string;
  status: "success" | "failed" | "unknown" | "pending";
  timestamp: number;
  wallet?: string;
}

export interface CreateDraft {
  name: string;
  symbol: string;
  description: string;
  step: number;
  updatedAt: number;
}

const TOKENS_KEY = "curvenest.tokens.v1";
const TXS_KEY = "curvenest.txs.v1";
const WATCHLIST_KEY = "curvenest.watchlist.v1";
const DRAFT_KEY = "curvenest.create-draft.v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full / unavailable — the app must keep working without persistence
  }
}

export function getLocalTokens(): LocalToken[] {
  return read<LocalToken[]>(TOKENS_KEY, []);
}

export function saveLocalToken(t: LocalToken) {
  const list = getLocalTokens().filter((x) => x.mint !== t.mint);
  list.unshift(t);
  write(TOKENS_KEY, list);
}

export function getLocalToken(mint: string): LocalToken | undefined {
  return getLocalTokens().find((t) => t.mint === mint);
}

export function getLocalTxs(mint?: string): LocalTx[] {
  const all = read<LocalTx[]>(TXS_KEY, []);
  return mint ? all.filter((t) => t.mint === mint) : all;
}

export function saveLocalTx(tx: LocalTx) {
  const list = read<LocalTx[]>(TXS_KEY, []).filter((x) => x.signature !== tx.signature);
  list.unshift(tx);
  write(TXS_KEY, list.slice(0, 200));
}

export function getWatchlist(): string[] {
  return read<string[]>(WATCHLIST_KEY, []);
}

export function toggleWatchlist(mint: string): string[] {
  const list = getWatchlist();
  const next = list.includes(mint) ? list.filter((m) => m !== mint) : [...list, mint];
  write(WATCHLIST_KEY, next);
  return next;
}

export function getDraft(): CreateDraft | null {
  return read<CreateDraft | null>(DRAFT_KEY, null);
}

export function saveDraft(d: CreateDraft) {
  write(DRAFT_KEY, d);
}

export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

/** Deterministic auto-avatar palette for a token (Nest Token Identity). */
export const AVATAR_COLORS = ["#8B7CFF", "#36D6C3", "#A3E635"] as const;

export function avatarColorFor(symbol: string): string {
  let h = 0;
  for (const ch of symbol) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function initialsFor(name: string, symbol: string): string {
  const s = (symbol || name || "?").trim().toUpperCase();
  return s.slice(0, 2);
}
