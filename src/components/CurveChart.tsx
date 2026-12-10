import { formatSol, formatTokens, spotPriceLamports } from "../lib/curve";
import { useIsMobile } from "../lib/useIsMobile";

/**
 * Bonding-curve chart (SVG, no fake history): line P(S) = a + bS from 0 to the
 * graduation threshold, current-position marker, threshold line, and a
 * translucent Buy (lime) / Sell (slate) preview area while the user types.
 * The price function and threshold come from the token's on-chain parameters,
 * so a token created with non-standard parameters draws its real curve.
 */
export function CurveChart({
  supply,
  preview,
  basePrice,
  slope,
  threshold,
  graduationPct,
}: {
  supply: bigint;
  preview?: { side: "buy" | "sell"; amountBase: bigint } | null;
  basePrice: bigint;
  slope: bigint;
  threshold: bigint;
  graduationPct: number;
}) {
  const W = 640;
  const H = 260;
  const PL = 56;
  const PR = 16;
  const PT = 18;
  const PB = 34;
  const base = Number(basePrice);
  const slopeNum = Number(slope);
  const maxS = Number(threshold) / 1_000_000; // threshold, in whole tokens
  const maxP = base + slopeNum * maxS; // lamports per token at threshold
  const x = (sWhole: number) => PL + ((W - PL - PR) * sWhole) / maxS;
  const y = (pLamports: number) => PT + ((H - PT - PB) * (1 - pLamports / maxP));
  const sWhole = Number(supply) / 1_000_000;
  const pNow = Number(spotPriceLamports(supply, basePrice, slope));

  let previewArea: string | null = null;
  let previewEnd: number | null = null;
  let previewPrice: number | null = null;
  if (preview && preview.amountBase > 0n) {
    const q = Number(preview.amountBase) / 1_000_000;
    const s2 = preview.side === "buy" ? Math.min(sWhole + q, maxS) : Math.max(sWhole - q, 0);
    previewEnd = s2;
    previewPrice = base + slopeNum * s2;
    const x1 = x(Math.min(sWhole, s2));
    const x2 = x(Math.max(sWhole, s2));
    previewArea = `${x1},${y(base)} ${x2},${y(base)} ${x2},${y(base + slopeNum * Math.max(sWhole, s2))} ${x1},${y(base + slopeNum * Math.min(sWhole, s2))}`;
  }

  const gridYs = [0.25, 0.5, 0.75].map((f) => PT + (H - PT - PB) * (1 - f));

  // Simplified mobile chart (Today-reviewed): no horizontal scrolling, no
  // shrunken desktop SVG. At ~288px wide the chart is 160px tall and shows
  // only the rising line, the "You are here" dot and the graduation marker —
  // all labels are 12 units ≈ 12px on screen. Exact price / tokens sold stay
  // in the readable HTML caption below, not in tiny SVG labels.
  const compact = useIsMobile();
  if (compact) {
    const CW = 288;
    const CH = 160;
    const CPL = 10;
    const CPR = 10;
    const CPT = 26;
    const CPB = 18;
    const cx = (s: number) => CPL + ((CW - CPL - CPR) * s) / maxS;
    // Flat curve (slope 0) has no price range — guard the denominator.
    const pRange = Math.max(1, maxP - base);
    const cy = (p: number) => CPT + ((CH - CPT - CPB) * (1 - (p - base) / pRange));
    const dotX = cx(sWhole);
    const dotY = cy(pNow);
    const labelLeft = dotX > CW * 0.7;
    const labelBelow = dotY < CH * 0.6;
    return (
      <div className="chart-wrap">
        <svg viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label="Bonding curve chart: price rises linearly with supply sold">
          <rect x="0" y="0" width={CW} height={CH} fill="#182438" rx="8" />
          {/* graduation marker (Soft Violet, dashed) */}
          <line x1={cx(maxS)} x2={cx(maxS)} y1={CPT} y2={CH - CPB} stroke="#8B7CFF" strokeWidth="2" strokeDasharray="6 4" />
          <text x={CW - CPR - 4} y={CPT - 8} fill="#8B7CFF" fontSize="12" textAnchor="end">{graduationPct}% sold · graduates</text>
          {/* curve line */}
          <line x1={cx(0)} y1={cy(base)} x2={cx(maxS)} y2={cy(maxP)} stroke="#A3E635" strokeWidth="2.5" />
          {/* current position */}
          <circle cx={dotX} cy={dotY} r="6" fill="#A3E635" stroke="#101827" strokeWidth="2" />
          <text
            x={labelLeft ? dotX - 10 : dotX + 10}
            y={labelBelow ? dotY + 16 : dotY - 10}
            fill="#F1F5F9" fontSize="12" fontWeight="600"
            textAnchor={labelLeft ? "end" : "start"}
          >
            You are here
          </text>
        </svg>
        <div className="small muted" style={{ marginTop: 8 }}>
          Current position: {formatTokens(supply)} sold · price {formatSol(pNow)} SOL/token (On-chain).
          {preview && preview.amountBase > 0n && (
            <> Preview ({preview.side}): <strong style={{ color: "var(--text)" }}>Estimated</strong> — not the execution price.</>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bonding curve chart: price rises linearly with supply sold">
        <rect x="0" y="0" width={W} height={H} fill="#182438" rx="8" />
        {gridYs.map((gy, i) => (
          <line key={i} x1={PL} x2={W - PR} y1={gy} y2={gy} stroke="#26354A" strokeWidth="1" />
        ))}
        {/* threshold line (Soft Violet, dashed) */}
        <line x1={x(maxS)} x2={x(maxS)} y1={PT} y2={H - PB} stroke="#8B7CFF" strokeWidth="2" strokeDasharray="6 4" />
        <text x={x(maxS) - 4} y={PT + 12} fill="#8B7CFF" fontSize="11" textAnchor="end">Graduation {formatTokens(threshold)}</text>
        {/* preview area */}
        {previewArea && (
          <polygon points={previewArea} fill={preview!.side === "buy" ? "#A3E635" : "#8290A5"} opacity={preview!.side === "buy" ? 0.18 : 0.25} />
        )}
        {/* curve line */}
        <line x1={x(0)} y1={y(base)} x2={x(maxS)} y2={y(maxP)} stroke="#A3E635" strokeWidth="2.5" />
        {/* current position */}
        <line x1={x(sWhole)} x2={x(sWhole)} y1={y(pNow)} y2={H - PB} stroke="#A3E635" strokeWidth="1.5" strokeDasharray="4 3" opacity="0.8" />
        <circle cx={x(sWhole)} cy={y(pNow)} r="6" fill="#A3E635" stroke="#101827" strokeWidth="2" />
        {previewEnd !== null && previewPrice !== null && (
          <circle cx={x(previewEnd)} cy={y(previewPrice)} r="5" fill="none" stroke="#A3E635" strokeWidth="2" />
        )}
        <text x={PL} y={H - 10} fill="#8290A5" fontSize="11">0</text>
        <text x={x(maxS / 2)} y={H - 10} fill="#8290A5" fontSize="11" textAnchor="middle">{formatTokens(threshold / 2n)} tokens sold</text>
        <text x={x(maxS)} y={H - 10} fill="#8290A5" fontSize="11" textAnchor="end">{formatTokens(threshold)}</text>
        <text x="8" y={y(base)} fill="#8290A5" fontSize="11">{formatSol(basePrice)}</text>
        <text x="8" y={y(maxP)} fill="#8290A5" fontSize="11">{formatSol(BigInt(Math.round(maxP)))}</text>
        <text x="8" y={PT + 10} fill="#8290A5" fontSize="11">SOL / token</text>
      </svg>
      <div className="small muted" style={{ marginTop: 8 }}>
        Current position: {formatTokens(supply)} sold · price {formatSol(pNow)} SOL/token (On-chain).
        {preview && preview.amountBase > 0n && (
          <> Preview ({preview.side}): <strong style={{ color: "var(--text)" }}>Estimated</strong> — not the execution price.</>
        )}
      </div>
    </div>
  );
}
