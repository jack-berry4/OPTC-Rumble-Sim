/**
 * How deep the team generator searches (user 2026-12-12: "not much control in how long or how in depth the searching
 * is gonna be besides some random numbers. it shouldn't be vague tho and should still be customizable"): a few named
 * depths, each a set of plain numbers (shown, and editable as "Custom"), with what a round costs.
 *
 * The numbers (src/engine/generator.ts `race` and the kicks):
 * - step: battles each team plays in a round's first step;
 * - grow: battles are multiplied by this each step;
 * - keep: at most this % of the teams go on after each step (teams clearly behind the leader drop out sooner, teams at
 *   the target stay);
 * - max: the most battles per team in a round;
 * - final: battles of the final check (more than ~500 hardly changes a win rate: ±2.2 points at 500 battles, ±1.6 at
 *   1,000, measured 2026-12-12; slightly different builds move it far more);
 * - patience: rounds of bigger changes in a row that find nothing better before the search ends (Infinity: until
 *   stopped); kicks: the most such rounds;
 * - maxRuns: the most battles a team ever plays against one setup, over every search (user 2026-12-12: paired with
 *   the depth); past it the result is reused and the time goes to new teams.
 */
export type DepthId = "quick" | "normal" | "deep" | "until" | "custom";

export interface Depth { step: number; grow: number; keep: number; max: number; final: number; patience: number; kicks: number; maxRuns: number }

// Tuned by lab run 6 (2026-12-21, docs/LAB_RUNS_PLAN.md): 720 searches on real defenses, every team found replayed on fresh
// battles. At the end every step/grow/keep setting was within ~1 point; keeping 25% matched 33% with 14-37% fewer battles;
// a first step of 16 is 3-10 points ahead after 10,000 battles (Quick); a first step of 36 (the old Thorough) was behind
// early and never better, so Thorough gets its depth from more battles per team, a longer check and more patience.
export const DEPTHS: Record<Exclude<DepthId, "custom">, Depth & { label: string; hint: string }> = {
  quick: { label: "Quick", hint: "The first good team, then stop", step: 16, grow: 3, keep: 33, max: 300, final: 300, patience: 0, kicks: 0, maxRuns: 1500 },
  normal: { label: "Normal", hint: "Keeps going while it finds better teams", step: 24, grow: 3, keep: 25, max: 500, final: 500, patience: 2, kicks: 12, maxRuns: 5000 },
  deep: { label: "Thorough", hint: "More battles per team, a longer final check, tries longer", step: 24, grow: 3, keep: 25, max: 800, final: 1000, patience: 5, kicks: 40, maxRuns: 10000 },
  until: { label: "Until I stop", hint: "Normal, but never stops by itself", step: 24, grow: 3, keep: 25, max: 500, final: 500, patience: Infinity, kicks: Infinity, maxRuns: 20000 },
};

/** The older "Keep improving" setting's values, as depths. */
export const FROM_EFFORT: Record<string, DepthId> = { quick: "quick", more: "normal", until: "until" };

/** A depth's numbers kept in sensible bounds. */
export function clampDepth(d: Partial<Depth>, base: Depth = DEPTHS.normal): Depth {
  const n = (v: unknown, lo: number, hi: number, dflt: number) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : x === Infinity && hi === Infinity ? Infinity : dflt; };
  const step = Math.round(n(d.step, 6, 500, base.step));
  return {
    step,
    grow: n(d.grow, 1.5, 10, base.grow),
    keep: Math.round(n(d.keep, 5, 90, base.keep)),
    max: Math.round(n(d.max, step, 5000, base.max)),
    final: Math.round(n(d.final, 50, 5000, base.final)),
    patience: d.patience === Infinity ? Infinity : Math.round(n(d.patience, 0, 1000, base.patience)),
    kicks: d.kicks === Infinity ? Infinity : Math.round(n(d.kicks, 0, 1000, base.kicks)),
    maxRuns: Math.round(n(d.maxRuns, 100, 1_000_000, base.maxRuns)),
  };
}

/**
 * Battles one round costs with `teams` changes to try (a single-change round has ~250): every team plays `step`, the
 * kept share plays `grow` times as many, ... (at most `max` each, down to 3 teams). Teams clearly behind drop out
 * sooner in a real round, so it's an upper estimate.
 */
export function roundBattles(d: Depth, teams = 250): number {
  let left = teams, n = Math.min(d.step, d.max), total = 0;
  for (;;) {
    total += left * n;
    if (left <= 3 || n >= d.max) return total;
    left = Math.max(3, Math.ceil((left * d.keep) / 100));
    n = Math.min(d.max, Math.ceil(n * d.grow));
  }
}

const num = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1));

/** What a depth does, in a sentence or two. */
export function describeDepth(d: Depth, assault = false): string {
  const after = d.kicks === 0 || d.patience === 0
    ? "Then it stops."
    : d.patience === Infinity && d.kicks === Infinity
      ? "Then it keeps trying bigger changes until you stop it."
      : `Then it tries bigger changes until ${d.patience === Infinity ? "you stop it" : `${d.patience} round${d.patience === 1 ? "" : "s"} in a row find nothing better`}${d.kicks === Infinity ? "" : ` (at most ${num(d.kicks)} rounds)`}.`;
  return `Each round, every team plays ${num(d.step)} battles; the best ${d.keep}% go on with ${num(d.grow)}× as many, up to ${num(d.max)} each (teams clearly behind drop out sooner, teams at your target stay). The best teams then play ${num(d.final)} battles${assault ? "" : ` (±${Math.round(196 * Math.sqrt(0.25 / d.final))} points of win rate at most)`}. ${after}`;
}

/** "about 40 s" / "about 3 min" for this many battles at this speed (battles per second). */
export function timeFor(battles: number, speed?: number): string | undefined {
  if (!speed || speed <= 0) return undefined;
  const s = battles / speed;
  return s < 90 ? `about ${Math.max(1, Math.round(s))} s` : s < 5400 ? `about ${Math.round(s / 60)} min` : `about ${(s / 3600).toFixed(1)} h`;
}
