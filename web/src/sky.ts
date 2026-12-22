// Time of day is the claim window: morning when money arrives, dusk near the deadline, night when it can go back.
export const C = {
  sky: "#9CCBF3",
  dusk: "#F3A683",
  night: "#18234A",
  marble: "#F5F3EC",
  stone: "#DDD9CC",
  ink: "#111A33",
  muted: "#46506B",
  terra: "#E8532B",
  terraText: "#A93413",
  lamp: "#FFD45E",
  usdc: "#2456D6",
} as const;

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (v: number[]) => "#" + v.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
const mix = (a: string, b: string, t: number) => {
  const x = hex(a);
  const y = hex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export const smooth = (a: number, b: number, n: number) => {
  const t = clamp((n - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** t: 0 is the morning the money arrives, about 0.6 is dusk, 1 is night and the money can go back. */
export function skyColors(t: number): { top: string; bottom: string } {
  const k = clamp(t);
  const dusk = mix(C.sky, C.dusk, smooth(0.2, 0.62, k));
  const top = mix(dusk, C.night, smooth(0.62, 0.95, k));
  const bottomDay = mix("#D4E9F9", "#FBD5BC", smooth(0.2, 0.62, k));
  const bottom = mix(bottomDay, "#34437E", smooth(0.62, 0.95, k));
  return { top, bottom };
}

export const nightness = (t: number) => smooth(0.62, 0.95, t);

/** Position of the sun on its arc inside a 560 by 440 picture. */
export function sunAt(t: number): { x: number; y: number; r: number; visible: number } {
  const p = clamp(t / 0.86);
  const x = 60 + 440 * p; // clear of the roof all the way across
  const y = 130 - 100 * Math.sin(Math.PI * p);
  return { x, y, r: 26, visible: 1 - smooth(0.78, 0.9, t) };
}

/** How the sky is described to people who cannot see it. */
export function skyWord(t: number): string {
  if (t >= 0.95) return "night";
  if (t >= 0.62) return "dusk";
  if (t >= 0.35) return "afternoon";
  return "morning";
}

/**
 * The sky for a real payment. The chain gives a deadline but not the start of the window, so the sky
 * counts the last two days: more than two days left is morning, and it moves to night at the deadline.
 */
export function skyForRemaining(remainingSec: number | null): number {
  if (remainingSec === null) return 0.1;
  if (remainingSec <= 0) return 1;
  const two = 2 * 86400;
  if (remainingSec >= two) return 0.12;
  return 0.12 + (1 - remainingSec / two) * 0.76;
}
