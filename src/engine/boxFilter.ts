/**
 * My Boxes: the box's units as rows that can be filtered and sorted (rarity, type, class, Limit Break, level, LLB,
 * potentials, cotton candy, special / ability levels, Rumble key...). Pure functions; the page is src/ui/BoxMassEdit.tsx.
 */
import type { Color, UnitClass, UnitRecord } from "../data/schema";
import type { Cc } from "./stats";
import { canLimitBreak, hasLbExpansion, keyAllowedAt, keyTierOf, lbMaxNodes, llbLevelOf, withDefaults } from "./stats";
import type { MemberConfig } from "./types";

type Db = { byId: Map<number, UnitRecord>; hasDetail(id: number): boolean };

/** The numbers a unit can be filtered and sorted by. */
export const NUM_KEYS = ["stars", "level", "llb", "lbNodes", "potentials", "sockets", "cc", "special", "ability", "mainSpecial", "cost", "id", "known"] as const;
export type NumKey = (typeof NUM_KEYS)[number];
export const NUM_LABELS: Record<NumKey, string> = {
  stars: "Rarity", level: "Level", llb: "LLB", lbNodes: "Limit Break nodes", potentials: "Potential levels", sockets: "Socket levels",
  cc: "Cotton candy", special: "Special level", ability: "Ability level", mainSpecial: "Main special level", cost: "Cost", id: "Number", known: "Confirmed parts",
};
/** Short names for the line under a unit. */
const NUM_SHORT: Record<NumKey, string> = {
  stars: "", level: "Lv", llb: "LLB", lbNodes: "LB", potentials: "Pot", sockets: "Sock", cc: "CC", special: "Sp", ability: "Ab", mainSpecial: "Main", cost: "Cost", id: "", known: "Conf",
};
/** The numbers that need the unit's full record (kit, Limit Break) to be worked out. */
export const DETAIL_KEYS: NumKey[] = ["lbNodes", "potentials", "sockets", "cc", "special", "ability", "mainSpecial"];

export type SortKey = NumKey | "name" | "order";

/** Limit Break state: none, white max (everything before the key lock), yellow max (all, with the LB key), or in between. */
export type LbState = "na" | "none" | "partial" | "white" | "yellow";
export const LB_LABELS: Record<LbState, string> = { na: "can't be limit broken", none: "none", partial: "partly", white: "white max", yellow: "yellow max (key)" };

export interface BoxRow {
  /** Position in the box. */
  index: number;
  m: MemberConfig;
  rec?: UnitRecord;
  /** The unit's full record is loaded (the numbers that need it are filled in). */
  detail: boolean;
  num: Record<NumKey, number | undefined>;
  lb: LbState | undefined;
  /** Rumble key given. */
  key: boolean;
  /** The game gives this unit a key at all (needs the full record). */
  keyTier: boolean | undefined;
  /** ...and its level is high enough for it. */
  keyOk: boolean | undefined;
  /** At its max level (for its LLB). */
  maxed: boolean | undefined;
}

/** Rarity as a number: "5" 5, "5+" 5.5, "6+" 6.5. */
export const starsRank = (s: string | number | undefined) => {
  const t = String(s ?? "");
  const n = parseFloat(t);
  return Number.isFinite(n) ? n + (t.includes("+") ? 0.5 : 0) : 0;
};

export function lbStateOf(rec: UnitRecord, nodes: number): LbState {
  if (!rec.lb || !canLimitBreak(rec)) return "na";
  if (nodes <= 0) return "none";
  if (hasLbExpansion(rec) && nodes >= rec.lb.steps.length) return "yellow";
  return nodes >= lbMaxNodes(rec, false) ? "white" : "partial";
}

export function boxRow(db: Db, m: MemberConfig, index: number, maxCc?: Cc): BoxRow {
  const rec = db.byId.get(m.unitId);
  const detail = !!rec && db.hasDetail(m.unitId);
  const num = Object.fromEntries(NUM_KEYS.map((k) => [k, undefined])) as BoxRow["num"];
  num.id = m.unitId;
  num.known = m.known?.length ?? 0;
  if (rec) {
    num.stars = starsRank(rec.stars);
    num.cost = rec.cost;
    num.level = m.level ?? rec.maxLevel;
    num.llb = llbLevelOf(m);
  }
  const row: BoxRow = { index, m, ...(rec ? { rec } : {}), detail, num, lb: undefined, key: !!m.rumbleKey, keyTier: undefined, keyOk: undefined, maxed: undefined };
  if (!rec || !detail) return row;
  const d = withDefaults(rec, m, maxCc);
  num.level = d.level;
  num.llb = d.llbLevel;
  num.lbNodes = d.lbNodes;
  num.potentials = d.potentials;
  num.sockets = d.sockets;
  num.cc = d.cc.hp + d.cc.atk + d.cc.rcv;
  num.special = d.specialLevel;
  num.ability = d.abilityLevel;
  num.mainSpecial = Math.min(Math.max(1, m.mainSpecialLevel ?? rec.specialLevels ?? 1), Math.max(1, rec.specialLevels ?? 1));
  row.lb = lbStateOf(rec, d.lbNodes);
  row.key = d.rumbleKey;
  row.keyTier = !!keyTierOf(rec, d.illegal);
  row.keyOk = keyAllowedAt(rec, d.level, d.illegal);
  row.maxed = d.level >= d.maxLevel;
  return row;
}

export const boxRows = (db: Db, box: MemberConfig[], maxCc?: Cc): BoxRow[] => box.map((m, i) => boxRow(db, m, i, maxCc));

export type Range = [number | undefined, number | undefined];
export interface BoxFilter {
  text: string;
  /** Rarity as the database writes it ("5", "5+", "6", "6+"...); empty = any. */
  stars: string[];
  /** Types; "dual" = no color. Empty = any. */
  colors: (Color | "dual")[];
  classes: UnitClass[];
  /** Rumble key: given, not given, the unit can take one but doesn't have it, the game gives it none. */
  key: "any" | "yes" | "no" | "can" | "never";
  lb: "any" | LbState;
  /** Level is the max for its LLB (or not). */
  maxLevel: "any" | "yes" | "no";
  /** Min / max of the numbers (either end may be open). */
  ranges: Partial<Record<NumKey, Range>>;
}
export const EMPTY_FILTER: BoxFilter = { text: "", stars: [], colors: [], classes: [], key: "any", lb: "any", maxLevel: "any", ranges: {} };

const activeRange = (r: Range | undefined): r is Range => !!r && (r[0] !== undefined || r[1] !== undefined);
/** How many filters are on (the text counts too). */
export function filterCount(f: BoxFilter): number {
  return (f.text.trim() ? 1 : 0) + (f.stars.length ? 1 : 0) + (f.colors.length ? 1 : 0) + (f.classes.length ? 1 : 0) + (f.key !== "any" ? 1 : 0)
    + (f.lb !== "any" ? 1 : 0) + (f.maxLevel !== "any" ? 1 : 0) + Object.values(f.ranges).filter(activeRange).length;
}
/** Whether showing / sorting this way needs the units' full records loaded. */
export function needsDetail(f: BoxFilter, sort: SortKey): boolean {
  return DETAIL_KEYS.includes(sort as NumKey) || f.key === "can" || f.key === "never" || f.lb !== "any" || f.maxLevel !== "any"
    || DETAIL_KEYS.some((k) => activeRange(f.ranges[k]));
}

export function matches(r: BoxRow, f: BoxFilter): boolean {
  const t = f.text.trim().toLowerCase();
  if (t && !((r.rec?.name ?? "").toLowerCase().includes(t) || String(r.m.unitId) === t || (r.rec?.aliases ?? []).some((a) => a.toLowerCase().includes(t)))) return false;
  const rec = r.rec;
  if (f.stars.length && !(rec && f.stars.includes(String(rec.stars)))) return false;
  if (f.colors.length && !f.colors.includes(rec?.color ?? "dual")) return false;
  if (f.classes.length && !(rec && rec.classes.some((c) => f.classes.includes(c)))) return false;
  if (f.key === "yes" && !r.key) return false;
  if (f.key === "no" && r.key) return false;
  if (f.key === "can" && !(r.keyOk && !r.key)) return false;
  if (f.key === "never" && r.keyTier !== false) return false;
  if (f.lb !== "any" && r.lb !== f.lb) return false;
  if (f.maxLevel !== "any" && r.maxed !== (f.maxLevel === "yes")) return false;
  for (const k of NUM_KEYS) {
    const rg = f.ranges[k];
    if (!activeRange(rg)) continue;
    const v = r.num[k];
    if (v === undefined || (rg[0] !== undefined && v < rg[0]) || (rg[1] !== undefined && v > rg[1])) return false;
  }
  return true;
}
export const filterRows = (rows: BoxRow[], f: BoxFilter) => rows.filter((r) => matches(r, f));

/** Sorted copy: low to high ("asc") or high to low; units without a value go last, ties keep box order. */
export function sortRows(rows: BoxRow[], key: SortKey, dir: "asc" | "desc"): BoxRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const by = (a: BoxRow, b: BoxRow): number => {
    if (key === "order") return a.index - b.index;
    if (key === "name") return (a.rec?.name ?? "￿").localeCompare(b.rec?.name ?? "￿") * sign;
    const x = a.num[key], y = b.num[key];
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
    return (x - y) * sign;
  };
  return [...rows].sort((a, b) => by(a, b) || a.index - b.index);
}

/** The rarities in the rows, lowest first (for the filter's buttons). */
export function starsPresent(rows: BoxRow[]): string[] {
  return [...new Set(rows.map((r) => (r.rec ? String(r.rec.stars) : "")).filter(Boolean))].sort((a, b) => starsRank(a) - starsRank(b));
}

/** A row's value for a sort key, as shown under the unit ("" when unknown). */
export function rowValueText(r: BoxRow, key: SortKey): string {
  if (key === "order" || key === "name") return "";
  const v = r.num[key];
  if (v === undefined) return "";
  if (key === "stars") return `${r.rec?.stars}★`;
  if (key === "id") return `#${v}`;
  return `${NUM_SHORT[key]} ${v}`;
}
