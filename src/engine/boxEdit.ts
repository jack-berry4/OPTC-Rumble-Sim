/**
 * My Boxes: change one part of the build on many units at once (the selected ones). Each unit stays inside its own
 * limits: max level by LLB, potentials it has, the Rumble key only where the game gives one and the level allows it,
 * special / ability levels up to its kit. Parts set here count as set by hand (confirmed), like a single edit.
 * The page is src/ui/BoxMassEdit.tsx.
 */
import type { UnitRecord } from "../data/schema";
import { applyBulk, changedGroups, withKnown } from "./buildGroups";
import {
  canLimitBreak, keyAllowedAt, keyTierOf, LLB_EXTRA_LEVELS, POTENTIAL_MAX_LEVEL, SOCKET_MAX_LEVEL, socketSlots, withDefaults,
} from "./stats";
import type { MemberConfig } from "./types";

export type MassEdit =
  | { kind: "level"; to: number | "max" }
  | { kind: "llb"; to: number }
  | { kind: "lb"; to: "none" | "white" | "yellow" }
  | { kind: "rumbleKey"; to: boolean }
  | { kind: "cc"; to: "none" | "account" | "full" }
  /** Every potential ability to this level, or only the ones with this name. */
  | { kind: "potentials"; to: number; name?: string }
  | { kind: "sockets"; to: number }
  | { kind: "special" | "ability" | "mainSpecial"; to: number | "max" };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const partsOf = (name: string) => name.split("/").map((x) => x.trim());

/** Why this unit can't take the change at all (undefined: it can). Needs the unit's full record. */
export function cannotEdit(rec: UnitRecord, m: MemberConfig, e: MassEdit): string | undefined {
  const d = withDefaults(rec, m);
  switch (e.kind) {
    case "level": return e.to !== "max" && e.to > rec.maxLevel && !canLimitBreak(rec) ? "can't go past its max level" : undefined;
    case "llb": return canLimitBreak(rec) ? undefined : "has no LLB";
    case "lb": return rec.lb && canLimitBreak(rec) ? undefined : "has no Limit Break";
    case "rumbleKey":
      if (!e.to) return undefined;
      return !keyTierOf(rec, d.illegal) ? "has no Rumble key" : !keyAllowedAt(rec, d.level, d.illegal) ? "level too low for the Rumble key" : undefined;
    case "cc": return undefined;
    case "potentials":
      if (!rec.lb?.potentials.length) return "has no potentials";
      return e.name && !rec.lb.potentials.some((p) => partsOf(p.name).includes(e.name!)) ? `has no ${e.name} potential` : undefined;
    case "sockets": return socketSlots(rec, d.lbNodes) ? undefined : "has no sockets";
    case "special": return rec.kit.specials.length ? undefined : "has no special";
    case "ability": return rec.kit.abilities.length ? undefined : "has no ability";
    case "mainSpecial": return (rec.specialLevels ?? 1) > 1 ? undefined : "has one main special level";
  }
}

/** One unit's build with the change made (marked confirmed where it changed). The unit's full record must be loaded. */
export function applyMassEdit(rec: UnitRecord, m: MemberConfig, e: MassEdit): MemberConfig {
  if (cannotEdit(rec, m, e)) return m;
  const d = withDefaults(rec, m);
  let out: MemberConfig;
  switch (e.kind) {
    case "level": {
      if (e.to === "max") { out = { ...m, level: d.maxLevel }; break; }
      const want = e.to;
      // a level past what the LLB allows raises the LLB: the level is what was asked for
      const need = LLB_EXTRA_LEVELS.findIndex((x) => rec.maxLevel + x >= want);
      const llb = canLimitBreak(rec) ? Math.max(d.llbLevel, need < 0 ? 5 : need) : 0;
      const top = rec.maxLevel + (canLimitBreak(rec) ? LLB_EXTRA_LEVELS[llb]! : 0);
      out = { ...m, level: clamp(want, 1, top), ...(llb !== d.llbLevel ? { llbLevel: llb, llb: undefined } : {}) };
      break;
    }
    case "llb": out = applyBulk(rec, m, { group: "llb", to: e.to }, "all"); break;
    case "lb": out = applyBulk(rec, m, { group: "lb", to: e.to === "white" ? "usual" : e.to === "yellow" ? "all" : "none" }, "all"); break;
    case "rumbleKey": out = e.to && !keyAllowedAt(rec, d.level, d.illegal) ? m : { ...m, rumbleKey: e.to }; break;
    case "cc": out = applyBulk(rec, m, { group: "cc", to: e.to }, "all"); break;
    case "potentials": {
      const pots = rec.lb?.potentials ?? [];
      const to = clamp(Math.round(e.to), 1, POTENTIAL_MAX_LEVEL);
      out = { ...m, potentialLevels: pots.map((p, i) => (!e.name || partsOf(p.name).includes(e.name) ? to : d.potentialChosen[i]!)), potentials: undefined };
      break;
    }
    case "sockets": out = { ...m, sockets: clamp(Math.round(e.to), 0, SOCKET_MAX_LEVEL) * socketSlots(rec, d.lbNodes) }; break;
    case "special": out = { ...m, specialLevel: e.to === "max" ? Math.max(1, rec.kit.specials.length) : clamp(Math.round(e.to), 1, Math.max(1, rec.kit.specials.length)) }; break;
    case "ability": out = { ...m, abilityLevel: e.to === "max" ? Math.max(1, rec.kit.abilities.length) : clamp(Math.round(e.to), 1, Math.max(1, rec.kit.abilities.length)) }; break;
    case "mainSpecial": {
      const max = Math.max(1, rec.specialLevels ?? 1);
      out = { ...m, mainSpecialLevel: e.to === "max" ? max : clamp(Math.round(e.to), 1, max) };
      break;
    }
  }
  const groups = changedGroups(m, out);
  return groups.length ? withKnown(out, groups) : m;
}

export interface MassResult {
  box: MemberConfig[];
  /** Units whose build changed, and the ones that could take it but already had it. */
  changed: number;
  same: number;
  /** Units that can't take it, by reason (e.g. "has no Rumble key": 3). */
  skipped: Map<string, number>;
  /** The changed units: old build -> new build. */
  swaps: Map<MemberConfig, MemberConfig>;
}

/**
 * The box with the change made on the selected units (the same objects as in `box`). Units whose record isn't loaded
 * are left as they are and counted under "not loaded".
 */
export function applyToSelection(db: { byId: Map<number, UnitRecord>; hasDetail(id: number): boolean }, box: MemberConfig[], selected: Set<MemberConfig>, e: MassEdit): MassResult {
  const skipped = new Map<string, number>();
  const swaps = new Map<MemberConfig, MemberConfig>();
  let changed = 0, same = 0;
  const out = box.map((m) => {
    if (!selected.has(m)) return m;
    const rec = db.byId.get(m.unitId);
    const why = !rec || !db.hasDetail(m.unitId) ? "not loaded" : cannotEdit(rec, m, e);
    if (why) { skipped.set(why, (skipped.get(why) ?? 0) + 1); return m; }
    const next = applyMassEdit(rec!, m, e);
    if (next === m) { same++; return m; }
    changed++;
    swaps.set(m, next);
    return next;
  });
  return { box: out, changed, same, skipped, swaps };
}

/** "Level 150" / "Rumble key: yes" for messages. */
export function massEditText(e: MassEdit): string {
  switch (e.kind) {
    case "level": return `level ${e.to === "max" ? "max" : e.to}`;
    case "llb": return `LLB ${e.to}`;
    case "lb": return `Limit Break ${e.to === "none" ? "none" : e.to === "white" ? "white max" : "yellow max"}`;
    case "rumbleKey": return `Rumble key ${e.to ? "on" : "off"}`;
    case "cc": return `cotton candy ${e.to === "none" ? "none" : e.to === "account" ? "account max" : "200 each"}`;
    case "potentials": return `${e.name ? `${e.name} potential` : "potentials"} ${e.to}`;
    case "sockets": return `sockets ${e.to} each`;
    case "special": return `special level ${e.to}`;
    case "ability": return `ability level ${e.to}`;
    case "mainSpecial": return `main special level ${e.to}`;
  }
}
