/**
 * The Investment Test tab (user 2026-12-21): which units of a team are worth building further against an opponent.
 * Each unit walks up its investment path (CC, potentials & skills → gold key → Rumble key → each LLB tier), every step played on
 * the same battles, and the tab lists what each step adds: "Best next steps" (all units' steps, best first) or "By
 * unit" (each unit's path). "Check investments" in a win rate or on a generated team loads that matchup here.
 * Logic: src/engine/invest.ts; runs: src/ui/InvestRun.ts. Also the generator's "fully built box" list (InvestNeeds).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { UnitDb } from "../data/unitDb";
import type { GlobalRule } from "../engine/rules";
import type { MemberConfig, TeamConfig } from "../engine/types";
import type { RunModeOptions } from "../sim/simulate";
import { KIND_NAMES, matters, maxUnknown, MIN_POINTS, PATH_KINDS, REST_HELP, type Delta, type DiffPart, type PathKind } from "../engine/invest";
import { battlesOf, bestNextSteps, chosenPlaces, clampCustom, CUSTOM_BOUNDS, DEFAULT_INVEST, investBattles, planInvest, PRECISION, runInvest, versionCount, type InvestResult, type InvestSettings, type Precision } from "./InvestRun";
import { simPool, STOPPED, type Lane } from "./simPool";
import { UnitThumb } from "./UnitThumb";
import { colorClass } from "./TeamEditor";

/** A matchup loaded into the tab ("Check investments"). */
export interface InvestMatchup {
  atk: TeamConfig;
  def: TeamConfig;
  rules: GlobalRule[];
  modeOpts: RunModeOptions;
  seed: number;
  /** Where it came from: "Win rate", "Team generator". */
  title: string;
  /** The game mode it was loaded in. */
  mode: string;
}

const SETTINGS_KEY = "rumble-sim-invest-v1";
const loadSettings = (): InvestSettings => {
  try {
    const r = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<InvestSettings> & { copies?: number | null } | null;
    if (!r) return DEFAULT_INVEST;
    const { min: _old, ...rest } = r as typeof r & { min?: unknown }; // the old "show steps worth at least" (gone)
    void _old;
    return { ...DEFAULT_INVEST, ...rest, custom: clampCustom({ ...DEFAULT_INVEST.custom, ...rest.custom }), copies: r.copies == null ? Infinity : r.copies, leftOut: [] };
  } catch { return DEFAULT_INVEST; }
};
const COPY_CHOICES: [string, number][] = [["Any", Infinity], ["2", 2], ["5", 5], ["10", 10]];

const nameOf = (db: UnitDb, id: number) => db.byId.get(id)?.name.split(" - ")[0] ?? `#${id}`;
const placeName = (p: number) => (p < 5 ? `place ${p + 1}` : `bench ${p - 4}`);
const fmtD = (x: Delta, unit: string) => `${x.d >= 0 ? "+" : "−"}${Math.abs(x.d).toFixed(1)}${unit} ± ${x.margin.toFixed(1)}`;
const roundK = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)},000` : n.toLocaleString());

export function InvestTab(props: {
  db: UnitDb;
  /** The matchup to test: the loaded one, or the teams above. */
  matchup: InvestMatchup;
  /** A matchup was loaded with "Check investments" (else the teams above are used, as they change). */
  loaded: boolean;
  onUseAbove: () => void;
  /** Grand Party: not here. */
  unavailable?: string;
}) {
  const { db, matchup } = props;
  const [st, setStRaw] = useState<InvestSettings>(loadSettings);
  const setSt = (p: Partial<InvestSettings>) => setStRaw((s) => {
    const n = { ...s, ...p };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...n, copies: Number.isFinite(n.copies) ? n.copies : null, leftOut: undefined })); } catch { /* storage unavailable */ }
    return n;
  });
  const assault = !!matchup.modeOpts.scoring;
  const side = assault ? "atk" : st.side;
  const settings: InvestSettings = { ...st, side };
  // the opponent with its unconfirmed parts at their maximum, when ticked
  const atk = side === "def" && st.oppMax ? maxUnknown(db, matchup.atk) : matchup.atk;
  const def = side === "atk" && st.oppMax ? maxUnknown(db, matchup.def) : matchup.def;
  const own = side === "atk" ? atk : def;
  const rec = (id: number) => db.byId.get(id);
  // what the result is for: a change here marks it out of date
  const key = JSON.stringify([atk.members, def.members, atk.maxCc ?? null, def.maxCc ?? null, matchup.rules, matchup.modeOpts, { ...settings, view: 0, sort: 0, copies: Number.isFinite(st.copies) ? st.copies : null }]);
  const plan = useMemo(() => planInvest({ atk, def, rec, settings }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const est = investBattles(versionCount(plan.paths), battlesOf(st));
  const unit = assault ? "%" : " pts";
  const chosen = new Set(chosenPlaces(own, settings));

  const [run, setRun] = useState<{ running: boolean; done: number; total: number; result?: InvestResult; error?: string; key?: string }>({ running: false, done: 0, total: 0 });
  const lane = useRef<Lane | undefined>(undefined);
  useEffect(() => () => lane.current?.stop(), []);
  const start = async () => {
    lane.current?.stop();
    const l = simPool().lane("investments");
    lane.current = l;
    setRun({ running: true, done: 0, total: est.low, key });
    try {
      const members = [...atk.members, ...def.members].filter((m): m is MemberConfig => !!m);
      await db.ensure(members.filter((m) => !m.boss).map((m) => m.unitId));
      const units = [...new Set(members.map((m) => m.unitId))].map((id) => db.byId.get(id)).filter((u): u is NonNullable<typeof u> => !!u);
      const result = await runInvest({ atk, def, rules: matchup.rules, modeOpts: matchup.modeOpts, seed: matchup.seed, units, rec, settings }, (done, total) => setRun((s) => ({ ...s, done, total })), l);
      setRun({ running: false, done: result.battles, total: result.battles, result, key });
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      setRun((s) => ({ ...s, running: false, error: msg === STOPPED ? undefined : msg }));
    } finally {
      l.stop();
      if (lane.current === l) lane.current = undefined;
    }
  };
  const stop = () => { lane.current?.stop(); lane.current = undefined; setRun((s) => ({ ...s, running: false })); };
  const togglePlace = (p: number) => {
    const base = st.units === "pick" ? st.leftOut : own.members.map((m, i) => (m && !chosen.has(i) ? i : -1)).filter((i) => i >= 0);
    setSt({ units: "pick", leftOut: base.includes(p) ? base.filter((x) => x !== p) : [...base, p] });
  };
  const toggleKind = (k: PathKind) => setSt({ kinds: st.kinds.includes(k) ? st.kinds.filter((x) => x !== k) : PATH_KINDS.filter((x) => x === k || st.kinds.includes(x)) });

  if (props.unavailable) return <section className="card invest-tab"><h3>Investment Test</h3><p className="muted">{props.unavailable}</p></section>;
  const r = run.result;
  const stale = r && run.key !== key;
  const thumb = (id: number, size = 26) => { const u = db.byId.get(id); return u ? <UnitThumb id={u.id} size={size} colorClass={colorClass(u)} /> : null; };
  return (
    <section className="card invest-tab">
      <h3>Investment Test</h3>
      <p className="muted small invest-intro">
        Which units are worth building further against this opponent. Each unit is built up one step at a time (CC,
        potentials &amp; skills → gold key → Rumble key → each LLB tier), every step on the same battles, and you see what each step adds.
        It's for this matchup: before you spend, look for units that keep showing up across your matchups.
      </p>
      <div className="invest-matchup small">
        <span>{props.loaded ? <>Loaded from <b>{matchup.title}</b></> : <>The teams above</>}</span>
        {props.loaded && <button className="link small" onClick={props.onUseAbove}>Use the teams above instead</button>}
        {!assault && (
          <span className="invest-side">
            Your team:
            <span className="seg" role="radiogroup" aria-label="Whose team">
              {(["atk", "def"] as const).map((s) => <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : undefined} disabled={run.running} onClick={() => setSt({ side: s, leftOut: [] })}>{s === "atk" ? "Attackers" : "Defenders"}</button>)}
            </span>
          </span>
        )}
      </div>
      <div className="invest-units" title="Click a unit to leave it out of the test or bring it back">
        {own.members.map((m, i) => m && (
          <button key={i} className={`invest-pick${chosen.has(i) ? "" : " off"}${i === 5 ? " bench-start" : ""}`} disabled={run.running} onClick={() => togglePlace(i)} aria-pressed={chosen.has(i)} title={`${nameOf(db, m.unitId)} (${placeName(i)}): ${chosen.has(i) ? "tested (click to leave out)" : "left out (click to test)"}`}>
            {thumb(m.unitId, 30)}
          </button>
        ))}
        <span className="muted small invest-vs">vs</span>
        {(side === "atk" ? def : atk).members.map((m, i) => m && <span key={i} className="invest-opp">{thumb(m.unitId, 22)}</span>)}
      </div>
      <div className="invest-settings small">
        <span className="invest-set" title="The kinds of step each unit may take (untick what you can't or won't spend on)">
          Steps:
          {PATH_KINDS.map((k) => <label key={k} title={k === "rest" ? REST_HELP : undefined}><input type="checkbox" checked={st.kinds.includes(k)} disabled={run.running} onChange={() => toggleKind(k)} />{KIND_NAMES[k]}</label>)}
        </span>
        <span className="invest-set" title="The most copies or wanted posters to spend on one unit; LLB tiers past it are skipped. Copies in all for each LLB tier: 2 → Lv 105, 3 → 110, 5 → 120, 7 → 130, 10 → 150.">
          Max Posters Spent per unit:
          <span className="seg">{COPY_CHOICES.map(([l, v]) => <button key={l} className={st.copies === v ? "on" : undefined} disabled={run.running} onClick={() => setSt({ copies: v })}>{l}</button>)}</span>
        </span>
        <span className="invest-set" title="Which of your units to test (or click their portraits)">
          Units:
          <span className="seg">{(["all", "field", "pick"] as const).map((u) => <button key={u} className={st.units === u ? "on" : undefined} disabled={run.running} onClick={() => setSt({ units: u })}>{u === "all" ? "All" : u === "field" ? "Field only" : "Picked"}</button>)}</span>
        </span>
        <span className="invest-set" title="Battles per step: more is slower but surer">
          Precision:
          <span className="seg">{(Object.keys(PRECISION) as Precision[]).map((p) => <button key={p} className={st.precision === p ? "on" : undefined} disabled={run.running} onClick={() => setSt({ precision: p, custom: { first: PRECISION[p].first, full: PRECISION[p].full } })}>{PRECISION[p].label}</button>)}
            <button className={st.precision === "custom" ? "on" : undefined} disabled={run.running} onClick={() => setSt({ precision: "custom" })}>Custom</button></span>
          {st.precision === "custom" && (
            <span className="invest-custom" title={`Between ${CUSTOM_BOUNDS.min} and ${CUSTOM_BOUNDS.max.toLocaleString()} battles; steps that look close get the second number in all`}>
              <input type="number" className="num-input sm" min={CUSTOM_BOUNDS.min} max={CUSTOM_BOUNDS.max} step={50} value={st.custom.first} disabled={run.running} aria-label="Battles per step" onChange={(e) => setSt({ custom: { ...st.custom, first: Number(e.target.value) } })} onBlur={() => setSt({ custom: clampCustom(st.custom) })} />
              battles a step,
              <input type="number" className="num-input sm" min={st.custom.first} max={CUSTOM_BOUNDS.max} step={50} value={st.custom.full} disabled={run.running} aria-label="Battles for steps that look close" onChange={(e) => setSt({ custom: { ...st.custom, full: Number(e.target.value) } })} onBlur={() => setSt({ custom: clampCustom(st.custom) })} />
              for close ones
            </span>
          )}
        </span>
        <label className="invest-set" title="Every part of the opponent's builds that isn't confirmed (read from the game or set by hand) counts as maxed: LLB 5, Rumble key, whole Limit Break, cotton candy, potentials, sockets, main special level (the Rumble special and ability stay as entered). Units with stats you typed in stay as they are.">
          <input type="checkbox" checked={st.oppMax} disabled={run.running} onChange={(e) => setSt({ oppMax: e.target.checked })} />Opponent's unknown stats at maximum
        </label>
      </div>
      <div className="invest-bar">
        {run.running
          ? <button className="danger-btn" onClick={stop}>Stop</button>
          : <button className="primary" disabled={!plan.paths.length} onClick={() => void start()}>
              {plan.paths.length ? `▶ Run the test (about ${roundK(est.low)}-${roundK(est.high)} battles)` : "Nothing left to build with these settings"}
            </button>}
        {run.running && <span className="muted small">{run.done.toLocaleString()} / {run.total.toLocaleString()} battles</span>}
        {stale && !run.running && <span className="small warn-text">The teams or settings changed since: run it again.</span>}
      </div>
      {run.error && <p className="error small">{run.error}</p>}
      {r && <InvestResultView db={db} r={r} st={st} setSt={setSt} unit={unit} />}
    </section>
  );
}

function InvestResultView(props: { db: UnitDb; r: InvestResult; st: InvestSettings; setSt: (p: Partial<InvestSettings>) => void; unit: string }) {
  const { db, r, st, setSt, unit } = props;
  const min = MIN_POINTS;
  const thumb = (id: number) => { const u = db.byId.get(id); return u ? <UnitThumb id={u.id} size={24} colorClass={colorClass(u)} /> : null; };
  const next = bestNextSteps(r, min);
  const paths = [...r.paths].sort((a, b) => (st.sort === "place" ? a.place - b.place : b.total.d - a.total.d));
  const little = r.paths.filter((p) => !next.some((x) => x.place === p.place));
  const who = r.side === "atk" ? "attackers" : "defenders";
  return (
    <div className="invest-result">
      <p className="small invest-team">
        {r.metric === "score" ? <>Average score now <b>{Math.round(r.base).toLocaleString()}</b></> : <>Your {who} win <b>{(r.base * 100).toFixed(1)}%</b> now</>}
        {r.team && <> · every tested unit at the end of its steps: <b>{fmtD(r.team, unit)}</b></>}
      </p>
      <div className="invest-viewbar small">
        <span className="seg" role="radiogroup" aria-label="View">
          <button role="radio" aria-checked={st.view === "next"} className={st.view === "next" ? "on" : undefined} onClick={() => setSt({ view: "next" })}>Best next steps</button>
          <button role="radio" aria-checked={st.view === "unit"} className={st.view === "unit" ? "on" : undefined} onClick={() => setSt({ view: "unit" })}>By unit</button>
        </span>
        {st.view === "unit" && (
          <span className="seg" aria-label="Sort">
            <button className={st.sort === "gain" ? "on" : undefined} onClick={() => setSt({ sort: "gain" })}>By gain</button>
            <button className={st.sort === "place" ? "on" : undefined} onClick={() => setSt({ sort: "place" })}>By place</button>
          </span>
        )}
      </div>
      {st.view === "next" ? (
        next.length ? (
          <table className="invest-table small">
            <thead><tr><th>#</th><th>Unit</th><th>Step</th><th>Takes</th><th title="What the step adds, 95% range">Adds</th></tr></thead>
            <tbody>
              {next.map((x, i) => (
                <tr key={`${x.place}-${x.step.label}`}>
                  <td className="muted">{i + 1}</td>
                  <td><span className="invest-unit">{thumb(x.unitId)}<span>{nameOf(db, x.unitId)}</span><span className="muted"> · {placeName(x.place)}</span></span></td>
                  <td title={x.step.kind === "rest" && !x.combined ? REST_HELP : undefined}>{x.combined && <span className="invest-combined" title="No single step of this unit is worth the minimum, but all of them together are">combined</span>}{x.step.label}{x.after.length > 0 && <div className="muted invest-after">after: {x.after.map((a) => a.label).join(", ")}</div>}</td>
                  <td className="muted">{x.step.cost}</td>
                  <td className="good-text">{fmtD(x.delta, unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="small">No step adds {min}{unit} or more here.</p>
      ) : (
        <div className="invest-paths">
          {paths.map((p) => (
            <div key={p.place} className="invest-path">
              <div className="invest-path-head small">
                <span className="invest-unit">{thumb(p.unitId)}<b>{nameOf(db, p.unitId)}</b><span className="muted"> · {placeName(p.place)}</span></span>
                <span className={p.total.d > 0 && matters(p.total, min) ? "good-text" : "muted"}>all steps: {fmtD(p.total, unit)}</span>
                {p.steps.some((s) => s.copies) && <span className="muted">({p.steps.reduce((a, s) => a + s.copies, 0)} copies in all)</span>}
              </div>
              <ol className="invest-steps small">
                {p.steps.map((s, k) => {
                  const d = p.deltas[k]!;
                  const ok = d.d > 0 && matters(d, min);
                  return (
                    <li key={k} className={ok ? undefined : "faint"} title={s.kind === "rest" ? REST_HELP : undefined}>
                      <span>{s.label}</span><span className="muted">{s.cost}</span><span className={ok ? "good-text" : undefined}>{fmtD(d, unit)}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}
      {st.view === "next" && little.length > 0 && <p className="muted small">Little effect: {little.map((p) => nameOf(db, p.unitId)).join(", ")}.</p>}
      {r.done.length > 0 && <p className="muted small">Nothing left to build (with these steps): {r.done.map((id) => nameOf(db, id)).join(", ")}.</p>}
      {r.fixed.length > 0 && <p className="muted small">Not tested (typed-in stats or special customizations): {r.fixed.map((id) => nameOf(db, id)).join(", ")}.</p>}
      {r.leftOut.length > 0 && <p className="muted small">Left out: {r.leftOut.map((id) => nameOf(db, id)).join(", ")}.</p>}
      <p className="muted small">
        {r.battles.toLocaleString()} battles. Each step is measured on top of the ones before it in its unit's path, so a
        unit's steps add up to its total; the ± is the luck left in each difference.
      </p>
    </div>
  );
}

/** The generator's fully built box: what the best team's units need, from their box builds. */
export function InvestNeeds(props: { db: UnitDb; needs: { unitId: number; parts: DiffPart[] }[] }) {
  const { db } = props;
  const list = props.needs.filter((n) => n.parts.length);
  const copies = list.reduce((a, n) => a + n.parts.reduce((b, p) => b + p.copies, 0), 0);
  if (!list.length) return <p className="small">This team needs no investment: your box already has every unit fully built.</p>;
  return (
    <div className="invest-needs small">
      <b>It needs{copies ? ` (${copies} ${copies === 1 ? "copy" : "copies"} in all)` : ""}:</b>
      <ul>
        {list.map((n) => {
          const u = db.byId.get(n.unitId);
          return (
            <li key={n.unitId}>
              {u && <UnitThumb id={u.id} size={22} colorClass={colorClass(u)} />}
              <span><b>{nameOf(db, n.unitId)}:</b> {n.parts.map((p) => p.text).join(" · ")}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
