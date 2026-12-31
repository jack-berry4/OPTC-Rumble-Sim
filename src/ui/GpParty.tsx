/**
 * The full Grand Party (docs/GP_FULL_PLAN.md, user 2026-12-01): One match / Full GP switch, the 3 matches (your teams
 * and theirs in order, swapping places, hidden teams, each team's launch plan), full GP runs and their results, and
 * the saved GP parties (3 teams + leader, "RSG1." codes).
 */
import { useState } from "react";
import type { UnitDb } from "../data/unitDb";
import { GP_BATTLE_S, launchShort } from "../engine/gp";
import { decodeParty, encodeParty, GP_MATCHES, sidePlayable, sideProblems, swapTeams, teamLabel, teamPlayable, type GpPlan, type GpSetup, type GpSideParty, type SavedGpParty } from "../engine/gpParty";
import type { GpAt, Side, TeamConfig } from "../engine/types";
import { gpRunSummary, type GpRunSummary } from "../sim/gpRunSummary";
import type { GpRunState } from "./gpRunStore";
import { colorClass } from "./TeamEditor";
import { UnitThumb } from "./UnitThumb";
import "./gpParty.css";

export { battlesPerRun, DEFAULT_GP_RUN, type GpRunOptions } from "./gpRunOptions";
import { battlesPerRun, type GpRunOptions } from "./gpRunOptions";

const pct = (p: number) => `${Math.round(p * 100)}%`;
const planAt = (p: GpPlan | null | undefined): GpAt => (p == null || p === "best" ? 0 : p);
const SIDE_WORD: Record<Side, string> = { atk: "Your", def: "Their" };

/** A team's units as small portraits (the leader marked). */
export function MiniTeam(props: { db: UnitDb; team: TeamConfig; leaderPlace?: number; hidden?: boolean }) {
  const ms = props.team.members;
  if (props.hidden && !teamPlayable(props.team)) {
    return <span className="gp-mini hidden-team" title="Hidden in the game: only the leader is shown, if it's on this team">{ms.map((m, i) => (m ? <Thumb key={i} db={props.db} id={m.unitId} lead={i === props.leaderPlace} /> : <span key={i} className="gp-mini-q">?</span>))}</span>;
  }
  return (
    <span className="gp-mini">
      {ms.slice(0, 8).map((m, i) => (m ? <Thumb key={i} db={props.db} id={m.unitId} lead={i === props.leaderPlace} bench={i >= 5} /> : <span key={i} className={`gp-mini-empty ${i >= 5 ? "bench" : ""}`} />))}
    </span>
  );
}
function Thumb(props: { db: UnitDb; id: number; lead?: boolean; bench?: boolean }) {
  const r = props.db.byId.get(props.id);
  if (!r) return <span className="gp-mini-empty" />;
  return (
    <span className={`gp-mini-unit ${props.lead ? "lead" : ""} ${props.bench ? "bench" : ""}`} title={`${r.name}${props.lead ? " (GP leader)" : ""}`}>
      <UnitThumb id={r.id} size={26} colorClass={colorClass(r)} />
      {props.lead && <span className="gp-crown" aria-label="GP leader">♛</span>}
    </span>
  );
}

/**
 * When a team launches its GP special in its match, in the full GP runs (user 2026-12-01: spelled out, with a label,
 * not "Special: ASAP").
 */
function PlanSelect(props: { value: GpPlan | null | undefined; onChange: (v: GpPlan | null) => void; side: Side; found?: GpAt | null; match: number }) {
  const v = props.value ?? null;
  const times = Array.from({ length: 9 }, (_, i) => (i + 1) * 10).filter((t) => t < GP_BATTLE_S);
  return (
    <label className={`gp-plan-pick ${props.side}`}>
      <span>{SIDE_WORD[props.side]} GP special</span>
      <select className="gp-plan" value={v === null ? "" : String(v)} onChange={(e) => props.onChange(e.target.value === "" ? null : e.target.value === "never" || e.target.value === "best" ? e.target.value : Number(e.target.value))}
        aria-label={`${SIDE_WORD[props.side]} GP special in match ${props.match + 1}`}
        title={`When ${props.side === "atk" ? "your" : "their"} GP special goes off in match ${props.match + 1} when you Run the GP. Not launched: it's saved for the next match (charge carries over, at most 100%).${props.side === "def" ? ' "Like the game\'s opponent": once full, at once in match 3 or when they are behind in matches won; otherwise each KO has a chance to set it off (level: 20% when your unit falls, 30% when theirs does; ahead: 40% when theirs does). "The time worst for you": Run the GP first tries every time for them and uses the one you win least against.' : ""}`}>
        <option value="">{props.side === "def" ? "like the game's opponent" : "as soon as it's full"}</option>
        {props.side === "def" && <option value="0">as soon as it's full</option>}
        {props.side === "def" && <option value="best">the time worst for you{v === "best" && props.found !== undefined ? ` (${launchShort(props.found ?? 0)})` : ""}</option>}
        {times.map((t) => <option key={t} value={t}>once full, from {t} s on</option>)}
        <option value="never">never: save it for the next match</option>
      </select>
    </label>
  );
}

export function GpPartyPanel(props: {
  db: UnitDb;
  setup: GpSetup;
  onSetup: (s: GpSetup) => void;
  run: GpRunState;
  runKey: string;
  runOpts: GpRunOptions;
  onRunOpts: (o: GpRunOptions) => void;
  onRun: () => void;
  onStop: () => void;
  /** Battles per second measured on this device (for the time estimate), if known. */
  speed?: number;
  onUseCharge: (start: { atk: number; def: number }) => void;
  saved: SavedGpParty[];
  onSaved: (list: SavedGpParty[]) => void;
  onNotice: (s: string) => void;
}) {
  const { db, setup } = props;
  const [reorderTheirs, setReorderTheirs] = useState(false);
  const full = setup.view === "full";
  const k = setup.match;
  const setSide = (side: Side, s: GpSideParty) => props.onSetup({ ...setup, [side]: s });
  const swap = (side: Side, i: number, j: number) => setSide(side, swapTeams(setup[side], i, j));
  const setPlan = (side: Side, i: number, v: GpPlan | null) => setSide(side, { ...setup[side], plan: Array.from({ length: GP_MATCHES }, (_, j) => (j === i ? v : setup[side].plan?.[j] ?? null)) });
  const problems = [...sideProblems(db, setup.atk, "atk"), ...sideProblems(db, setup.def, "def")];
  const hiddenUnplayable = setup.def.teams.map((_, i) => !!setup.def.hidden?.[i] && !sidePlayable(setup.def, i));
  const unplayable = Array.from({ length: GP_MATCHES }, (_, i) => !teamPlayable(setup.atk.teams[i]) || (!setup.def.hidden?.[i] && !teamPlayable(setup.def.teams[i])));
  const emptyMatch = unplayable.findIndex(Boolean);
  const res = props.run.summary?.gpRun ? gpRunSummary(props.run.summary.gpRun) : undefined;
  const stale = !!res && props.run.key !== props.runKey;
  const leaderAt = (side: Side, i: number) => (setup[side].leader?.at?.team === i ? setup[side].leader!.at!.place : undefined);
  const plans = (side: Side) => setup[side].plan?.filter((p) => p != null).length ?? 0;

  return (
    <section className="card gp-party">
      <div className="gp-party-head">
        <div className="seg" role="radiogroup" aria-label="Grand Party view">
          <button role="radio" aria-checked={!full} className={!full ? "on" : ""} onClick={() => props.onSetup({ ...setup, view: "one" })} title="One match of the GP: the battle, win rate and team generator for it">One match</button>
          <button role="radio" aria-checked={full} className={full ? "on" : ""} onClick={() => props.onSetup({ ...setup, view: "full" })} title="All 3 matches: GP special charge carries over, 2 wins of 3 win the GP">Full GP (3 matches)</button>
        </div>
        <span className="muted small">{full ? "All 3 matches in a row: 2 wins of 3 win the GP, and GP special charge carries over." : "One match of your Grand Party at a time."}</span>
      </div>

      {/* the match the team editors below are for: the one thing to always see (user 2026-12-01) */}
      <div className="gp-tabs" role="tablist" aria-label="Match the teams below are for">
        {Array.from({ length: GP_MATCHES }, (_, i) => {
          const r = res && !stale ? res.match[i] : undefined;
          return (
            <button key={i} role="tab" aria-selected={i === k} className={`gp-tab ${i === k ? "on" : ""}`} onClick={() => props.onSetup({ ...setup, match: i })}
              title={`Edit match ${i + 1}'s teams below${full ? "" : " (and run its battle, win rate and team generator)"}`}>
              <span className="gp-tab-n">Match {i + 1}</span>
              <span className="gp-tab-teams">{teamLabel(db, setup.atk.teams[i])} <span className="muted">vs</span> {teamLabel(db, setup.def.teams[i], setup.def.hidden?.[i])}</span>
              {r ? <span className="gp-tab-win">win {pct(r.win)}</span> : unplayable[i] ? <span className="gp-tab-warn">needs teams</span> : null}
            </button>
          );
        })}
      </div>
      <p className="gp-editing" role="status">
        <span aria-hidden>✎</span> The teams below are <b>match {k + 1}</b>: your team {k + 1} against their team {k + 1}.
        {!full && " The battle, win rate and team generator are for this match."}
      </p>

      {!full && k > 0 && res && !stale && (
        <p className="small gp-carry">
          Going into match {k + 1} in the last full GP run: your special {pct(res.match[k]!.inAtk / 100)}, theirs {pct(res.match[k]!.inDef / 100)} on average.{" "}
          <button className="link" onClick={() => props.onUseCharge({ atk: Math.round(res.match[k]!.inAtk), def: Math.round(res.match[k]!.inDef) })}>Use as the charge before the battle</button>
        </p>
      )}

      <details className="gp-order">
        <summary>
          <b>{full ? "Order, GP specials and hidden teams" : "Order and hidden teams"}</b>{" "}
          <span className="muted small">
            {full ? `swap teams between matches${plans("atk") + plans("def") ? `, ${plans("atk") + plans("def")} special plan${plans("atk") + plans("def") === 1 ? "" : "s"} set` : ", when each GP special goes off"}` : "swap teams between matches"}
            {setup.def.hidden?.some(Boolean) ? `, ${setup.def.hidden.filter(Boolean).length} hidden` : ""}
          </span>
        </summary>
        {full && (
          <p className="muted small gp-order-note">
            <b>GP special</b>: when that team launches its GP special in its match when you <b>Run the GP</b>. A special that
            isn't launched is saved for the next match (charge carries over, at most 100%). For one battle or the win rate
            of a single match, the <b>GP specials</b> box under Battle sets it instead (auto special or launch pins).
          </p>
        )}
        <ol className="gp-matches">
          {Array.from({ length: GP_MATCHES }, (_, i) => (
            <li key={i} className={`gp-match ${i === k ? "current" : ""}`}>
              <div className="gp-match-top">
                <button className={`gp-match-name ${i === k ? "on" : ""}`} onClick={() => props.onSetup({ ...setup, match: i })} title="Edit this match's teams below">Match {i + 1}{i === k ? " · editing" : ""}</button>
              </div>
              <div className="gp-match-row">
                <span className="gp-side atk">
                  <span className="gp-moves">
                    <button className="icon-btn" disabled={i === 0} onClick={() => swap("atk", i, i - 1)} aria-label={`Move your team ${i + 1} up`} title="Swap with the team above (its leader, plan and builds go with it)">↑</button>
                    <button className="icon-btn" disabled={i === GP_MATCHES - 1} onClick={() => swap("atk", i, i + 1)} aria-label={`Move your team ${i + 1} down`} title="Swap with the team below">↓</button>
                  </span>
                  <MiniTeam db={db} team={setup.atk.teams[i]!} leaderPlace={leaderAt("atk", i)} />
                </span>
                <span className="gp-vs muted">vs</span>
                <span className="gp-side def">
                  <MiniTeam db={db} team={setup.def.teams[i]!} hidden={setup.def.hidden?.[i]} leaderPlace={leaderAt("def", i)} />
                  {reorderTheirs && (
                    <span className="gp-moves">
                      <button className="icon-btn" disabled={i === 0} onClick={() => swap("def", i, i - 1)} aria-label={`Move their team ${i + 1} up`}>↑</button>
                      <button className="icon-btn" disabled={i === GP_MATCHES - 1} onClick={() => swap("def", i, i + 1)} aria-label={`Move their team ${i + 1} down`}>↓</button>
                    </span>
                  )}
                </span>
              </div>
              <div className="gp-match-opts small">
                {full && <PlanSelect side="atk" match={i} value={setup.atk.plan?.[i]} onChange={(v) => setPlan("atk", i, v)} />}
                {full && <PlanSelect side="def" match={i} value={setup.def.plan?.[i]} found={setup.def.planFound?.[i]} onChange={(v) => setPlan("def", i, v)} />}
                <label className="check-row" title="The game shows this team as ??? (only its leader, if it's on it). Fill in a guess in the editor below to play it.">
                  <input type="checkbox" checked={!!setup.def.hidden?.[i]} onChange={(e) => setSide("def", { ...setup.def, hidden: Array.from({ length: GP_MATCHES }, (_, j) => (j === i ? e.target.checked : !!setup.def.hidden?.[j])) })} />
                  their team is hidden
                </label>
              </div>
            </li>
          ))}
        </ol>
        <label className="check-row small"><input type="checkbox" checked={reorderTheirs} onChange={(e) => setReorderTheirs(e.target.checked)} /> Reorder their teams too</label>
      </details>
      {problems.length > 0 && (problems.length <= 3
        ? <ul className="gp-problems small">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        : <details className="mini gp-problems-box"><summary className="small warn-text">{problems.length} problems with the teams (the game wouldn't allow these)</summary><ul className="gp-problems small">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></details>)}

      {full && (
        <>
          <GpRunBar {...props} blocked={emptyMatch >= 0 ? `Match ${emptyMatch + 1} needs a team on both sides (pick it above and fill it in below).` : hiddenUnplayable.some(Boolean) ? `Their team ${hiddenUnplayable.map((h, i) => (h ? i + 1 : 0)).filter(Boolean).join(" and ")} is hidden: put a guess in it (pick that match above) to play it.` : undefined} />
          {res && <GpRunView res={res} stale={stale} db={db} setup={setup} onSetup={props.onSetup} />}
        </>
      )}
      <GpParties {...props} />
    </section>
  );
}

function GpRunBar(props: { run: GpRunState; runOpts: GpRunOptions; onRunOpts: (o: GpRunOptions) => void; onRun: () => void; onStop: () => void; speed?: number; blocked?: string }) {
  const o = props.runOpts;
  const per = battlesPerRun(o);
  const battles = per * o.runs;
  const est = props.speed ? battles / props.speed : undefined;
  const r = props.run;
  const elapsed = r.t0 ? (performance.now() - r.t0) / 1000 : 0;
  const left = r.running && r.done > 0 ? (elapsed / r.done) * (r.total - r.done) : undefined;
  return (
    <div className="gp-runbar">
      <label title="GP runs: each plays match 1, 2 and 3 in a row, the charge carrying over">GP runs <input type="number" min={20} step={50} value={o.runs} onChange={(e) => props.onRunOpts({ ...o, runs: Math.max(20, Number(e.target.value) || 20) })} /></label>
      <label title="Your order only; also with your last two teams swapped after match 1 (the game lets you), picking whichever is better for how match 1 went; or also each of your teams first (every order)">
        Orders{" "}
        <select value={o.orders} onChange={(e) => props.onRunOpts({ ...o, orders: e.target.value as GpRunOptions["orders"] })}>
          <option value="fixed">your order</option>
          <option value="swap">+ swap after match 1</option>
          <option value="all">every order</option>
        </select>
      </label>
      <label className="check-row" title="Also play each match with your GP special never launched in it (the restart case)"><input type="checkbox" checked={o.noSpecial} onChange={(e) => props.onRunOpts({ ...o, noSpecial: e.target.checked })} /> no-special rates</label>
      {r.running
        ? <button className="danger-btn" onClick={props.onStop}>Stop</button>
        : <button className="primary big" disabled={!!props.blocked} onClick={props.onRun} title={props.blocked}>▶ Run the GP</button>}
      <span className="muted small">
        {r.running ? `${r.done.toLocaleString()} / ${r.total.toLocaleString()} runs${left != null ? `, about ${fmtTime(left)} left` : ""}` : `${battles.toLocaleString()} battles${est ? `, about ${fmtTime(est)}` : ""}`}
      </span>
      {props.blocked && <p className="small warn-text">{props.blocked}</p>}
      {r.error && <p className="error small">{r.error}</p>}
    </div>
  );
}
export const fmtTime = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

function GpRunView(props: { res: GpRunSummary; stale: boolean; db: UnitDb; setup: GpSetup; onSetup: (s: GpSetup) => void }) {
  const { res, setup } = props;
  const names = (order: number[]) => order.map((t) => `T${t + 1}`).join(" · ");
  const useOrder = (order: number[]) => {
    // your teams put in this order (team order[k] plays match k); the leader and plans go with them
    let s = setup.atk;
    const cur = [0, 1, 2];
    for (let k = 0; k < GP_MATCHES; k++) {
      const at = cur.indexOf(order[k]!);
      if (at !== k) { s = swapTeams(s, k, at); [cur[k], cur[at]] = [cur[at]!, cur[k]!]; }
    }
    props.onSetup({ ...setup, atk: s });
  };
  const bars = [["3–0", "w3"], ["2–1", "w2"], ["1–2", "l2"], ["0–3", "l3"]] as const;
  const counts = [res.byCount[3]!, res.byCount[2]!, res.byCount[1]!, res.byCount[0]!];
  return (
    <div className={`gp-results ${props.stale ? "stale" : ""}`}>
      {props.stale && <p className="small warn-text">The teams changed since this run: run the GP again.</p>}
      <div className="gp-headline">
        <span className="gp-big">{pct(res.gp)}</span>
        <span>win the GP <span className="muted small">± {pct(res.gpMargin)}, {res.n.toLocaleString()} runs, your order as it is</span></span>
      </div>
      <div className="gp-split" role="img" aria-label={bars.map(([l], i) => `${l}: ${pct(counts[i]!)}`).join(", ")}>
        {bars.map(([l, c], i) => counts[i]! > 0 && <span key={l} className={`gp-split-part ${c}`} style={{ flexGrow: counts[i]! }} title={`${l}: ${pct(counts[i]!)}`}>{counts[i]! >= 0.08 ? `${l} ${pct(counts[i]!)}` : ""}</span>)}
      </div>
      {res.withSwap && (
        <p className="small">
          Swapping your last two teams after match 1 when it's better for how match 1 went: <b>{pct(res.withSwap.gp)}</b>
          <span className="muted"> (swapped in {pct(res.withSwap.swapShare)} of runs; deciding from these same runs reads a little high)</span>
        </p>
      )}
      {res.fixedOrders && (
        <details className="mini">
          <summary>Every order of your teams <span className="muted small">best: {names(res.fixedOrders[0]!.order)} {pct(res.fixedOrders[0]!.gp)}</span></summary>
          <table className="gp-orders small">
            <thead><tr><th>Matches 1 · 2 · 3</th><th>Win the GP</th><th /></tr></thead>
            <tbody>
              {res.fixedOrders.map((o) => (
                <tr key={o.order.join()}>
                  <td>{names(o.order)}</td><td>{pct(o.gp)}</td>
                  <td>{o.order.join() !== "0,1,2" && <button className="link" onClick={() => useOrder(o.order)}>use this order</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {res.firsts && <p className="muted small">With the swap after match 1 decided well: {res.firsts.map((f) => `T${f.first + 1} first ${pct(f.gp)}`).join(", ")}.</p>}
        </details>
      )}
      <details className="mini" open>
        <summary>Per match</summary>
        <table className="gp-per-match small">
          <thead>
            <tr><th>Match</th><th title="Won in the GP runs (± 95%)">Win</th><th title="Played in the game (match 3 only after a 1-1)">Played</th><th title="Your GP special's charge in → out (average)">Your charge</th><th title="Their GP special's charge in → out (average)">Theirs</th><th title="Runs where you launched your special in this match">Launched</th>{res.match[0]!.noSpecial != null && <th title="Your special never launched in this match (restart case); theirs still goes off">No special</th>}</tr>
          </thead>
          <tbody>
            {res.match.map((m, i) => (
              <tr key={i}>
                <td>{i + 1} <span className="muted">· {launchShort(planAt(setup.atk.plan?.[i]))}{setup.def.plan?.[i] != null && <> / theirs {launchShort(setup.def.plan[i] === "best" ? setup.def.planFound?.[i] ?? 0 : planAt(setup.def.plan[i]))}</>}</span></td>
                <td>{pct(m.win)} <span className="muted">± {pct(m.margin)}</span></td>
                <td>{pct(m.played)}</td>
                <td>{Math.round(m.inAtk)}% → {Math.round(m.outAtk)}%</td>
                <td>{Math.round(m.inDef)}% → {Math.round(m.outDef)}%</td>
                <td>{pct(m.launched)}</td>
                {m.noSpecial != null && <td>{pct(m.noSpecial)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">Charge carries over at most 100%. A special not launched in a match is saved for the next one. {res.simsPer.toFixed(1)} battles per run.</p>
      </details>
    </div>
  );
}

/** Saved GP parties: one side's 3 teams + leader (+ hidden teams), saved here or shared as a code. */
function GpParties(props: { db: UnitDb; setup: GpSetup; onSetup: (s: GpSetup) => void; saved: SavedGpParty[]; onSaved: (l: SavedGpParty[]) => void; onNotice: (s: string) => void }) {
  const { db, setup } = props;
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string>();
  const save = (side: Side) => {
    const title = prompt(`Name for ${side === "atk" ? "your" : "their"} GP party`, `${side === "atk" ? "My" : "Opponent"} GP: ${setup[side].teams.map((t, i) => teamLabel(db, t, setup[side].hidden?.[i])).join(", ")}`);
    if (title == null) return;
    const now = Date.now();
    props.onSaved([{ id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: now, title: title.trim() || "GP party", authors: [], party: setup[side] }, ...props.saved].slice(0, 100));
    props.onNotice("GP party saved.");
  };
  const load = (side: Side, p: GpSideParty) => { props.onSetup({ ...setup, [side]: { ...p, teams: p.teams.map((t) => ({ ...t, maxCc: setup[side].teams[0]?.maxCc ?? t.maxCc })) } }); props.onNotice(`Loaded into ${side === "atk" ? "your" : "their"} side.`); };
  const copy = (p: SavedGpParty | { title: string; authors: string[]; party: GpSideParty }) => { void navigator.clipboard?.writeText(encodeParty(p)); props.onNotice("Code copied."); };
  return (
    <details className="mini gp-parties">
      <summary>Saved GP parties <span className="muted small">({props.saved.length})</span></summary>
      <div className="gp-parties-actions small">
        <button onClick={() => save("atk")}>Save your 3 teams</button>
        <button onClick={() => save("def")}>Save their 3 teams</button>
        <button className="link" onClick={() => copy({ title: "My GP party", authors: [], party: setup.atk })}>Copy your code</button>
        <button className="link" onClick={() => copy({ title: "Opponent GP party", authors: [], party: setup.def })}>Copy their code</button>
      </div>
      <div className="gp-parties-paste small">
        <input value={code} onChange={(e) => { setCode(e.target.value); setErr(undefined); }} placeholder="Paste a GP party code (RSG1.…)" aria-label="GP party code" />
        {(["atk", "def"] as const).map((side) => (
          <button key={side} disabled={!code.trim()} onClick={() => { try { load(side, decodeParty(code, db).party); setCode(""); } catch (e) { setErr((e as Error).message); } }}>{side === "atk" ? "Load as yours" : "Load as theirs"}</button>
        ))}
        {err && <span className="error">{err}</span>}
      </div>
      {props.saved.length > 0 && (
        <ul className="gp-parties-list">
          {props.saved.map((s) => (
            <li key={s.id}>
              <div className="gp-parties-title"><b>{s.title}</b> <span className="muted small">{new Date(s.savedAt).toLocaleDateString()}</span></div>
              <div className="gp-parties-teams">{s.party.teams.map((t, i) => <MiniTeam key={i} db={db} team={t} hidden={s.party.hidden?.[i]} leaderPlace={s.party.leader?.at?.team === i ? s.party.leader.at.place : undefined} />)}</div>
              <div className="small">
                <button className="link" onClick={() => load("atk", s.party)}>load as yours</button>{" · "}
                <button className="link" onClick={() => load("def", s.party)}>load as theirs</button>{" · "}
                <button className="link" onClick={() => copy(s)}>copy code</button>{" · "}
                <button className="link" onClick={() => { if (confirm(`Delete "${s.title}"?`)) props.onSaved(props.saved.filter((x) => x.id !== s.id)); }}>delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
