import { useEffect, useState } from "react";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Keypair } from "@solana/web3.js";
import { avatarColorFor } from "../lib/store";
import { clearDraft, getDraft, saveDraft, saveLocalToken, saveLocalTx } from "../lib/store";
import { PROGRAM_ID, checkSignatureStatus, createTokenTx, explorerAddressUrl, explorerTxUrl, isBlockhashExpiredError, isTxExpired, makeProvider, type SentTx } from "../lib/solana";
import { TokenAvatar } from "../components/Logo";
import { TradeErrorBox } from "../components/TradePanel";
import type { Route } from "../App";

type CreateStatus = "draft" | "awaiting" | "submitted" | "confirming" | "success" | "failed" | "unknown";

function validateName(v: string): string | null {
  if (v.trim().length < 3) return "Name must be at least 3 characters.";
  if (v.trim().length > 32) return "Name must be at most 32 characters.";
  // The on-chain limit is 32 BYTES (Metaplex metadata): a name with emoji
  // or non-English characters can pass the character check but not the
  // byte check, and the program would reject it.
  if (new TextEncoder().encode(v.trim()).length > 32) return "Name must fit in 32 bytes on-chain — use fewer emoji or non-English characters.";
  return null;
}
function validateSymbol(v: string): string | null {
  if (v.length < 2) return "Symbol must be at least 2 characters.";
  if (v.length > 10) return "Symbol must be at most 10 characters.";
  if (!/^[A-Z0-9]+$/.test(v)) return "Symbol may only contain A–Z and 0–9.";
  return null;
}
function validateDescription(v: string): string | null {
  if (v.length > 280) return "Description must be at most 280 characters.";
  return null;
}

/** Short, readable explanation for the two failures a first-time tester hits most:
 *  an expired blockhash after a long wallet-approval flow, and an empty wallet. */
function summarizeCreateError(msg: string): string {
  if (/blockhash not found/i.test(msg)) {
    return "The transaction expired while waiting for wallet approval — the blockhash only stays valid about a minute. Tap Try again and confirm quickly in your wallet.";
  }
  if (/insufficient (lamports|funds)|insufficient balance|attempt to debit/i.test(msg)) {
    return "Your wallet has no devnet SOL. Get free test SOL from faucet.solana.com first, then try again.";
  }
  return msg;
}

export function CreatePage({ navigate }: { navigate: (r: Route) => void }) {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const anchorWallet = useAnchorWallet();
  const [name, setName] = useState(() => getDraft()?.name ?? "");
  const [symbol, setSymbol] = useState(() => getDraft()?.symbol ?? "");
  const [description, setDescription] = useState(() => getDraft()?.description ?? "");
  const [step, setStep] = useState(() => getDraft()?.step ?? 1);
  const [touched, setTouched] = useState(false);
  const [status, setStatus] = useState<CreateStatus>("draft");
  const [sig, setSig] = useState<string | null>(null);
  const [lastValidBlockHeight, setLastValidBlockHeight] = useState<number | null>(null);
  const [mintAddr, setMintAddr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedProg, setCopiedProg] = useState(false);
  const [solBalance, setSolBalance] = useState<number | null>(null);

  const nameErr = validateName(name);
  const symbolErr = validateSymbol(symbol);
  const descErr = validateDescription(description);
  const step1Valid = !nameErr && !symbolErr && !descErr;

  // Autosave draft.
  useEffect(() => {
    saveDraft({ name, symbol, description, step, updatedAt: Date.now() });
  }, [name, symbol, description, step]);
  useEffect(() => {
    if (connected && publicKey) {
      connection.getBalance(publicKey).then((b) => setSolBalance(b / 1_000_000_000)).catch(() => setSolBalance(null));
    }
  }, [connected, publicKey, connection]);

  const showErr = touched;

  async function doCreate() {
    if (!anchorWallet || !publicKey || !step1Valid) return;
    setError(null);
    setStatus("awaiting");
    const mintKp = Keypair.generate();
    setMintAddr(mintKp.publicKey.toBase58());
    // Local, not state: the signature of THIS create. State `sig` is stale
    // inside this closure until the next render, so the catch must test this
    // variable — never the state — to decide "unknown" vs "failed".
    let sent: SentTx | null = null;
    try {
      sent = await createTokenTx(makeProvider(anchorWallet), mintKp, name.trim(), symbol.trim());
      setSig(sent.signature);
      setLastValidBlockHeight(sent.lastValidBlockHeight);
      setStatus("submitted");
      setStatus("confirming");
      const conf = await connection.confirmTransaction(
        { signature: sent.signature, blockhash: sent.blockhash, lastValidBlockHeight: sent.lastValidBlockHeight },
        "finalized",
      );
      if (conf.value.err) throw new Error("Transaction failed on-chain.");
      setStatus("success");
      saveLocalToken({
        mint: mintKp.publicKey.toBase58(), name: name.trim(), symbol: symbol.trim(),
        description: description.trim(), creator: publicKey.toBase58(), createdAt: Date.now(), signature: sent.signature,
      });
      saveLocalTx({
        signature: sent.signature, mint: mintKp.publicKey.toBase58(), side: "create",
        input: "Create token", output: `${name.trim()} ($${symbol.trim()})`,
        status: "success", timestamp: Date.now(), wallet: publicKey.toBase58(),
      });
      clearDraft();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isBlockhashExpiredError(msg)) {
        // The blockhash expired: the transaction can never land. Nothing was sent.
        setStatus("failed");
        setError("Transaction expired before it could confirm — the blockhash is no longer valid. Nothing was sent. Try again.");
      } else if (sent) {
        setStatus("unknown");
        setError(`Transaction status unknown (RPC timeout or wallet issue). Signature saved — check its status. Do not resend automatically. ${msg}`);
      } else {
        setStatus("failed");
        setError(summarizeCreateError(msg));
      }
    }
  }

  async function checkStatus() {
    if (!sig) return;
    const st = await checkSignatureStatus(sig);
    if (st === "finalized") {
      setStatus("success");
      setError(null);
      if (mintAddr && publicKey) {
        saveLocalToken({ mint: mintAddr, name: name.trim(), symbol: symbol.trim(), description: description.trim(), creator: publicKey.toBase58(), createdAt: Date.now(), signature: sig });
        saveLocalTx({
          signature: sig, mint: mintAddr, side: "create",
          input: "Create token", output: `${name.trim()} ($${symbol.trim()})`,
          status: "success", timestamp: Date.now(), wallet: publicKey.toBase58(),
        });
        clearDraft();
      }
    } else if (st === "confirmed") {
      // Confirmed but not finalized: still interim. Do not record success or
      // save the token/tx yet — the transaction can still be dropped before
      // finalization. Status stays "unknown" so Check status remains available.
      setError("Status: confirmed on-chain, waiting for finalization — check again shortly.");
    } else if (st === "failed") {
      setStatus("failed");
      setError("Transaction failed on-chain.");
    } else if (st === "not-found") {
      // Not found yet: it may still land, or it may have been dropped. The
      // blockhash validity decides which.
      if (lastValidBlockHeight !== null && (await isTxExpired(lastValidBlockHeight))) {
        setStatus("failed");
        setError("Transaction was dropped — its blockhash expired before it landed. Nothing was sent; you can try again.");
      } else {
        setError("Status: not found yet — it may still land, or it may have been dropped; check the explorer link above.");
      }
    } else {
      setError(`Status: ${st}. Still pending — check again shortly.`);
    }
  }

  const copyProgramId = () => {
    navigator.clipboard.writeText(PROGRAM_ID.toBase58()).catch(() => undefined);
    setCopiedProg(true);
    setTimeout(() => setCopiedProg(false), 1200);
  };

  const avatarPreviewColor = avatarColorFor(symbol || name || "CN");

  return (
    <div>
      <div className="hero">
        <h1>Create a token</h1>
        <p>Launch on Solana Devnet. Fixed supply 1,000,000 · 6 decimals · linear bonding curve · graduation at 800,000 sold.</p>
      </div>
      <div className="banner" aria-label="About this project">
        <strong>About this project</strong>
        <p style={{ margin: "6px 0 8px" }}>CurveNest is a learning project on Solana Devnet. It uses test SOL only. Tokens created here have no real-world value.</p>
        <div>
          <a href="https://github.com/Rush69/Curvenest" target="_blank" rel="noopener noreferrer">View public source code</a>
          {" · "}
          <a href={explorerAddressUrl(PROGRAM_ID.toBase58())} target="_blank" rel="noopener noreferrer">View program on Solana Explorer (Devnet)</a>
        </div>
      </div>
      <div className="steps" aria-label="Creation steps">
        <div className={`step ${step === 1 ? "active" : step > 1 ? "done" : ""}`}>1 · Token Details</div>
        <div className={`step ${step === 2 ? "active" : step > 2 ? "done" : ""}`}>2 · Token Image</div>
        <div className={`step ${step === 3 ? "active" : ""}`}>3 · Review &amp; Create</div>
      </div>

      <div className="create-layout">
        <div>
          {step === 1 && (
            <div className="card">
              <h3>Token Details</h3>
              <div className="field">
                <label htmlFor="tok-name">Name *</label>
                <input id="tok-name" className={`input ${showErr && nameErr ? "invalid" : ""}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pebble" maxLength={32} />
                {showErr && nameErr && <div className="error">{nameErr}</div>}
                <div className="hint">3–32 characters.</div>
              </div>
              <div className="field">
                <label htmlFor="tok-symbol">Symbol *</label>
                <input
                  id="tok-symbol" className={`input ${showErr && symbolErr ? "invalid" : ""}`} value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="e.g. PBL" maxLength={10}
                />
                {showErr && symbolErr && <div className="error">{symbolErr}</div>}
                <div className="hint">2–10 characters, A–Z and 0–9 only. Lowercase letters are automatically capitalised.</div>
              </div>
              <div className="field">
                <label htmlFor="tok-desc">Description (optional)</label>
                <textarea id="tok-desc" className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this token for?" maxLength={280} />
                <div className="char-count">{description.length} / 280</div>
                {showErr && descErr && <div className="error">{descErr}</div>}
                <div className="hint">Plain text only — no markup. Stored locally in this browser; the program does not store metadata on-chain.</div>
              </div>
              <button className="btn btn-primary btn-block" onClick={() => { setTouched(true); if (step1Valid) setStep(2); }}>Continue →</button>
              <p className="notice" style={{ marginTop: 10 }}>Draft autosaved locally.</p>
            </div>
          )}

          {step === 2 && (
            <div className="card">
              <h3>Token Image</h3>
              <p>Your token uses an auto-generated Nest avatar from its initials. No upload in v1.</p>
              <div style={{ display: "flex", gap: 16, alignItems: "center", margin: "16px 0" }}>
                <div className="avatar lg" style={{ background: avatarPreviewColor }}>{(symbol || name || "CN").slice(0, 2).toUpperCase()}</div>
                <div>
                  <strong>Auto-avatar (default)</strong>
                  <p className="small muted">Initials on Soft Violet / Aqua / Nest Lime, chosen from the token symbol.</p>
                </div>
              </div>
              <div className="field">
                <label>Upload image (coming soon)</label>
                <input className="input" disabled placeholder="Image upload is not available in v1" />
                <div className="hint">Upload image (coming soon) — v1 uses the auto-avatar only; no upload backend is built.</div>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setStep(1)}>← Back</button>
                <button className="btn btn-primary" style={{ flex: 2 }} onClick={() => setStep(3)}>Continue →</button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="card">
              <h3>Review &amp; Create</h3>
              <div className="kv"><span className="k">Name</span><span className="v">{name} <button className="copy-btn" onClick={() => setStep(1)}>Edit</button></span></div>
              <div className="kv"><span className="k">Symbol</span><span className="v">${symbol}</span></div>
              <div className="kv"><span className="k">Description</span><span className="v">{description || "—"}</span></div>
              <div className="kv"><span className="k">Supply (fixed)</span><span className="v">1,000,000 tokens</span></div>
              <div className="kv"><span className="k">Decimals</span><span className="v">6</span></div>
              <div className="kv"><span className="k">Curve</span><span className="v">Linear: p(s) = 1000 + 1·s lamports</span></div>
              <div className="kv"><span className="k">Graduation</span><span className="v">100% of curve = 800,000 sold → migrate to liquidity pool</span></div>
              <div className="kv"><span className="k">Network</span><span className="v">Solana Devnet</span></div>
              <div className="kv"><span className="k">Program ID</span><span className="v"><span className="mono">{PROGRAM_ID.toBase58()}</span><br /><button className="copy-btn" onClick={copyProgramId}>{copiedProg ? "✓ Copied" : "Copy"}</button>{" · "}<a href={explorerAddressUrl(PROGRAM_ID.toBase58())} target="_blank" rel="noopener noreferrer">Explorer ↗</a></span></div>
              <div className="kv"><span className="k">Estimated network fee</span><span className="v">~0.002–0.01 SOL (rent for mint + PDAs; exact fee shown by your wallet)</span></div>
              <div className="kv"><span className="k">Your test SOL</span><span className="v">{solBalance === null ? "—" : `${solBalance.toFixed(4)} SOL`}</span></div>
              <div className="banner warn" style={{ marginTop: 14 }}>
                <strong>Warning:</strong> this token is created on Devnet and cannot move to mainnet. Devnet token — has no real market value.
              </div>
              {!connected && <p className="notice err">Connect your wallet (Devnet) to create the token.</p>}
              {error && <TradeErrorBox message={error} summarize={summarizeCreateError} />}

              {(status === "awaiting" || status === "submitted" || status === "confirming" || status === "unknown") && (
                <div className={`tx-status ${status === "unknown" ? "unknown" : ""}`}>
                  <strong>
                    {status === "awaiting" && "Waiting for wallet approval…"}
                    {status === "submitted" && "Transaction submitted — signature saved."}
                    {status === "confirming" && "Confirming… (success only after finalized)"}
                    {status === "unknown" && "Checking transaction status"}
                  </strong>
                  {sig && (
                    <div className="small" style={{ marginTop: 6 }}>
                      Signature: <a href={explorerTxUrl(sig)} target="_blank" rel="noopener noreferrer" className="mono">{sig.slice(0, 20)}…{sig.slice(-8)}</a>
                    </div>
                  )}
                  {status === "unknown" && <button className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={checkStatus}>Check status</button>}
                </div>
              )}
              {status === "failed" && (
                <div className="tx-status failed">
                  <strong>✗ Creation failed.</strong> Your draft is still saved — fix the issue and try again.
                  <div style={{ marginTop: 10 }}><button className="btn btn-primary btn-sm" onClick={doCreate}>Try again</button></div>
                </div>
              )}
              {status === "success" && mintAddr && (
                <div className="tx-status success">
                  <strong>✓ Token created (finalized).</strong>
                  <div className="small" style={{ marginTop: 6 }}>Mint address: <span className="mono">{mintAddr}</span></div>
                  {sig && <div className="small">Signature: <a href={explorerTxUrl(sig)} target="_blank" rel="noopener noreferrer">Explorer ↗</a></div>}
                  <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
                    <button className="btn btn-primary btn-sm" onClick={() => navigate({ page: "token", mint: mintAddr })}>View token</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => { setName(""); setSymbol(""); setDescription(""); setStep(1); setStatus("draft"); setSig(null); setMintAddr(null); }}>Create another token</button>
                  </div>
                </div>
              )}

              {status !== "success" && (
                <>
                  <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                    <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setStep(2)}>← Back</button>
                    <button className="btn btn-primary" style={{ flex: 2 }} disabled={!connected || !step1Valid || status === "awaiting" || status === "confirming" || status === "unknown"} onClick={doCreate}>
                      {status === "awaiting" ? "Waiting for wallet…" : status === "confirming" ? "Confirming…" : status === "unknown" ? "Check status above first" : "Create Token"}
                    </button>
                  </div>
                  <p className="small muted" style={{ marginTop: 10 }}>You&rsquo;ll review the transaction in your wallet before approving it.</p>
                </>
              )}
            </div>
          )}
        </div>

        <div className="card" aria-label="Live preview">
          <h3 style={{ marginTop: 0 }}>Live preview</h3>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <TokenAvatar name={name || "Token"} symbol={symbol || "??"} />
            <div>
              <strong>{name || "Token name"}</strong>
              <div className="small muted">${symbol || "SYM"} · <span className="badge badge-devnet">DEVNET</span></div>
            </div>
          </div>
          {description && <p className="small" style={{ marginTop: 12 }}>{description}</p>}
          <div className="kv"><span className="k">Supply</span><span className="v">1,000,000</span></div>
          <div className="kv"><span className="k">Curve progress</span><span className="v">0% bonded</span></div>
          <div className="kv"><span className="k">Network</span><span className="v">Solana Devnet</span></div>
          <p className="notice">Preview updates as you type. Metadata is stored locally in this browser.</p>
        </div>
      </div>
    </div>
  );
}
