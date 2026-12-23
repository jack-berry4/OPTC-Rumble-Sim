/** A team's stability check (src/engine/genStable.ts): moved out of generator.ts so the Battle tab can use it alone. */
/**
 * A team played with slightly changed builds (src/engine/genStable.ts): its fitness in each changed setup (`fits`, the
 * same battles for each), against its own (`base`). Win rate: 0-1; Assault Rumble: the average score.
 */
export interface Stability {
  /** Battles per changed setup. */
  n: number;
  base: number;
  fits: number[];
  worst: number;
  /** The middle result. */
  typical: number;
  best: number;
  /** The result falls a lot in at least one changed setup (see `stabilityOf`). */
  unstable: boolean;
}

/**
 * How far a team's result may fall with changed builds before it counts as unstable: 8 points of win rate, or 8% of
 * an Assault score.
 */
export const UNSTABLE_DROP = 0.08;

/** The spread of a stability check (see Stability); `score`: an Assault score, not a win rate. */
export function stabilityOf(base: number, fits: number[], n: number, score = false): Stability {
  const s = [...fits].sort((a, b) => a - b);
  const worst = s[0] ?? base, best = s.at(-1) ?? base;
  const typical = s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : base;
  const allowed = score ? UNSTABLE_DROP * Math.abs(base) : UNSTABLE_DROP;
  return { n, base, fits, worst, typical, best, unstable: base - worst > allowed };
}
