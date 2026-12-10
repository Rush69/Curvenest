import { avatarColorFor, initialsFor } from "../lib/store";

/** "The Curved Nest" — two arcs forming a C / nest. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-label="CurveNest logo" role="img">
      <rect width="36" height="36" rx="9" fill="#A3E635" />
      <path d="M25 10.5 A 9.5 9.5 0 1 0 25 25.5" fill="none" stroke="#101827" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M27.5 14 A 6 6 0 1 0 27.5 22" fill="none" stroke="#101827" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
    </svg>
  );
}

export function TokenAvatar({ name, symbol, size = "md" }: { name: string; symbol: string; size?: "sm" | "md" | "lg" }) {
  const color = avatarColorFor(symbol || name);
  return (
    <div className={`avatar ${size === "sm" ? "sm" : size === "lg" ? "lg" : ""}`} style={{ background: color }} aria-hidden>
      {initialsFor(name, symbol)}
    </div>
  );
}
