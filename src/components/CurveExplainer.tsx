import { useIsMobile } from "../lib/useIsMobile";

/**
 * Bonding-curve explainer (static, schematic) for the How it works page.
 * Follows Today's reviewed design: one small chart, X "Tokens sold on curve",
 * Y "Price per token", straight line bottom-left to top-right, a "You are here"
 * dot, a dashed marker at the right labelled "80% sold · graduates".
 * Price axis is deliberately unnumbered; the post-graduation pool is NOT drawn
 * as a continuation of the line — it appears only as a next-step label below.
 * The lamport formula stays out of this diagram (it lives in the detail line
 * under the chart, for the curious).
 */
export function CurveExplainer() {
  const W = 640;
  const H = 260;
  const PL = 56;
  const PR = 16;
  const PT = 18;
  const PB = 34;
  const x0 = PL;
  const x1 = W - PR;
  const yBottom = H - PB;
  const yTop = PT;
  // Illustrative "You are here" position, ~40% along the line.
  const t = 0.4;
  const dotX = x0 + t * (x1 - x0);
  const dotY = yBottom + t * (yTop - yBottom);

  // Simplified mobile version (Today-reviewed): same idea as the live chart's
  // compact variant — 288×160, only the line, the dot and the graduation
  // marker. Axis titles stay (this is a teaching diagram), at 12 units ≈
  // 12px on screen; no tick numbers anywhere.
  const compact = useIsMobile();
  if (compact) {
    const CW = 288;
    const CH = 160;
    const CPL = 26;
    const CPR = 10;
    const CPT = 26;
    const CPB = 24;
    const cx0 = CPL;
    const cx1 = CW - CPR;
    const cyBottom = CH - CPB;
    const cyTop = CPT;
    const cDotX = cx0 + t * (cx1 - cx0);
    const cDotY = cyBottom + t * (cyTop - cyBottom);
    return (
      <div className="chart-wrap">
        <svg viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label="Bonding curve explainer: price rises in a straight line as more tokens are sold, until 80 percent sold and the token graduates">
          <rect x="0" y="0" width={CW} height={CH} fill="#182438" rx="8" />
          <line x1={cx1} x2={cx1} y1={cyTop} y2={cyBottom} stroke="#8B7CFF" strokeWidth="2" strokeDasharray="6 4" />
          <text x={cx1 - 4} y={cyTop - 8} fill="#8B7CFF" fontSize="12" textAnchor="end">80% sold · graduates</text>
          <line x1={cx0} y1={cyBottom} x2={cx1} y2={cyTop} stroke="#A3E635" strokeWidth="2.5" />
          <circle cx={cDotX} cy={cDotY} r="6" fill="#A3E635" stroke="#101827" strokeWidth="2" />
          <text x={cDotX + 10} y={cDotY + 16} fill="#F1F5F9" fontSize="12" fontWeight="600">You are here</text>
          <text x={(cx0 + cx1) / 2} y={CH - 6} fill="#8290A5" fontSize="12" textAnchor="middle">Tokens sold on curve</text>
          <text x="11" y={(cyTop + cyBottom) / 2} fill="#8290A5" fontSize="12" textAnchor="middle" transform={`rotate(-90 11 ${(cyTop + cyBottom) / 2})`}>Price per token</text>
        </svg>
        <div className="small muted" style={{ marginTop: 8 }}>
          Next step: <strong style={{ color: "var(--text)" }}>Liquidity pool</strong> — pricing works differently there.
        </div>
      </div>
    );
  }

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bonding curve explainer: price rises in a straight line as more tokens are sold, until 80 percent sold and the token graduates">
        <rect x="0" y="0" width={W} height={H} fill="#182438" rx="8" />
        {/* axes */}
        <line x1={x0} x2={x1} y1={yBottom} y2={yBottom} stroke="#26354A" strokeWidth="1" />
        <line x1={x0} x2={x0} y1={yTop} y2={yBottom} stroke="#26354A" strokeWidth="1" />
        {/* graduation marker (Soft Violet, dashed) at the right end of the line */}
        <line x1={x1} x2={x1} y1={yTop} y2={yBottom} stroke="#8B7CFF" strokeWidth="2" strokeDasharray="6 4" />
        <text x={x1 - 4} y={yTop + 12} fill="#8B7CFF" fontSize="11" textAnchor="end">80% sold · graduates</text>
        {/* curve line: straight, bottom-left to top-right */}
        <line x1={x0} y1={yBottom} x2={x1} y2={yTop} stroke="#A3E635" strokeWidth="2.5" />
        {/* "You are here" dot */}
        <circle cx={dotX} cy={dotY} r="6" fill="#A3E635" stroke="#101827" strokeWidth="2" />
        <text x={dotX + 10} y={dotY - 10} fill="#F1F5F9" fontSize="12" fontWeight="600">You are here</text>
        {/* axis labels (no numbers on the price axis) */}
        <text x={(x0 + x1) / 2} y={H - 10} fill="#8290A5" fontSize="11" textAnchor="middle">Tokens sold on curve</text>
        <text x="14" y={(yTop + yBottom) / 2} fill="#8290A5" fontSize="11" textAnchor="middle" transform={`rotate(-90 14 ${(yTop + yBottom) / 2})`}>Price per token</text>
      </svg>
      <div className="small muted" style={{ marginTop: 8 }}>
        Next step: <strong style={{ color: "var(--text)" }}>Liquidity pool</strong> — pricing works differently there.
      </div>
    </div>
  );
}
