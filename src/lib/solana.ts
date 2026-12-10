// Solana / Anchor client for CurveNest (devnet only).
// Program ID DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL — never mainnet.
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import type { Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey, SystemProgram, Transaction, type SendOptions } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import idlJson from "../idl/pump_learn.json";
import { MAX_SUPPLY_BASE } from "./curve";

export const PROGRAM_ID = new PublicKey("DFWCc4baTZkjvP2zJnccEwkLEotLL7mB4LpACsye2FqL");
export const RPC_URL = "https://api.devnet.solana.com";
export const EXPLORER = "https://explorer.solana.com";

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

/** Build + send initialize_curve. Mint keypair is generated here and returned with the signature. */
export async function createTokenTx(
  provider: AnchorProvider,
  mintKp: { publicKey: PublicKey; secretKey: Uint8Array },
) {
  const program = getProgram(provider);
  const { curve, vault, feeVault } = pdas(mintKp.publicKey);
  const sig = await program.methods
    .initializeCurve(bn(1000), bn(1), bn(MAX_SUPPLY_BASE))
    .accounts({
      payer: provider.wallet.publicKey,
      mint: mintKp.publicKey,
      curve,
      vault,
      feeVault,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([mintKp as never])
    .rpc();
  return sig;
}

export async function buyTx(provider: AnchorProvider, mint: PublicKey, amountBase: bigint, maxLamports: bigint) {
  const program = getProgram(provider);
  const { curve, vault, feeVault } = pdas(mint);
  const buyerAta = getAssociatedTokenAddressSync(mint, provider.wallet.publicKey);
  return program.methods
    .buy(bn(amountBase), bn(maxLamports))
    .accounts({ buyer: provider.wallet.publicKey, mint, curve, vault, feeVault, buyerAta, tokenProgram: TOKEN_PROGRAM_ID })
    .rpc();
}

export async function sellTx(provider: AnchorProvider, mint: PublicKey, amountBase: bigint, minLamportsOut: bigint) {
  const program = getProgram(provider);
  const { curve, vault, feeVault } = pdas(mint);
  const sellerAta = getAssociatedTokenAddressSync(mint, provider.wallet.publicKey);
  return program.methods
    .sell(bn(amountBase), bn(minLamportsOut))
    .accounts({ seller: provider.wallet.publicKey, mint, curve, vault, feeVault, sellerAta, tokenProgram: TOKEN_PROGRAM_ID })
    .rpc();
}

export async function migrateTx(provider: AnchorProvider, mint: PublicKey) {
  const program = getProgram(provider);
  const { curve, vault, pool, poolAta } = pdas(mint);
  return program.methods
    .migrate()
    .accounts({ migrator: provider.wallet.publicKey, mint, curve, vault, pool, poolAta, tokenProgram: TOKEN_PROGRAM_ID })
    .rpc();
}

export async function swapTx(provider: AnchorProvider, mint: PublicKey, amountIn: bigint, minOut: bigint, isBuy: boolean) {
  const program = getProgram(provider);
  const { curve, pool, poolAta, feeVault } = pdas(mint);
  const traderAta = getAssociatedTokenAddressSync(mint, provider.wallet.publicKey);
  return program.methods
    .swap(bn(amountIn), bn(minOut), isBuy)
    .accounts({ trader: provider.wallet.publicKey, mint, curve, pool, poolAta, traderAta, feeVault, tokenProgram: TOKEN_PROGRAM_ID })
    .rpc();
}

export async function collectFeesTx(provider: AnchorProvider, mint: PublicKey) {
  const program = getProgram(provider);
  const { curve, feeVault } = pdas(mint);
  return program.methods
    .collectFees()
    .accounts({ creator: provider.wallet.publicKey, mint, curve, feeVault })
    .rpc();
}

export async function getTokenBalance(mint: PublicKey, owner: PublicKey): Promise<bigint | null> {
  try {
    const ata = getAssociatedTokenAddressSync(mint, owner);
    const bal = await connection.getTokenAccountBalance(ata);
    return BigInt(bal.value.amount);
  } catch {
    return 0n;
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
