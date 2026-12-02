/**
 * My Boxes: filter and sort the box's units, pick some (or every unit shown) and change one part of their builds at
 * once (level, LLB, Limit Break, Rumble key, cotton candy, potentials, sockets, special / ability levels), or take
 * them out of the box. The last change can be undone. Everything is a button or a field (no hover-only controls).
 * The pure parts are src/engine/boxFilter.ts and src/engine/boxEdit.ts.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Color, UnitClass } from "../data/schema";
import type { UnitDb } from "../data/unitDb";
import { applyToSelection, massEditText, type MassEdit } from "../engine/boxEdit";
import {
  boxRows, EMPTY_FILTER, filterCount, filterRows, LB_LABELS, needsDetail, NUM_KEYS, NUM_LABELS, rowValueText, sortRows, starsPresent,
  type BoxFilter, type LbState, type NumKey, type SortKey,
} from "../engine/boxFilter";
import { potentialNames, type Cc } from "../engine/stats";
import type { MemberConfig } from "../engine/types";

const COLORS: (Color | "dual")[] = ["[STR]", "[DEX]", "[QCK]", "[PSY]", "[INT]", "dual"];
const CLASSES: UnitClass[] = ["Fighter", "Slasher", "Shooter", "Striker", "Driven", "Free Spirit", "Cerebral", "Powerhouse"];
const SORTS: [SortKey, string][] = [["order", "Box order"], ["name", "Name"], ...NUM_KEYS.map((k): [SortKey, string] => [k, NUM_LABELS[k]])];
/** The numbers with a min / max field in the filters. */
const RANGE_KEYS: NumKey[] = ["level", "llb", "lbNodes", "potentials", "sockets", "cc", "special", "ability", "mainSpecial", "cost", "known"];

/** What BoxEditor needs to show the box as filtered and sorted, with tiles that can be ticked. */
export interface BoxView {
  /** Positions in the box, in the order to show. */
  order: number[];
  /** Tapping a tile ticks it (instead of opening its build). */
  selecting: boolean;
  selected: Set<number>;
  onToggle: (index: number) => void;
  /** A line under a tile (the value it is sorted by). */
  caption: (index: number) => string;
}

interface Undo { prev: MemberConfig[]; next: MemberConfig[]; label: string; sel: Set<MemberConfig> }

const toggle = <T,>(l: T[], v: T): T[] => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
const num = (s: string): number | undefined => (s.trim() === "" || !Number.isFinite(Number(s)) ? undefined : Number(s));

/** What can be set, and to what: [stat, [label, change][]]. "remove" is its own. */
function editChoices(potNames: string[]): { id: string; name: string; opts: [string, MassEdit | "remove"][] }[] {
  const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  return [
    { id: "level", name: "Level", opts: [["max (for its LLB)", { kind: "level", to: "max" }], ...[1, 99, 105, 110, 120, 130, 150].map((n): [string, MassEdit] => [String(n), { kind: "level", to: n }])] },
    { id: "llb", name: "LLB", opts: [0, 1, 2, 3, 4, 5].map((n): [string, MassEdit] => [String(n), { kind: "llb", to: n }]) },
    { id: "lb", name: "Limit Break", opts: [["none", { kind: "lb", to: "none" }], ["white max", { kind: "lb", to: "white" }], ["yellow max (with the LB key)", { kind: "lb", to: "yellow" }]] },
    { id: "key", name: "Rumble key", opts: [["yes (where possible)", { kind: "rumbleKey", to: true }], ["no", { kind: "rumbleKey", to: false }]] },
    { id: "cc", name: "Cotton candy", opts: [["account max", { kind: "cc", to: "account" }], ["200 each", { kind: "cc", to: "full" }], ["none", { kind: "cc", to: "none" }]] },
    { id: "pot", name: "Potentials", opts: range(5).map((n): [string, MassEdit] => [`all to ${n}`, { kind: "potentials", to: n }]) },
    ...(potNames.length ? [{ id: "potn", name: "One potential", opts: potNames.flatMap((name) => range(5).reverse().map((n): [string, MassEdit] => [`${name}: ${n}`, { kind: "potentials", to: n, name }])) }] : []),
    { id: "sock", name: "Sockets", opts: [5, 4, 3, 2, 1, 0].map((n): [string, MassEdit] => [`${n} each`, { kind: "sockets", to: n }]) },
    { id: "sp", name: "Rumble special", opts: [["max", { kind: "special", to: "max" }], ...range(10).map((n): [string, MassEdit] => [`level ${n}`, { kind: "special", to: n }])] },
    { id: "ab", name: "Rumble ability", opts: [["max", { kind: "ability", to: "max" }], ...range(5).map((n): [string, MassEdit] => [`level ${n}`, { kind: "ability", to: n }])] },
    { id: "ms", name: "Main special", opts: [["max", { kind: "mainSpecial", to: "max" }], ["level 1", { kind: "mainSpecial", to: 1 }]] },
    { id: "rm", name: "Remove from the box", opts: [["", "remove"]] },
  ];
}

/**
 * The filter / sort / selection state of the box, the bar to show above its units and the view for BoxEditor's tiles.
 * `bar` goes above the tiles; `view` goes to BoxEditor.
 */
export function useBoxMass(p: { db: UnitDb; box: MemberConfig[]; maxCc?: Cc; onChange: (b: MemberConfig[]) => void }): { view: BoxView; bar: ReactNode } {
  const { db, box } = p;
  const [f, setF] = useState<BoxFilter>(EMPTY_FILTER);
  const [sort, setSort] = useState<SortKey>("order");
  const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<MemberConfig>>(() => new Set());
  const [loaded, setLoaded] = useState(0);
  const [undo, setUndo] = useState<Undo>();
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [stat, setStat] = useState("level");
  const [pick, setPick] = useState(0);
  const boxRef = useRef(box);
  boxRef.current = box;

  // the numbers that need the units' full records: load them all once a filter or the sort wants them
  const wantDetail = needsDetail(f, sort);
  useEffect(() => {
    if (!wantDetail || !box.length) return;
    let live = true;
    void db.ensure(box.map((m) => m.unitId)).then(() => { if (live) setLoaded((n) => n + 1); });
    return () => { live = false; };
  }, [wantDetail, box, db]);

  const rows = useMemo(() => boxRows(db, box, p.maxCc), [db, box, p.maxCc, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => sortRows(filterRows(rows, f), sort, dir), [rows, f, sort, dir]);
  const chosen = shown.filter((r) => sel.has(r.m));
  const loading = wantDetail && rows.some((r) => r.rec && !r.detail);
  const stars = useMemo(() => starsPresent(rows), [rows]);

  const view: BoxView = {
    order: shown.map((r) => r.index),
    selecting,
    selected: new Set(chosen.map((r) => r.index)),
    onToggle: (i) => { const m = box[i]; if (m) setSel((s) => { const n = new Set(s); if (n.has(m)) n.delete(m); else n.add(m); return n; }); },
    caption: (i) => { const r = rows[i]; return r ? rowValueText(r, sort) : ""; },
  };

  const run = async (opt: MassEdit | "remove") => {
    const targets = chosen.map((r) => r.m);
    if (!targets.length) return;
    const before = boxRef.current;
    if (opt === "remove") {
      if (!confirm(`Take ${targets.length} unit${targets.length === 1 ? "" : "s"} out of the box? (You can undo it right after.)`)) return;
      const set = new Set(targets);
      const next = before.filter((m) => !set.has(m));
      setUndo({ prev: before, next, label: `Removed ${targets.length}`, sel: set });
      setSel((s) => new Set([...s].filter((m) => !set.has(m))));
      p.onChange(next);
      setMsg(`Took ${targets.length} unit${targets.length === 1 ? "" : "s"} out of the box.`);
      return;
    }
    setBusy(true);
    try {
      await db.ensure(targets.map((m) => m.unitId));
      if (boxRef.current !== before) { setMsg("The box changed meanwhile. Try again."); return; }
      const r = applyToSelection(db, before, new Set(targets), opt);
      const parts = [`${massEditText(opt)}: changed ${r.changed} unit${r.changed === 1 ? "" : "s"}`];
      if (r.same) parts.push(`${r.same} already had it`);
      for (const [why, n] of r.skipped) parts.push(`${n} skipped (${why})`);
      setMsg(`${parts.join(", ")}.`);
      if (!r.changed) return;
      setUndo({ prev: before, next: r.box, label: massEditText(opt), sel: new Set(targets) });
      setSel(new Set(targets.map((m) => r.swaps.get(m) ?? m)));
      p.onChange(r.box);
    } finally {
      setBusy(false);
    }
  };

  const undoable = undo && undo.next === box ? undo : undefined;
  const choices = editChoices(potentialNames(chosen.flatMap((r) => (r.rec && r.detail ? [r.rec] : []))));
  const cur = choices.find((c) => c.id === stat) ?? choices[0]!;
  const opt = cur.opts[Math.min(pick, cur.opts.length - 1)]!;
  const nFilters = filterCount(f);
  const setRange = (k: NumKey, i: 0 | 1, v: string) => {
    const old = f.ranges[k] ?? [undefined, undefined];
    const next: [number | undefined, number | undefined] = [old[0], old[1]];
    next[i] = num(v);
    setF({ ...f, ranges: { ...f.ranges, [k]: next } });
  };

  const bar = !box.length ? null : (
    <div className="mass-bar">
      <div className="row-btns mass-main">
        <input className="name-input mass-search" placeholder="Search name or number" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
        <label className="mass-sort">Sort
          <select value={sort} onChange={(e) => { setSort(e.target.value as SortKey); if (e.target.value === "order" || e.target.value === "name") setDir("asc"); }}>
            {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <button className="small-btn" disabled={sort === "order"} onClick={() => setDir(dir === "asc" ? "desc" : "asc")} title="Sort direction" aria-label={dir === "asc" ? "Low to high" : "High to low"}>
          {dir === "asc" ? "↑ Low to high" : "↓ High to low"}
        </button>
        <button className={`small-btn ${selecting ? "on" : ""}`} aria-pressed={selecting} onClick={() => setSelecting(!selecting)} title="Tap units to pick them, then change them all at once">
          {selecting ? "Done picking" : "Pick units"}
        </button>
      </div>
      <details className="mini mass-filters" open={nFilters > (f.text.trim() ? 1 : 0) || undefined}>
        <summary>Filters{nFilters ? ` (${nFilters} on)` : ""}</summary>
        <div className="mini-body">
          <div className="chips" role="group" aria-label="Rarity">
            <span className="chips-label">Rarity</span>
            {stars.map((s) => <button key={s} className={`chip-btn ${f.stars.includes(s) ? "on" : ""}`} aria-pressed={f.stars.includes(s)} onClick={() => setF({ ...f, stars: toggle(f.stars, s) })}>{s}★</button>)}
          </div>
          <div className="chips" role="group" aria-label="Type">
            <span className="chips-label">Type</span>
            {COLORS.map((c) => <button key={c} className={`chip-btn ${c === "dual" ? "" : `type-${c.slice(1, 4)}`} ${f.colors.includes(c) ? "on" : ""}`} aria-pressed={f.colors.includes(c)} onClick={() => setF({ ...f, colors: toggle(f.colors, c) })}>{c === "dual" ? "Dual" : c.slice(1, -1)}</button>)}
          </div>
          <div className="chips" role="group" aria-label="Class">
            <span className="chips-label">Class</span>
            {CLASSES.map((c) => <button key={c} className={`chip-btn ${f.classes.includes(c) ? "on" : ""}`} aria-pressed={f.classes.includes(c)} onClick={() => setF({ ...f, classes: toggle(f.classes, c) })}>{c}</button>)}
          </div>
          <div className="mass-selects">
            <label>Rumble key
              <select value={f.key} onChange={(e) => setF({ ...f, key: e.target.value as BoxFilter["key"] })}>
                <option value="any">any</option><option value="yes">has the key</option><option value="no">no key</option>
                <option value="can">could have one, doesn't</option><option value="never">the game gives none</option>
              </select>
            </label>
            <label>Limit Break
              <select value={f.lb} onChange={(e) => setF({ ...f, lb: e.target.value as BoxFilter["lb"] })}>
                <option value="any">any</option>
                {(Object.keys(LB_LABELS) as LbState[]).map((k) => <option key={k} value={k}>{LB_LABELS[k]}</option>)}
              </select>
            </label>
            <label>At max level
              <select value={f.maxLevel} onChange={(e) => setF({ ...f, maxLevel: e.target.value as BoxFilter["maxLevel"] })}>
                <option value="any">any</option><option value="yes">yes</option><option value="no">no</option>
              </select>
            </label>
          </div>
          <div className="mass-ranges">
            {RANGE_KEYS.map((k) => (
              <div key={k} className="mass-range">
                <span>{NUM_LABELS[k]}</span>
                <input type="number" inputMode="numeric" aria-label={`${NUM_LABELS[k]} from`} placeholder="from" value={f.ranges[k]?.[0] ?? ""} onChange={(e) => setRange(k, 0, e.target.value)} />
                <input type="number" inputMode="numeric" aria-label={`${NUM_LABELS[k]} to`} placeholder="to" value={f.ranges[k]?.[1] ?? ""} onChange={(e) => setRange(k, 1, e.target.value)} />
              </div>
            ))}
          </div>
          <div className="row-btns"><button className="link small" disabled={!nFilters} onClick={() => setF(EMPTY_FILTER)}>Clear all filters</button></div>
        </div>
      </details>
      <div className="row-btns mass-count small">
        <span>Showing {shown.length} of {box.length}{loading ? " (reading the units…)" : ""}</span>
        <span className="muted">·</span>
        <b>{chosen.length} picked</b>
        <button className="link small" disabled={!shown.length || chosen.length === shown.length} onClick={() => { setSelecting(true); setSel((s) => new Set([...s, ...shown.map((r) => r.m)])); }}>Pick all {shown.length < box.length ? "shown" : ""}</button>
        <button className="link small" disabled={!chosen.length} onClick={() => setSel(new Set())}>Pick none</button>
        {undoable && <button className="link small" onClick={() => { p.onChange(undoable.prev); setSel(undoable.sel); setUndo(undefined); setMsg(`Undid: ${undoable.label}.`); }}>Undo: {undoable.label}</button>}
      </div>
      {chosen.length > 0 && (
        <div className="mass-edit" role="group" aria-label="Change the picked units">
          <b>Change {chosen.length} picked unit{chosen.length === 1 ? "" : "s"}</b>
          <label>Set
            <select value={cur.id} onChange={(e) => { setStat(e.target.value); setPick(0); }}>
              {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {cur.id !== "rm" && (
            <label>to
              <select value={Math.min(pick, cur.opts.length - 1)} onChange={(e) => setPick(Number(e.target.value))}>
                {cur.opts.map(([label], i) => <option key={i} value={i}>{label}</option>)}
              </select>
            </label>
          )}
          <button className={cur.id === "rm" ? "danger-btn" : "primary"} disabled={busy} onClick={() => void run(opt[1])}>{cur.id === "rm" ? "Remove" : "Apply"}</button>
          <span className="muted small">Each unit stays within its own limits. What you set counts as confirmed.</span>
        </div>
      )}
      {msg && <p className="notice small" role="status">{msg}</p>}
    </div>
  );
  return { view, bar };
}
