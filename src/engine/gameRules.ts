/**
 * The regular Pirate Rumble rules from the game's data (public/game/rumble-rules.json, scripts/db/assault.py): every
 * stage of every Rumble event with its dates and rules. The app uses the stage in effect today by default
 * (user, 2026-11-22), and any stage's rules can be loaded as a set.
 *
 * Game rule data -> GlobalRule: RuleEffect::Attack / Defense / Health / Speed / Restoration / SkillSpeed values are
 * levels times the game's per-level amounts (ATK 75, DEF 25, HP 250, SPD 5, RCV 50, Special CT 3 %); targets are types
 * (`trademarks`), classes (`character_types`) or tags (`character_tags`). A tag's "damage dealt x1.2 / taken -20%" pair
 * is one "both" rule. The last-30-s pair (Special CT +30, DEF -150) is the app's built-in game rule.
 */
import { gameRule, type GlobalRule } from "./rules";
import { fetchJson } from "../data/fetchData";

export interface GameStage { id: number; arena: number; title: string; kind: string; num: number; start: number; end: number; text: string; rules: GameRule[] }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GameRule = Record<string, any>;
export interface RumbleRulesFile { tags: Record<string, string | null>; stages: GameStage[] }

let cache: Promise<RumbleRulesFile> | undefined;
export const loadRumbleRules = (): Promise<RumbleRulesFile> =>
  (cache ??= fetchJson<RumbleRulesFile>("game/rumble-rules.json"));

const COLOR_IDS: Record<number, string> = { 1: "STR", 2: "DEX", 3: "QCK", 4: "PSY", 5: "INT" };
const CLASS_IDS: Record<number, string> = { 1: "Fighter", 2: "Slasher", 3: "Striker", 4: "Shooter", 5: "Free Spirit", 6: "Driven", 7: "Cerebral", 8: "Powerhouse" };
const STAT: Record<string, [string, number]> = {
  Attack: ["ATK", 75], Defense: ["DEF", 25], Health: ["HP", 250], Speed: ["SPD", 5], Restoration: ["RCV", 50], SkillSpeed: ["Special CT", 3],
};

/**
 * Stage times: the game data's own times (12:00 JST = 03:00 UTC; the end is 1 s before the next start), confirmed by
 * the user 2026-11-30. A stage runs from its start up to, not including, its end + 1 s (= the next stage's start).
 */
export const stageStart = (s: GameStage) => s.start;
/** The moment the stage is over (= the next stage's start); seconds. */
export const stageEnd = (s: GameStage) => s.end + 1;

/**
 * The stages as the app lists them: an Exhibition and its Final with the same rules (and the same dates) are one
 * entry, "Exhibition & Final"; if their rules ever differ they stay separate.
 */
export function listStages(file: RumbleRulesFile): GameStage[] {
  const out: GameStage[] = [];
  const same = (a: GameStage, b: GameStage) => a.arena === b.arena && a.start === b.start && a.end === b.end && JSON.stringify(a.rules) === JSON.stringify(b.rules);
  for (const s of file.stages) {
    const ex = s.kind === "Final" ? out.find((o) => o.kind === "Exhibition" && same(o, s)) : undefined;
    if (ex) { ex.kind = "Exhibition & Final"; continue; }
    out.push({ ...s });
  }
  return out;
}

/** The stage in effect at a time (seconds), else the latest that started before it. */
export function stageAt(file: RumbleRulesFile, t = Date.now() / 1000): GameStage | undefined {
  const all = listStages(file);
  const newest = (a: GameStage, b: GameStage) => stageStart(b) - stageStart(a) || b.id - a.id;
  const now = all.filter((s) => stageStart(s) <= t && t < stageEnd(s));
  if (now.length) return now.sort(newest)[0];
  return all.filter((s) => stageStart(s) <= t).sort(newest)[0];
}

/** "Nov 25 – Dec 3, 2026": the dates in the viewer's own time zone (or `timeZone`); the change is at 12:00 JST
 *  (03:00 UTC), e.g. the evening before in America. The year shows on both ends only across New Year. */
export function stageDates(s: GameStage, timeZone?: string): string {
  const a = new Date(stageStart(s) * 1000), b = new Date(stageEnd(s) * 1000);
  const md = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
  const y = (d: Date) => d.toLocaleDateString("en-US", { year: "numeric", timeZone });
  return y(a) === y(b) ? `${md(a)} – ${md(b)}, ${y(b)}` : `${md(a)}, ${y(a)} – ${md(b)}, ${y(b)}`;
}

/** When stages change, in the viewer's time ("7:00 PM"; `timeZone` for tests). */
export const stageChangeTime = (timeZone?: string) =>
  new Date(Date.UTC(2026, 0, 1, 3)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });

export const stageLabel = (s: GameStage, timeZone?: string) =>
  `${s.title} · ${s.kind}${s.kind === "Qualifying" ? ` ${s.num}` : ""} (${stageDates(s, timeZone)})`;

/** A stage's rules as the app's global rules (`notes`: parts that couldn't be read). */
export function stageRules(file: RumbleRulesFile, st: GameStage): { rules: GlobalRule[]; notes: string[] } {
  const rules: GlobalRule[] = [], notes: string[] = [];
  // the last-30-s parts: the built-in rule when they are exactly its pair, else ordinary timed rules
  const last30: GlobalRule[] = [];
  const targets = (t: GameRule | undefined): GlobalRule["target"][] => {
    if (!t) return [{ by: "all", value: "" }];
    const out: GlobalRule["target"][] = [];
    for (const c of (t.trademarks as number[] | undefined) ?? []) out.push({ by: "color", value: COLOR_IDS[c] ?? String(c) });
    for (const c of (t.character_types as number[] | undefined) ?? []) out.push({ by: "class", value: CLASS_IDS[c] ?? String(c) });
    const tags = ((t.character_tags as number[] | undefined) ?? []).map((x) => file.tags[String(x)]).filter((x): x is string => !!x);
    if (tags.length) out.push({ by: "tag", value: tags[0]!, ...(tags.length > 1 ? { also: tags.slice(1) } : {}) });
    return out.length ? out : [{ by: "all", value: "" }];
  };
  const tagPct: Map<string, { dealt?: number; taken?: number; target: GlobalRule["target"] }> = new Map();
  for (const d of st.rules) {
    const name = String(d.effect?.name ?? "");
    const tr = d.trigger ?? {};
    const lastSeconds = tr.type === 2 && tr.value_less_than_or_equal_to != null ? Number(tr.value_less_than_or_equal_to) : undefined;
    if (tr.type !== 0 && lastSeconds === undefined) { notes.push(`rule with trigger ${JSON.stringify(tr)}`); continue; }
    const stat = STAT[name.replace("RuleEffect::", "").replace("ArenaEffect::", "")];
    if (stat) {
      const level = Math.round(Number(d.effect.value) / stat[1]);
      const list = lastSeconds === 30 ? last30 : rules;
      for (const target of targets(d.target)) list.push({ enabled: true, side: "both", target, effect: { kind: "buff", attr: stat[0], level }, ...(lastSeconds !== undefined ? { lastSeconds } : {}) });
      continue;
    }
    if (name === "RuleEffect::Ability") {
      const e = d.ability?.data_json?.data?.[0]?.effect ?? {};
      const an = String(e.name ?? "");
      for (const target of targets(d.target)) {
        const key = JSON.stringify(target);
        const cur = tagPct.get(key) ?? { target };
        if (an.endsWith("DamageEnhancement")) cur.dealt = Math.round((Number(e.coefficient) - 1) * 100);
        else if (an.endsWith("DamageReduction")) cur.taken = Math.round(Number(e.coefficient) * 100);
        else { notes.push(`rule ability ${an}`); continue; }
        tagPct.set(key, cur);
      }
      continue;
    }
    notes.push(`rule ${name}`);
  }
  for (const { dealt, taken, target } of tagPct.values()) {
    if (dealt !== undefined && dealt === taken) rules.push({ enabled: true, side: "both", target, effect: { kind: "both", percent: dealt } });
    else {
      if (dealt) rules.push({ enabled: true, side: "both", target, effect: { kind: "damage", percent: dealt } });
      if (taken) rules.push({ enabled: true, side: "both", target, effect: { kind: "taken", percent: -taken } });
    }
  }
  const builtIn = last30.length === 2 && last30.every((r) => r.target.by === "all" && r.effect.kind === "buff")
    && last30.some((r) => r.effect.kind === "buff" && r.effect.attr === "Special CT" && r.effect.level === 10)
    && last30.some((r) => r.effect.kind === "buff" && r.effect.attr === "DEF" && r.effect.level === -6);
  if (builtIn) rules.push(gameRule("last30"));
  else rules.push(...last30);
  return { rules: rules.map((r) => ({ ...r, source: `stage:${st.id}` })), notes };
}
