/**
 * Which units the team generator may use (user 2026-12-30: "more clear this is a bulk edit of who to include vs leave
 * out, and you can customize it more yourself and add/remove individual units"). One card, three steps: the pool to start
 * with, bulk edits (recent batches in or out; more in a fold), then single units, whose changes are listed and always
 * win. How the units are built is its own card (user 2026-12-30: "separate the builds part too"), with SingleBuilds for
 * the units that differ. Logic: src/engine/unitMarks.ts, batches.ts.
 */
import { useMemo, useState } from "react";
import type { UnitDb } from "../data/unitDb";
import type { PresetDef } from "../engine/stats";
import { isIn, setBatch, unitBatches, type Batch } from "../engine/batches";
import type { InBase } from "../engine/unitMarks";
import { applyBrush, CLASSES, clearOwn, marked, MUST_MAX, ORIGINS, originOf, setSingle, STYLES, TYPES, type UnitMarks } from "../engine/unitMarks";
import { colorClass, presetTitle, searchText } from "./TeamEditor";
import { usePersistedFlag } from "./persist";
import { UnitThumb } from "./UnitThumb";
import "./beginner.css";

const PAGE = 160;
const BATCHES = 8;
const AGES: [number, string][] = [[6, "the last 6 months"], [12, "the last year"], [24, "the last 2 years"], [36, "the last 3 years"]];
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const firstName = (name: string) => name.split(" - ")[0]!;

export function UnitMarksPicker(props: {
  db: UnitDb;
  /** The pool's rows (step 1). */
  start: React.ReactNode;
  /** The units of the pool, before any changes. */
  pool: number[];
  /** The units the search will use. */
  using: Set<number>;
  marks: UnitMarks;
  onMarks: (m: UnitMarks) => void;
  /** Why the must-use units can't be one team. */
  problem?: string;
  /** The units of the box, when it is the base list; undefined: every unit. */
  box?: Set<number>;
  /** Preview units are being tried: their batch shows too. */
  previews: boolean;
}) {
  const { db, marks, using, onMarks } = props;
  const [open, setOpen] = usePersistedFlag("rumble-sim-gen-marks-open", false);
  const [must, setMust] = useState(false);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const own = useMemo(() => marked(marks), [marks]);
  const poolSet = useMemo(() => new Set(props.pool), [props.pool]);
  const batches = useMemo(() => unitBatches(db, props.previews), [db, props.previews]);
  const inBase: InBase = (id) => !props.box || props.box.has(id);
  const [nBatches, setNBatches] = useState(BATCHES);
  const [more, setMore] = usePersistedFlag("rumble-sim-gen-filters-open", false);
  const groups = useMemo(() => ORIGINS.map((o) => ({ ...o, n: props.pool.filter((id) => { const r = db.byId.get(id); return !!r && originOf(db, r) === o.g; }).length })).filter((o) => o.n || marks.without.includes(o.g)), [db, props.pool, marks.without]);
  const searching = q.trim().length >= 2;
  const found = useMemo(() => {
    const newest = (a: number, b: number) => b - a;
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (searching) return db.all.filter((u) => u.id < 5013 && !u.name.startsWith("[") && (String(u.id) === q.trim() || words.every((w) => searchText(u).includes(w)))).map((u) => u.id).sort(newest);
    // changed units from outside the pool show too, or their changes couldn't be seen
    return [...props.pool, ...own.filter((id) => !poolSet.has(id))].sort(newest);
  }, [db, q, searching, own, props.pool, poolSet]);
  const filters = [...marks.without.map((g) => `no ${ORIGINS.find((o) => o.g === g)?.short}`), ...(marks.skip ?? []).map((k) => `no ${k.split(":")[1]}`), marks.months && `only ${AGES.find(([n]) => n === marks.months)?.[1]}`].filter(Boolean).join(" · ");
  const leftOut = props.pool.filter((id) => !using.has(id)).length;
  const bulk = !!marks.bulkOut?.length || !!filters;
  const tap = (id: number) => onMarks(must ? applyBrush(marks, id, { kind: "must" }) : setSingle(db, marks, [id], !using.has(id), (x) => poolSet.has(x)));
  /** A unit's change goes, with its 6+ form's (they were changed together). */
  const undo = (id: number) => { const plus = db.byId.get(id)?.plusForm; onMarks(clearOwn(marks, plus != null ? [id, plus] : [id])); };
  // a 6★ and its 6+ form changed together show once
  const once = (ids: number[]) => ids.filter((id) => !ids.some((x) => db.byId.get(x)?.plusForm === id));
  const changes: [string, string, number[]][] = [
    ["Added", "add", once(marks.add ?? [])],
    ["Left out", "out", once(marks.exclude)],
    ["Must use", "must", marks.must],
  ];
  return (
    <div className="um">
      <div className="um-head">
        <b>Units the search may use</b>
        <span className="um-count"><b>{using.size.toLocaleString()}</b> in{leftOut > 0 && <> · <b>{leftOut.toLocaleString()}</b> left out</>}</span>
        <span className="um-how">Pick a list, bulk edit it, then add or leave out single units yourself.</span>
      </div>

      <section className="um-step">
        <h4><span className="um-n">1</span> Start with</h4>
        {props.start}
      </section>

      <section className="um-step">
        <h4><span className="um-n">2</span> Bulk edit
          {bulk && <button type="button" className="link small" onClick={() => onMarks({ ...marks, bulkOut: [], without: [], skip: [], months: undefined })}>Put all back in</button>}
        </h4>
        {batches.length > 0 && <>
          <p className="muted small um-says">Units that came out together, switched in or out as a group. {props.box ? <>Crossed-off ones aren't in your box: pulled one since? Tap it.</> : <>Didn't pull from a batch? Set it to <b>Out</b>.</>}</p>
          {batches.slice(0, nBatches).map((b) => <BatchRow key={b.date ?? "new"} db={db} b={b} inBase={inBase} marks={marks} onMarks={onMarks} />)}
          {batches.length > nBatches && <button type="button" className="link small" onClick={() => setNBatches((n) => n + BATCHES)}>Show older batches</button>}
        </>}
        <details className="gen-sub gen-build-rules um-filters" open={more} onToggle={(e) => { if (e.target === e.currentTarget) setMore(e.currentTarget.open); }}>
          <summary className="small">{batches.length ? "Advanced: leave" : "Leave"} out by origin, type, style, class or age{filters && <span className="muted"> {filters}</span>}</summary>
          <p className="muted small um-says">Tap what to leave out.</p>
          <Chips label="Origin" items={groups.map((o) => ({ k: o.g, text: o.short, n: o.n, title: o.full }))} off={marks.without} onOff={(x) => onMarks({ ...marks, without: x as UnitMarks["without"] })} />
          {([["type", "Type", TYPES], ["style", "Style", STYLES], ["class", "Class", CLASSES]] as const).map(([kind, label, list]) => (
            <Chips key={kind} label={label} items={list.map((x) => ({ k: `${kind}:${x}`, text: x }))} off={marks.skip ?? []} onOff={(skip) => onMarks({ ...marks, skip })} />
          ))}
          <label className="ed-row um-row" title="For a newer account: leaves older units out">
            <span>Released in</span>
            <select value={marks.months ?? ""} onChange={(e) => onMarks({ ...marks, months: Number(e.target.value) || undefined })}>
              <option value="">any year</option>
              {AGES.map(([n, text]) => <option key={n} value={n}>only {text}</option>)}
            </select>
          </label>
        </details>
      </section>

      <section className="um-step">
        <h4><span className="um-n">3</span> Your own changes
          {own.length > 0 && <button type="button" className="link small" onClick={() => onMarks({ ...marks, exclude: [], add: [], must: [] })}>Undo all</button>}
        </h4>
        <p className="muted small um-says">Add or leave out any single unit. This always wins over {props.box ? "your box and the bulk edit" : "the bulk edit"}.</p>
        {changes.map(([label, kind, ids]) => ids.length > 0 && (
          <div key={kind} className="um-changes">
            <span className="small">{label} <span className="muted">{ids.length}</span></span>
            <span className="um-batch-units">
              {ids.map((id) => {
                const r = db.byId.get(id);
                return r && (
                  <button key={id} type="button" className={`um-unit ${kind}`} title={`${r.name}: tap to undo`} aria-label={`${label}: ${firstName(r.name)}. Undo`} onClick={() => undo(id)}>
                    <UnitThumb id={id} size={36} colorClass={colorClass(r)} />
                    <Badges id={id} marks={marks} out={kind === "out"} />
                  </button>
                );
              })}
            </span>
          </div>
        ))}
        {props.problem && <p className="small warn-text um-problem" role="note">⚠ Must use: {props.problem}</p>}
        <div className="um-find">
          <input type="search" value={q} placeholder="Find any unit by name" aria-label="Find a unit to add or leave out" onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
          <button type="button" className="um-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the units ▴" : `Browse all ${props.pool.length.toLocaleString()} ▾`}</button>
        </div>
        {(open || searching) && (
          <div className="um-panel">
            <div className="um-brushes" role="radiogroup" aria-label="What a tap on a unit does">
              <span className="muted small">A tap sets:</span>
              <button type="button" role="radio" aria-checked={!must} className={must ? undefined : "on"} title="A tap leaves a unit out, or adds it back" onClick={() => setMust(false)}>In / out</button>
              <button type="button" role="radio" aria-checked={must} className={must ? "on" : undefined} title={`Tapped units are on every team it tries (up to ${MUST_MAX})`} onClick={() => setMust(true)}>★ Must use</button>
            </div>
            <p className="muted small um-says">{must ? `Tap the units you want on every team (up to ${MUST_MAX}). Tap again to undo.` : "Tap a unit to leave it out. Tap a left-out one to add it."}</p>
            <div className="um-grid">
              {found.slice(0, limit).map((id) => {
                const r = db.byId.get(id);
                if (!r) return null;
                const out = !using.has(id), kept = marks.must.includes(id);
                const state = [out ? (poolSet.has(id) ? "left out" : "not in the list you start with") : "in", kept ? "must use" : ""].filter(Boolean).join(", ");
                return (
                  <button key={id} type="button" className={`um-unit${out ? " out" : ""}${kept ? " must" : ""}`} title={`${r.name}: ${state}`} aria-label={`${r.name}, ${state}`} onClick={() => tap(id)}>
                    <UnitThumb id={id} size={44} colorClass={colorClass(r)} />
                    <Badges id={id} marks={marks} out={out} />
                  </button>
                );
              })}
            </div>
            {!found.length && <p className="muted small">No unit found.</p>}
            {found.length > limit && <button type="button" className="link small" onClick={() => setLimit((n) => n + PAGE)}>Show more ({found.length - limit} left)</button>}
          </div>
        )}
      </section>
    </div>
  );
}

function Badges({ id, marks, out }: { id: number; marks: UnitMarks; out: boolean }) {
  return <>
    {out && <span className="um-x" aria-hidden="true">✕</span>}
    {!out && marks.add?.includes(id) && <span className="um-star um-plus" aria-hidden="true">+</span>}
    {marks.must.includes(id) && <span className="um-star" aria-hidden="true">★</span>}
  </>;
}

/** Units whose build differs from the rest: pick a build, then tap the units that have it. */
export function SingleBuilds(props: { db: UnitDb; using: Set<number>; builds: Record<string, string>; presets: PresetDef[]; onBuilds: (b: Record<string, string>) => void }) {
  const { db, builds, presets } = props;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string>();
  const label = presets.some((p) => p.label === picked) ? picked! : presets.at(-1)?.label ?? "";
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const set = Object.keys(builds).map(Number).filter((id) => db.byId.has(id));
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = open ? [...props.using].filter((id) => { const r = db.byId.get(id); return !!r && words.every((w) => searchText(r).includes(w)); }).sort((a, b) => b - a) : [];
  const change = (id: number, to?: string) => { const next = { ...builds }; if (to && next[id] !== to) next[id] = to; else delete next[id]; props.onBuilds(next); };
  const thumb = (id: number, size: number, onClick: () => void, title: string) => {
    const r = db.byId.get(id)!;
    return (
      <button key={id} type="button" className="um-unit" title={`${r.name}: ${title}`} aria-label={`${firstName(r.name)}: ${title}`} onClick={onClick}>
        <UnitThumb id={id} size={size} colorClass={colorClass(r)} />
        {builds[id] && <span className="um-build" aria-hidden="true">{builds[id]}</span>}
      </button>
    );
  };
  return (
    <>
      {set.length > 0 && (
        <div className="um-changes">
          <span className="small">Own build <span className="muted">{set.length}</span></span>
          <span className="um-batch-units">{set.map((id) => thumb(id, 36, () => change(id), `at ${builds[id]}${props.using.has(id) ? "" : " (left out right now)"}, tap to undo`))}</span>
        </div>
      )}
      <button type="button" className="um-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the units ▴" : "Set single units' builds ▾"}</button>
      {open && (
        <div className="um-panel">
          <div className="um-brushes" role="radiogroup" aria-label="The build a tap gives a unit">
            <span className="muted small">A tap sets:</span>
            {presets.map((p) => <button key={p.label} type="button" role="radio" aria-checked={p.label === label} className={p.label === label ? "on" : undefined} title={presetTitle(p)} onClick={() => setPicked(p.label)}>{p.label}</button>)}
          </div>
          <p className="muted small um-says">Tap the units that are at {label}. Tap again to undo.</p>
          <div className="um-find"><input type="search" value={q} placeholder="Find a unit by name" aria-label="Find a unit to set its build" onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} /></div>
          <div className="um-grid">{found.slice(0, limit).map((id) => thumb(id, 44, () => change(id, label), builds[id] ? `at ${builds[id]}` : `tap for ${label}`))}</div>
          {!found.length && <p className="muted small">No such unit among those the search may use. Add it under Which units first.</p>}
          {found.length > limit && <button type="button" className="link small" onClick={() => setLimit((n) => n + PAGE)}>Show more ({found.length - limit} left)</button>}
        </div>
      )}
    </>
  );
}

/** One batch: a switch for all of it, and its units (a tap changes just that one). */
function BatchRow(props: { db: UnitDb; b: Batch; inBase: InBase; marks: UnitMarks; onMarks: (m: UnitMarks) => void }) {
  const { db, b, marks, inBase } = props;
  const n = b.units.filter((u) => isIn(db, marks, u, inBase)).length;
  const when = b.date ? day(b.date) : "New";
  const set = (use: boolean) => props.onMarks(setBatch(db, marks, b, use, inBase));
  return (
    <div className="um-batch">
      <span className="um-when" title={b.date ? `Added to the game around ${b.date}` : "Announced, not in the game's data yet"}>
        <b>{when}</b>
        <span className={n > 0 && n < b.units.length ? "um-some" : "muted"}>{n > 0 && n < b.units.length ? `${n} of ${b.units.length} in` : b.date ? ORIGINS.find((x) => x.g === b.group)?.short : "Preview"}</span>
      </span>
      <span className="um-batch-units">
        {b.units.map((u) => {
          const r = db.byId.get(u.id)!, use = isIn(db, marks, u, inBase);
          return (
            <button key={u.id} type="button" className={`um-unit${use ? "" : " out"}`} aria-pressed={use} title={`${r.name}: ${use ? "in (tap to leave out just this one)" : "left out (tap to add just this one)"}`} onClick={() => props.onMarks(setSingle(db, marks, u.ids, !use, inBase))}>
              <UnitThumb id={u.id} size={36} colorClass={colorClass(r)} />
              {!use && <span className="um-x" aria-hidden="true">✕</span>}
            </button>
          );
        })}
      </span>
      <span className="um-switch" role="group" aria-label={`${when} batch`}>
        <button type="button" className={n === b.units.length ? "in" : undefined} aria-pressed={n === b.units.length} onClick={() => set(true)}>In</button>
        <button type="button" className={n === 0 ? "off" : undefined} aria-pressed={n === 0} onClick={() => set(false)}>Out</button>
      </span>
    </div>
  );
}

/** Chips that leave something out when tapped. */
function Chips(props: { label: string; items: { k: string; text: string; n?: number; title?: string }[]; off: string[]; onOff: (off: string[]) => void }) {
  return (
    <div className="ed-row um-row">
      <span>{props.label}</span>
      <span className="um-groups">
        {props.items.map((x) => {
          const on = props.off.includes(x.k);
          return <button key={x.k} type="button" className={`um-group${on ? " off" : ""}`} aria-pressed={on} title={`${x.title ?? x.text}: ${on ? "left out (tap to use them again)" : "tap to leave them out"}`} onClick={() => props.onOff(on ? props.off.filter((k) => k !== x.k) : [...props.off, x.k])}>{x.text}{x.n != null && <> <small>{x.n}</small></>}</button>;
        })}
      </span>
    </div>
  );
}
