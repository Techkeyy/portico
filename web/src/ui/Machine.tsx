import { useId } from "react";
import { C, nightness, skyColors, sunAt } from "../sky";

export type ParcelAt = "far" | "near" | "step" | "inside" | "home";
export type MachineProps = {
  /** How many of the three columns stand: Account, USDC line, Money. */
  columns: 0 | 1 | 2 | 3;
  /** Lit means the address exists on Stellar. */
  lamp: boolean;
  parcel: ParcelAt;
  door: "shut" | "open";
  /** Time of day: 0 morning, 1 night. */
  sky: number;
  /** Show the refusal mark: a plain transfer that could not be accepted. */
  refused?: boolean;
  tone?: "normal" | "dim" | "alert";
  /** Spoken description of the picture. */
  label: string;
};

const COLS = [110, 200, 290] as const;
export const COLUMN_NAMES = ["Account", "USDC line", "Money"] as const;

/** The portico. One component for the landing page, /app and /pay. No text inside: labels live in HTML. */
export function Machine(p: MachineProps) {
  const id = useId().replace(/:/g, "");
  const { top, bottom } = skyColors(p.sky);
  const night = nightness(p.sky);
  const sun = sunAt(p.sky);
  return (
    <div className="machine" data-tone={p.tone ?? "normal"} data-parcel={p.parcel} data-door={p.door}>
      <svg viewBox="0 0 560 440" role="img" aria-label={p.label} preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={`sky${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={top} />
            <stop offset="1" stopColor={bottom} />
          </linearGradient>
          <radialGradient id={`glow${id}`}>
            <stop offset="0" stopColor={C.lamp} stopOpacity=".95" />
            <stop offset="1" stopColor={C.lamp} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="560" height="440" fill={`url(#sky${id})`} className="sky-rect" />
        <g className="stars" style={{ opacity: night }} fill={C.marble}>
          {[
            [60, 40, 2.5],
            [150, 90, 2],
            [230, 36, 3],
            [330, 70, 2],
            [410, 28, 2.5],
            [500, 80, 2],
            [520, 150, 2.5],
            [40, 150, 2],
          ].map(([x, y, r]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r={r} />
          ))}
        </g>
        <g className="moon" style={{ opacity: night }}>
          <circle cx="470" cy="104" r="24" fill={C.marble} stroke={C.ink} strokeWidth="4" />
          <circle cx="462" cy="98" r="5" fill={C.stone} />
          <circle cx="478" cy="112" r="3.5" fill={C.stone} />
        </g>
        <g style={{ opacity: sun.visible }} className="sun">
          <circle cx={sun.x} cy={sun.y} r={sun.r} fill={C.lamp} stroke={C.ink} strokeWidth="4" />
        </g>
        <g
          className="clouds"
          style={{ opacity: 1 - night * 0.7 }}
          fill={C.marble}
          stroke={C.ink}
          strokeWidth="3"
          strokeLinejoin="round"
        >
          <path
            className="cloud c1"
            d="M20 120h86a16 16 0 0 0-4-28 22 22 0 0 0-40-6 20 20 0 0 0-42 12 12 12 0 0 0 0 22z"
          />
          <path
            className="cloud c2"
            d="M380 62h70a13 13 0 0 0-3-23 18 18 0 0 0-33-5 16 16 0 0 0-34 10 10 10 0 0 0 0 18z"
          />
        </g>

        <rect x="0" y="372" width="560" height="68" fill={C.stone} stroke={C.ink} strokeWidth="4" />
        <rect x="70" y="202" width="420" height="128" fill={C.stone} stroke={C.ink} strokeWidth="4" />

        <path d="M356 330V262a44 44 0 0 1 88 0V330z" fill={C.ink} stroke={C.ink} strokeWidth="4" />
        <path
          className="door-glow"
          d="M358 328V262a42 42 0 0 1 84 0V328z"
          fill={C.lamp}
          opacity={p.door === "open" ? 0.9 : 0}
        />
        <path className="leaf" d="M356 330V262a44 44 0 0 1 88 0V330z" fill={C.terra} stroke={C.ink} strokeWidth="4" />
        <circle className="knob" cx="430" cy="300" r="4" fill={C.ink} />

        <polygon points="44,178 516,178 280,56" fill={C.terra} stroke={C.ink} strokeWidth="4" strokeLinejoin="round" />
        <polygon points="96,170 464,170 280,86" fill={C.stone} stroke={C.ink} strokeWidth="3" strokeLinejoin="round" />
        <rect x="44" y="178" width="472" height="24" fill={C.marble} stroke={C.ink} strokeWidth="4" />

        <g className="lamp" data-lit={p.lamp}>
          <polygon className="cone" points="400,216 336,330 464,330" fill={C.lamp} />
          <circle className="halo" cx="400" cy="212" r="34" fill={`url(#glow${id})`} />
          <path d="M400 202v6" stroke={C.ink} strokeWidth="4" />
          <circle className="bulb" cx="400" cy="214" r="9" stroke={C.ink} strokeWidth="4" />
        </g>

        {COLS.map((cx, i) => {
          const up = i < p.columns;
          return (
            <g key={cx} className="col" data-up={up}>
              <rect
                className="ghost"
                x={cx - 17}
                y="216"
                width="34"
                height="100"
                fill="none"
                stroke={C.ink}
                strokeWidth="3"
                strokeDasharray="7 6"
              />
              <rect
                className="ghost"
                x={cx - 26}
                y="204"
                width="52"
                height="12"
                fill="none"
                stroke={C.ink}
                strokeWidth="3"
                strokeDasharray="7 6"
              />
              <g className="shaft">
                <rect x={cx - 17} y="214" width="34" height="104" fill={C.marble} stroke={C.ink} strokeWidth="4" />
                <path d={`M${cx - 6} 220v92M${cx + 6} 220v92`} stroke={C.ink} strokeWidth="2.5" opacity=".4" />
              </g>
              <rect
                className="cap"
                x={cx - 27}
                y="202"
                width="54"
                height="14"
                fill={C.marble}
                stroke={C.ink}
                strokeWidth="4"
              />
              <rect x={cx - 27} y="316" width="54" height="14" fill={C.stone} stroke={C.ink} strokeWidth="4" />
            </g>
          );
        })}

        <rect x="40" y="330" width="480" height="14" fill={C.marble} stroke={C.ink} strokeWidth="4" />
        <rect x="28" y="344" width="504" height="14" fill={C.stone} stroke={C.ink} strokeWidth="4" />
        <rect x="16" y="358" width="528" height="14" fill={C.marble} stroke={C.ink} strokeWidth="4" />

        <g className="parcel" data-at={p.parcel}>
          <rect width="56" height="44" rx="4" fill={C.usdc} stroke={C.ink} strokeWidth="4" />
          <rect x="22" y="0" width="12" height="44" fill={C.marble} stroke={C.ink} strokeWidth="3" />
          <circle cx="28" cy="22" r="8" fill={C.marble} stroke={C.ink} strokeWidth="3" />
        </g>
        <g className="refused" data-on={p.refused ? "yes" : "no"} stroke={C.ink} strokeWidth="4" strokeLinecap="round">
          <circle cx="400" cy="262" r="20" fill={C.terra} />
          <path d="M392 254l16 16M408 254l-16 16" />
        </g>
      </svg>
    </div>
  );
}
