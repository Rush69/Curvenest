// Solana / Anchor client for CurveNest (devnet only).
// Program ID DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL — never mainnet.
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey, SystemProgram, Transaction, type SendOptions, type Signer } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import idlJson from "../idl/pump_learn.json";
import { MAX_SUPPLY_BASE } from "./curve";

export const PROGRAM_ID = new PublicKey("DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL");
/** Metaplex Token Metadata program (same address on devnet and mainnet).
 *  The program writes each token's name/symbol to a Metadata account at
 *  init (CPI, signed by the curve PDA as mint authority). */
export const TOKEN_METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s",
);
export const RPC_URL = "https://api.devnet.solana.com";
export const EXPLORER = "https://explorer.solana.com";

/** Rent-exempt minimum for a 165-byte token account (~0.00204 SOL). A first buy
 *  or swap-buy pays this when the buyer has no ATA yet for the mint. */
export const ATA_RENT_LAMPORTS = 2_039_280n;

export const connection = new Connection(RPC_URL, "confirmed");

export function explorerTxUrl(sig: string) {
  return `${EXPLORER}/tx/${sig}?cluster=devnet`;
}
export function explorerAddressUrl(addr: string) {
  return `${EXPLORER}/address/${addr}?cluster=devnet`;
}

export interface CurveStateData {
  mint: PublicKey;
  vault: PublicKey;
  basePrice: bigint;
  slope: bigint;
  supply: bigint;
  maxSupply: bigint;
  graduationThreshold: bigint;
  graduated: boolean;
  decimals: number;
  creator: PublicKey;
  feeVault: PublicKey;
  feeBps: number;
}

export interface PoolStateData {
  mint: PublicKey;
  reserveSol: bigint;
  reserveToken: bigint;
  k: bigint;
}

export function pdas(mint: PublicKey) {
  const [curve] = PublicKey.findProgramAddressSync([Buffer.from("curve"), mint.toBuffer()], PROGRAM_ID);
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from("vault"), mint.toBuffer()], PROGRAM_ID);
  const [feeVault] = PublicKey.findProgramAddressSync([Buffer.from("fee_vault"), mint.toBuffer()], PROGRAM_ID);
  const [pool] = PublicKey.findProgramAddressSync([Buffer.from("pool"), mint.toBuffer()], PROGRAM_ID);
  const poolAta = getAssociatedTokenAddressSync(mint, pool, true);
  return { curve, vault, feeVault, pool, poolAta };
}

/** The Metaplex Metadata PDA for a mint: ["metadata", metadata program, mint]. */
export function metadataPda(mint: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID,
  );
  return pda;
}

export function getProgram(provider: AnchorProvider): Program {
  return new Program(idlJson as Idl, provider);
}

export function makeProvider(wallet: AnchorProvider["wallet"]): AnchorProvider {
  return new AnchorProvider(connection, wallet, { commitment: "confirmed", preflightCommitment: "confirmed" });
}

function bn(v: bigint | number): BN {
  return new BN(v.toString());
}

export async function fetchCurve(mint: PublicKey, provider?: AnchorProvider): Promise<CurveStateData | null> {
  try {
    const program = provider ? getProgram(provider) : new Program(idlJson as Idl, new AnchorProvider(connection, { publicKey: PublicKey.default, signTransaction: async (tx: Transaction) => tx, signAllTransactions: async (txs: Transaction[]) => txs } as never, {}));
    const raw = await (program.account as Record<string, { fetch: (a: PublicKey) => Promise<Record<string, unknown>> }>).curveState.fetch(pdas(mint).curve);
    return {
      mint: raw.mint as PublicKey,
      vault: raw.vault as PublicKey,
      basePrice: BigInt((raw.basePrice as BN).toString()),
      slope: BigInt((raw.slope as BN).toString()),
      supply: BigInt((raw.supply as BN).toString()),
      maxSupply: BigInt((raw.maxSupply as BN).toString()),
      graduationThreshold: BigInt((raw.graduationThreshold as BN).toString()),
      graduated: raw.graduated as boolean,
      decimals: raw.decimals as number,
      creator: raw.creator as PublicKey,
      feeVault: raw.feeVault as PublicKey,
      feeBps: raw.feeBps as number,
    };
  } catch {
    return null;
  }
}

export async function fetchPool(mint: PublicKey, provider?: AnchorProvider): Promise<PoolStateData | null> {
  try {
    const program = provider ? getProgram(provider) : new Program(idlJson as Idl, new AnchorProvider(connection, { publicKey: PublicKey.default, signTransaction: async (tx: Transaction) => tx, signAllTransactions: async (txs: Transaction[]) => txs } as never, {}));
    const raw = await (program.account as Record<string, { fetch: (a: PublicKey) => Promise<Record<string, unknown>> }>).poolState.fetch(pdas(mint).pool);
    return {
      mint: raw.mint as PublicKey,
      reserveSol: BigInt((raw.reserveSol as BN).toString()),
      reserveToken: BigInt((raw.reserveToken as BN).toString()),
      k: BigInt((raw.k as BN).toString()),
    };
  } catch {
    return null;
  }
}

/** A transaction that has been SENT (not yet confirmed), with the blockhash it
 *  was sent with. The caller confirms with the blockhash strategy, so a
 *  confirmation failure can be told apart: "blockhash expired" means the tx can
 *  never land (nothing was sent), while a timeout means it may still land. */
export interface SentTx {
  signature: string;
  blockhash: string;
  lastValidBlockHeight: number;
}

/** Build a transaction from an Anchor methods builder, fetch a fresh blockhash,
 *  sign (wallet + any extra signers), send, and return the sent transaction.
 *  Does NOT confirm — the caller does that, so a confirmation timeout still
 *  leaves the signature in hand for recovery. NOTE: the blockhash is baked in
 *  at sign time, so a very slow wallet approval can still expire it before the
 *  send — that case surfaces as a "blockhash not found" send error, and the
 *  caller should offer a retry (nothing was sent). */
async function sendTx(
  provider: AnchorProvider,
  txPromise: Promise<Transaction>,
  extraSigners: Signer[] = [],
): Promise<SentTx> {
  const tx = await txPromise;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("finalized");
  tx.recentBlockhash = blockhash;
  tx.feePayer = provider.wallet.publicKey;
  for (const s of extraSigners) tx.partialSign(s);
  const signed = await provider.wallet.signTransaction(tx);
  const signature = await connection.sendRawTransaction(signed.serialize());
  return { signature, blockhash, lastValidBlockHeight };
}

/** Build + send initialize_curve. Mint keypair is generated here and returned with the signature.
 *  `name`/`symbol` are written to a Metaplex Metadata account by the program
 *  (CPI) so the token shows its name in every browser, not just the creator's. */
export async function createTokenTx(
  provider: AnchorProvider,
  mintKp: { publicKey: PublicKey; secretKey: Uint8Array },
  name: string,
  symbol: string,
): Promise<SentTx> {
  const program = getProgram(provider);
  const { curve, vault, feeVault } = pdas(mintKp.publicKey);
  return sendTx(
    provider,
    program.methods
      .initializeCurve(bn(1000), bn(1), bn(MAX_SUPPLY_BASE), name, symbol)
      .accounts({
        payer: provider.wallet.publicKey,
        mint: mintKp.publicKey,
        curve,
        vault,
        feeVault,
        tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
        metadata: metadataPda(mintKp.publicKey),
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .transaction(),
    [mintKp as unknown as Signer],
  );
}

export async function buyTx(provider: AnchorProvider, mint: PublicKey, amountBase: bigint, maxLamports: bigint): Promise<SentTx> {
  const program = getProgram(provider);
  const { curve, vault, feeVault } = pdas(mint);
  const buyerAta = getAssociatedTokenAddressSync(mint, provider.wallet.publicKey);
  return sendTx(
    provider,
    program.methods
      .buy(bn(amountBase), bn(maxLamports))
      .accounts({ buyer: provider.wallet.publicKey, mint, curve, vault, feeVault, buyerAta, tokenProgram: TOKEN_PROGRAM_ID })
      .transaction(),
  );
}

export async function sellTx(provider: AnchorProvider, mint: PublicKey, amountBase: bigint, minLamportsOut: bigint): Promise<SentTx> {
  const program = getProgram(provider);
  const { curve, vault, feeVault } = pdas(mint);
  const sellerAta = getAssociatedTokenAddressSync(mint, provider.wallet.publicKey);
  return sendTx(
    provider,
    program.methods
      .sell(bn(amountBase), bn(minLamportsOut))
      .accounts({ seller: provider.wallet.publicKey, mint, curve, vault, feeVault, sellerAta, tokenProgram: TOKEN_PROGRAM_ID })
      .transaction(),
  );
}

export async function migrateTx(provider: AnchorProvider, mint: PublicKey): Promise<SentTx> {
  const program = getProgram(provider);
  const { curve, vault, pool, poolAta } = pdas(mint);
  return sendTx(
    provider,
    program.methods
      .migrate()
      .accounts({ migrator: provider.wallet.publicKey, mint, curve, vault, pool, poolAta, tokenProgram: TOKEN_PROGRAM_ID })
      .transaction(),
  );
}

export async function swapTx(provider: AnchorProvider, mint: PublicKey, amountIn: bigint, minOut: bigint, isBuy: boolean): Promise<SentTx> {
  const program = getProgram(provider);
  const { curve, pool, poolAta, feeVault } = pdas(mint);
  const traderAta = getAssociatedTokenAddressSync(mint, provider.wallet.publicKey);
  return sendTx(
    provider,
    program.methods
      .swap(bn(amountIn), bn(minOut), isBuy)
      .accounts({ trader: provider.wallet.publicKey, mint, curve, pool, poolAta, traderAta, feeVault, tokenProgram: TOKEN_PROGRAM_ID })
      .transaction(),
  );
}

export async function collectFeesTx(provider: AnchorProvider, mint: PublicKey): Promise<SentTx> {
  const program = getProgram(provider);
  const { curve, feeVault } = pdas(mint);
  return sendTx(
    provider,
    program.methods
      .collectFees()
      .accounts({ creator: provider.wallet.publicKey, mint, curve, feeVault })
      .transaction(),
  );
}

/** Does the owner's ATA for this mint exist? null = unknown (RPC error). */
export async function doesTokenAccountExist(mint: PublicKey, owner: PublicKey): Promise<boolean | null> {
  try {
    const ata = getAssociatedTokenAddressSync(mint, owner);
    const info = await connection.getAccountInfo(ata);
    return info !== null;
  } catch {
    return null;
  }
}

export async function getTokenBalance(mint: PublicKey, owner: PublicKey): Promise<bigint | null> {
  try {
    const ata = getAssociatedTokenAddressSync(mint, owner);
    const bal = await connection.getTokenAccountBalance(ata);
    return BigInt(bal.value.amount);
  } catch (e) {
    // "could not find account" means the ATA simply doesn't exist yet — a
    // genuine zero. Any other failure (network/RPC) is unknown, not zero.
    if (e instanceof Error && /could not find account/i.test(e.message)) return 0n;
    return null;
  }
}

/** True when an error message means the transaction's blockhash expired: the
 *  transaction can never land, so it is definitively dead (not "unknown"). */
export function isBlockhashExpiredError(msg: string): boolean {
  return /block height exceeded|blockhash not found|blockhash expired/i.test(msg);
}

/** Has the blockhash for a sent transaction expired? True means the transaction
 *  can never land. False on RPC error (unknown, not "still valid"). */
export async function isTxExpired(lastValidBlockHeight: number): Promise<boolean> {
  try {
    const height = await connection.getBlockHeight("finalized");
    return height > lastValidBlockHeight;
  } catch {
    return false;
  }
}

/** Check a signature's on-chain status: "finalized" | "confirmed" | "processed" | "not-found" | "failed". */
export async function checkSignatureStatus(sig: string): Promise<string> {
  try {
    const res = await connection.getSignatureStatuses([sig]);
    const st = res.value[0];
    if (!st) return "not-found";
    if (st.err) return "failed";
    return st.confirmationStatus ?? "processed";
  } catch {
    return "unknown";
  }
}

/** Best-effort on-chain history: signatures touching the mint or curve PDA. */
export async function fetchOnChainHistory(mint: PublicKey): Promise<{ signature: string; slot: number; err: boolean; blockTime: number | null }[]> {
  try {
    const sigs = await connection.getSignaturesForAddress(mint, { limit: 20 });
    return sigs.map((s) => ({ signature: s.signature, slot: s.slot, err: !!s.err, blockTime: s.blockTime ?? null }));
  } catch {
    return [];
  }
}

export { ASSOCIATED_TOKEN_PROGRAM_ID };
export type { SendOptions };
