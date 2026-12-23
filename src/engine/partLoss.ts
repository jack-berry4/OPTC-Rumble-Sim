/**
 * What each part of a unit's build is worth (lab run 3, docs/LAB_RUNS_PLAN.md): on the meta run's 40 most-played teams
 * of each side, every unit that plays a place there was measured at MAX and with one part missing, 3,000 battles each
 * on the same seeds. part-loss.json (scripts/meta/exportParts.ts) has the points of win rate the team loses, per side
 * and unit; a negative number means the team did better without it. Those were checked by replaying them: a close
 * matchup flipping, not a build worth picking, so the app never recommends a weaker build from them.
 */
import type { UnitRecord } from "../data/schema";
import { META } from "./meta";
import { withDefaults } from "./stats";
import type { TeamConfig } from "./types";
import lossFile from "./part-loss.json";

/** The measured versions, in part-loss.json's order (the labels of scripts/meta/builds.ts). */
export const PART_LABELS = ["no key", "LLB 3", "LLB 0", "special -1", "special -3", "no LB expansion", "potentials 1", "no cotton candy"] as const;
export interface PartLossFile { parts: string[]; atk: Record<string, (number | null)[]>; def: Record<string, (number | null)[]> }
const FILE = lossFile as PartLossFile;

/** Points lost without the Rumble key, without LLB (level 99), with the special 3 levels lower, without the Limit Break expansion, with potentials at 1, without cotton candy. */
export interface PartLoss { key?: number; llb?: number; special?: number; lb?: number; potentials?: number; cc?: number }
export type LossPart = keyof PartLoss;
export const LOSS_NAME: Record<LossPart, string> = { key: "Rumble key", llb: "LLB", special: "special level", lb: "Limit Break expansion", potentials: "potentials", cc: "cotton candy" };

/** A twin's id -> the id the run used. */
const lead = new Map(Object.entries(META.twins ?? {}).flatMap(([id, others]) => others.map((o) => [o, Number(id)] as const)));

/** A unit's losses on a side (undefined: not measured there). */
export function partLoss(side: "atk" | "def", id: number): PartLoss | undefined {
  const v = FILE[side][String(id)] ?? FILE[side][String(lead.get(id))];
  if (!v) return undefined;
  const at = (l: (typeof PART_LABELS)[number]) => v[PART_LABELS.indexOf(l)] ?? undefined;
  return { key: at("no key"), llb: at("LLB 0"), special: at("special -3"), lb: at("no LB expansion"), potentials: at("potentials 1"), cc: at("no cotton candy") };
}

export interface TeamNeed { id: number; part: LossPart; loss: number }

/**
 * The parts a team's result depends on most: of what its units have now (Rumble key on, LLB levels, the special at its
 * top level), the ones worth at least `min` points, biggest first. Only the parts that differ a lot between players;
 * a bench unit counts as measured (in its place on the run's teams).
 */
export function teamNeeds(db: { byId: Map<number, UnitRecord> }, team: TeamConfig, side: "atk" | "def", limit = 4, min = 4): TeamNeed[] {
  const out: TeamNeed[] = [];
  for (const m of team.members) {
    const rec = m && db.byId.get(m.unitId);
    if (!m || !rec || m.boss || m.exact || m.displayed || m.illegal) continue;
    const loss = partLoss(side, m.unitId);
    if (!loss) continue;
    const d = withDefaults(rec, m, team.maxCc);
    // (a unit whose full record isn't loaded yet has no specials here: the usual 10 levels then)
    const top = rec.kit?.specials?.length || 10;
    const has: [LossPart, boolean][] = [["key", d.rumbleKey], ["llb", d.level > 120], ["special", top > 1 && Math.round(m.specialLevel ?? top) >= top]];
    for (const [part, on] of has) if (on && (loss[part] ?? 0) >= min) out.push({ id: m.unitId, part, loss: loss[part]! });
  }
  return out.sort((a, b) => b.loss - a.loss || a.id - b.id).slice(0, limit);
}

/** The units a part matters most for on a side, biggest first. */
export function partLeaders(side: "atk" | "def", part: LossPart, limit = 3): { id: number; loss: number }[] {
  return Object.keys(FILE[side]).map((k) => ({ id: Number(k), loss: partLoss(side, Number(k))?.[part] ?? 0 })).filter((x) => x.loss >= 1).sort((a, b) => b.loss - a.loss || a.id - b.id).slice(0, limit);
}
