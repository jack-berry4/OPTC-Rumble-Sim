/**
 * Grand Party UI (docs/PLAN_MODES.md section 1), kept simple for now (user, 2026-11-30): each team picks a GP leader;
 * the season's rules and boosted leaders come from the game's data; in a battle each team's GP special charges (past
 * 100% too) and the user launches it with pins on the battle's timeline.
 */
import { useRef, useState } from "react";
import type { Condition, UnitRecord } from "../data/schema";
import type { UnitDb } from "../data/unitDb";
import { effectLines } from "../data/rumbleText";
import { boostedLeadersText, leaderCondText, burstConditionText, burstNeed, burstUses, byClock, chargeText, discreteNeed, gpAbility, gpBurst, gpCondition, launchOptions, launchShort, launchText, leaderBoost, seasonAt, seasonLabel, type GpSeasonRules, type GpSeasonsFile } from "../engine/gp";
import { sweepSummary, type GpSweepStats } from "../engine/gpSweep";
import { shortName } from "../engine/team";
import type { GpLeaderConfig, MemberConfig, Side, TeamConfig } from "../engine/types";
import type { GpSideParty } from "../engine/gpParty";
import type { SimResult } from "../sim/types";
import { colorClass, FloatingPop, UnitSearch, UnitSettings } from "./TeamEditor";
import { rumbleStats } from "../engine/stats";
import { UnitThumb } from "./UnitThumb";
import { Typed } from "./Typed";
import { usePersistedFlag } from "./persist";

const SIDE_LABEL: Record<Side, string> = { atk: "Your team", def: "Opponent" };
const LEVELS = [1, 2, 3, 4, 5];

/** What the app keeps for Grand Party: the season (undefined = the one in effect today) and each team's launch pins. */
export interface GpState {
  season?: number;
  pins: Record<Side, number[]>;
  /** Each team's GP special charge before the battle, in % of its requirement (user 2026-12-01: 0 by default, at most
   *  100); the same in one battle, the win rate and the team generator. */
  start?: Record<Side, number>;
  /** "Auto special" per team (user 2026-12-01): the GP special goes off as soon as it's full, in every battle (one
   *  battle, the win rate, the team generator); editing that team's launch pins unticks it. */
  auto?: Record<Side, GpAuto>;
  /** Find the best time to launch your GP special (user 2026-12-01: on by default): win rate and team generator,
   *  trying "as soon as full", "never" and every `every` seconds. */
  opt?: { on: boolean; every: number };
}
/** `start`: the charge before the battle kept here by an earlier version (now GpState.start). */
export interface GpAuto { on: boolean; start?: number }
export const NO_AUTO: Record<Side, GpAuto> = { atk: { on: false }, def: { on: false } };
export const DEFAULT_OPT = { on: true, every: 10 };
/** The timing search's step choices (seconds). */
export const OPT_STEPS = [1, 2, 5, 10, 15, 20];
export const NO_PINS: Record<Side, number[]> = { atk: [], def: [] };

/** The leader slot shown with a team in Grand Party mode. */
export function LeaderSlot(props: { db: UnitDb; team: TeamConfig; side: Side; season?: GpSeasonRules; party?: { side: GpSideParty; match: number }; onChange: (l: GpLeaderConfig | undefined) => void }) {
  const { db, team } = props;
  const l = team.leader;
  const rec = l ? db.byId.get(l.member.unitId) : undefined;
  const [picking, setPicking] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const loaded = rec && db.hasDetail(rec.id);
  const hasGp = loaded && !!rec.kit.gpSpecials?.length;
  const lb = leaderBoost(loaded ? rec : undefined, props.season, l?.boost);
  const c = loaded ? gpCondition(rec, l) : undefined;
  const need = burstNeed(c, lb.reqCutPct);
  const uses = hasGp ? burstUses(rec, l!, lb.extraUses) : 0;
  // the requirement and uses without the boost (hovering a boosted leader's requirement shows them)
  // which of the rules' boosts matched (the BOOSTED hover, user 2026-12-01)
  const why = lb.parts.map((i) => props.season?.parts[i]).filter((p) => !!p).map((p) => `if the leader is ${leaderCondText(p.when)}`);
  const plain = hasGp && lb.boosted ? `Without the boost: ${burstConditionText(c, burstNeed(c, 0))} · ${burstUses(rec, l!, 0)} use${burstUses(rec, l!, 0) === 1 ? "" : "s"}` : undefined;
  const keep = { abilityLevel: l?.abilityLevel, burstLevel: l?.burstLevel, boost: l?.boost };
  const party = props.party;
  // the full GP (user 2026-12-01): the leader is one of the side's 24 units, unless "isn't on the teams" is ticked
  const where = (id: number) => { if (!party) return undefined; for (let k = 0; k < party.side.teams.length; k++) { const p = party.side.teams[k]!.members.findIndex((m) => m?.unitId === id); if (p >= 0) return { team: k, place: p }; } return undefined; };
  const pick = (m: MemberConfig, at?: { team: number; place: number }) => {
    const on = at ?? where(m.unitId);
    if (party) props.onChange(on ? { ...keep, member: { ...(party.side.teams[on.team]!.members[on.place] ?? m) }, at: on } : { ...keep, member: { ...m }, free: true });
    else props.onChange({ ...keep, member: { ...m } });
  };
  const members = team.members.filter((m): m is MemberConfig => !!m);
  const linked = !!party && !!l && !l.free;

  return (
    <div ref={anchor} className={`leader-slot ${lb.boosted ? "boosted" : ""}`}>
      <div className="leader-head">
        <span className="leader-label" title="Grand Party leader: its GP ability works for the whole team, and you launch its GP special. It can be on the team or not.">GP leader</span>
        {rec ? (
          <button className="unit-icon" style={{ width: 56, height: 56 }} title={`#${rec.id} ${rec.name} (click to change)`} onClick={() => setPicking(true)}>
            <UnitThumb id={rec.id} size={56} colorClass={colorClass(rec)} />
          </button>
        ) : (
          <button className="slot-empty leader-empty" title="Pick the GP leader" onClick={() => setPicking(true)}><span>+</span><small>Leader</small></button>
        )}
        <div className="leader-info">
          {rec && <div className="unit-title" title={rec.name}>{shortName(rec.name)}{lb.boosted && <span className="boost-badge" title={`${lb.forced ? "Boosted by your choice (the rules don't boost it)" : `Boosted leader${props.season?.name ? ` (your rule set “${props.season.name}”)` : " this season"}`}${why.length ? ` — ${lb.forced ? "copied from the boost " : "matched the boost "}${why.join("; ")}` : ""}: special needs ${lb.reqCutPct}% less, ${lb.extraUses >= 0 ? "+" : ""}${lb.extraUses} use${Math.abs(lb.extraUses) === 1 ? "" : "s"}, and the team's stat boosts`}>BOOSTED</span>}</div>}
          {rec && !loaded && <div className="muted small">loading…</div>}
          {loaded && !hasGp && <div className="error small">This unit has no Grand Party data.</div>}
          {hasGp && (
            <div className="leader-levels">
              <label title="GP ability level">Ability <select value={l!.abilityLevel ?? 5} onChange={(e) => props.onChange({ ...l!, abilityLevel: Number(e.target.value) })}>{LEVELS.map((v) => <option key={v} value={v}>{v === 5 ? "5 (max)" : v}</option>)}</select></label>
              <label title="GP special level">Special <select value={l!.burstLevel ?? 5} onChange={(e) => props.onChange({ ...l!, burstLevel: Number(e.target.value) })}>{LEVELS.map((v) => <option key={v} value={v}>{v === 5 ? "5 (max)" : v}</option>)}</select></label>
            </div>
          )}
          {hasGp && (
            <label className="check-row small" title={lb.bySeason
              ? "The season boosts this leader (requirement cut, extra use, the team's stat boosts). Untick to play it without the boost."
              : "Give this leader the season's leader boost (requirement cut, extra use, the team's stat boosts) even though the season doesn't boost it"}>
              <input type="checkbox" checked={lb.boosted} onChange={(e) => props.onChange({ ...l!, boost: lb.bySeason ? (e.target.checked ? undefined : false) : (e.target.checked || undefined) })} />
              Boost this leader{lb.bySeason && <span className="muted"> (the season boosts it)</span>}
            </label>
          )}
          {hasGp && <div className="muted small" title={plain ?? "What fills the GP special"}><Typed text={burstConditionText(c, need)} /> · {uses} use{uses === 1 ? "" : "s"}</div>}
        </div>
        {l && <button className="slot-x" title="No leader" onClick={() => props.onChange(undefined)}>×</button>}
      </div>
      {party && (
        <div className="leader-quick leader-teams" title="The game's GP leader is one of the 24 units of your 3 teams: pick it here (it keeps that unit's build)">
          {party.side.teams.map((t, k) => (
            <span key={k} className="leader-team-row">
              <span className={`muted small ${k === party.match ? "here" : ""}`}>T{k + 1}</span>
              {t.members.map((m, p) => {
                const r = m ? db.byId.get(m.unitId) : undefined;
                return r ? (
                  <button key={p} className={`mini-thumb ${l && !l.free && l.at?.team === k && l.at.place === p ? "on" : ""}`} title={`${r.name} (team ${k + 1})`} onClick={() => pick(m!, { team: k, place: p })}>
                    <UnitThumb id={r.id} size={22} colorClass={colorClass(r)} />
                  </button>
                ) : null;
              })}
            </span>
          ))}
          {l && (
            <label className="check-row small" title="The game makes the leader one of your units. Tick to use a leader that isn't on these teams, or one with a build of its own">
              <input type="checkbox" checked={!!l.free} onChange={(e) => { if (e.target.checked) props.onChange({ ...l, free: true, at: undefined }); else pick(l.member); }} />
              Leader isn't on the teams / has its own build
            </label>
          )}
        </div>
      )}
      {!party && members.length > 0 && (
        <div className="leader-quick" title="Use one of the team's units as the leader (same build)">
          <span className="muted small">From the team:</span>
          {members.map((m, i) => {
            const r = db.byId.get(m.unitId);
            return r ? (
              <button key={i} className={`mini-thumb ${l?.member.unitId === m.unitId ? "on" : ""}`} title={`${r.name}`} onClick={() => pick(m)}>
                <UnitThumb id={r.id} size={26} colorClass={colorClass(r)} />
              </button>
            ) : null;
          })}
        </div>
      )}
      {loaded && l && linked && <div className="muted small">Build: the unit's on team {(l.at?.team ?? 0) + 1} (edit it there). ATK {Math.round(rumbleStats(rec, l.member, team.maxCc).atk).toLocaleString()}</div>}
      {loaded && l && !linked && (
        <details className="mini">
          <summary title="The leader's own build: GP specials that hit for the leader's ATK use it">Leader's build <span className="muted small">ATK {Math.round(rumbleStats(rec, l.member, team.maxCc).atk).toLocaleString()}</span></summary>
          <UnitSettings db={db} unit={rec} member={l.member} team={{ ...team, members: [l.member] }} index={0} onChange={(member) => props.onChange({ ...l, member })} />
        </details>
      )}
      {hasGp && (
        <details className="mini">
          <summary>GP requirement, ability and special</summary>
          <div className="small" title={plain}><b>Charge:</b> <Typed text={burstConditionText(c, need)} /> · {uses} use{uses === 1 ? "" : "s"}{plain && <span className="muted"> (boosted)</span>}</div>
          <div className="small"><b>Ability (lv {l!.abilityLevel ?? 5}):</b><ul className="kit-lines">{effectLines(gpAbility(rec, l!)).map((x, i) => <li key={i}><Typed text={x} /></li>)}</ul></div>
          <div className="small"><b>Special (lv {l!.burstLevel ?? 5}):</b><ul className="kit-lines">{effectLines(gpBurst(rec, l!)?.effects).map((x, i) => <li key={i}><Typed text={x} /></li>)}</ul></div>
        </details>
      )}
      {picking && (
        <FloatingPop anchor={anchor} offset={64}>
          <UnitSearch db={db} autoFocus onCancel={() => setPicking(false)} onPick={(u: UnitRecord) => { setPicking(false); const same = members.find((m) => m.unitId === u.id); pick(same ?? { unitId: u.id }); }} />
        </FloatingPop>
      )}
    </div>
  );
}

/** The season: which one (today's by default), its rules in the game's words, and who is boosted. */
export function GpSettings(props: { file?: GpSeasonsFile; error?: string; seasonId?: number; season?: GpSeasonRules; onSeason: (id: number | undefined) => void }) {
  const { file, season } = props;
  if (props.error) return <p className="error small">Couldn't load the Grand Party seasons: {props.error}</p>;
  if (!file) return <p className="muted small">Loading the Grand Party seasons…</p>;
  const today = seasonAt(file);
  // no season on today: the latest one is used (user 2026-12-01)
  const now = Date.now() / 1000, isOn = !!today && today.start <= now && now <= today.end;
  const list = [...file.seasons].sort((a, b) => b.start - a.start);
  return (
    <div className="gp-season">
      <label className="settings-row">
        <span className="settings-label">Season</span>
        <select value={props.seasonId ?? ""} onChange={(e) => props.onSeason(e.target.value ? Number(e.target.value) : undefined)}>
          <option value="">{today ? `${isOn ? "Today's" : "Latest (none on today)"}: ${seasonLabel(today)}` : "Today's"}</option>
          {list.map((s) => <option key={s.id} value={s.id}>{seasonLabel(s)}</option>)}
        </select>
      </label>
      {season && (
        <>
          <p className="small">{season.text}</p>
          <p className="small" title="A team whose GP leader is one of these gets the season's boosts (as the game's text above says)"><b>Boosted leaders:</b> {boostedLeadersText(season)}</p>
          {season.notes.length > 0 && <p className="muted small">Not used: {season.notes.join("; ")}.</p>}
        </>
      )}
      <p className="muted small">GP specials go off where you pin them (run a battle, then tap or click its GP special chart or use “Launch here” in the replay), or by themselves with auto special (under the Battle panel's buttons).</p>
    </div>
  );
}

const W = 600, PAD = 24, TOP = 20;
/** A lane's plot height, and the break between the two teams' lanes (user 2026-12-01: more room between them). */
const CH = 52, GAP = 40;
const laneTop = (lane: number) => TOP + lane * (CH + GAP);
const x = (t: number) => PAD + (t / 100) * (W - PAD * 2);
const tAt = (px: number) => Math.max(0, Math.min(100, ((px - PAD) / (W - PAD * 2)) * 100));
const GHOST_KEY = "rumble-sim-gp-ghost-lines";

/**
 * Each team's GP special over the battle: its charge (in %), when it was full and when it went off, and the launch pins.
 * Past 100% and after a launch, dashed "ghost" lines show where the charge would be (it keeps counting until launched;
 * without the launches); they can be turned off. Click a lane to add a pin there, drag a pin to move it, click a pin to
 * remove it; the battle then runs again.
 */
export function GpSpecialChart(props: {
  result: SimResult; pins: Record<Side, number[]>; onPins: (side: Side, times: number[]) => void;
  /** Each team's charge before the battle (% of its requirement), and its change (drag the line's start, or type it). */
  start: Record<Side, number>; onStart: (side: Side, pct: number) => void;
  /** The units (their GP requirements, for the charge in its own terms) and the teams' GP leaders (the kit panel). */
  db: UnitDb; leaders: Record<Side, GpLeaderConfig | undefined>;
  /** Teams on auto special (their special goes off as soon as it's full; a pin unticks it). */
  auto?: Record<Side, boolean>;
}) {
  const g = props.result.gp;
  const svg = useRef<SVGSVGElement>(null);
  const [ghost, setGhost] = usePersistedFlag(GHOST_KEY, true);
  const [drag, setDrag] = useState<{ side: Side; i: number; t: number; moved: boolean; x0: number }>();
  /** Dragging a lane's starting charge (fraction of the requirement). */
  const [startDrag, setStartDrag] = useState<{ side: Side; f: number }>();
  if (!g || (!g.atk && !g.def)) return null;
  /** A team's GP requirement (its leader's condition), for the charge in its own terms. */
  const condOf = (side: Side) => { if (g[side]?.cond) return g[side].cond; const r = g[side] ? props.db.byId.get(g[side]!.unitId) : undefined; return r && props.db.hasDetail(r.id) ? gpCondition(r) : undefined; };
  const sides = (["atk", "def"] as const).filter((s) => g[s]);
  const H = laneTop(sides.length - 1) + CH + 16;
  const end = Math.min(100, props.result.time);
  // each lane's points as fractions of the requirement: the charge, and (after a launch) the charge without launches
  const series = Object.fromEntries(sides.map((s) => {
    const d = g[s]!;
    const pts: [number, number][] = d.trace.map(([t, p]) => [t, d.need ? p / d.need : 0]);
    const uncut: [number, number][] = [];
    let off = 0, prev = 0;
    d.trace.forEach(([t, p], i) => {
      if (i > 0 && p === 0 && prev > 0 && d.launches.some((l) => Math.abs(l.t - t) < 1e-6)) off += prev;
      prev = p;
      if (off > 0) uncut.push([t, d.need ? (p + off) / d.need : 0]);
    });
    return [s, { pts, uncut }];
  })) as Record<Side, { pts: [number, number][]; uncut: [number, number][] }>;
  // how far up the lanes go: 100%, or more when a ghost line goes past it (shown)
  const peak = ghost ? Math.max(1, ...sides.flatMap((s) => [...series[s].pts, ...series[s].uncut].map(([, f]) => f))) : 1;
  const top = Math.min(4, Math.ceil(peak * 4) / 4);
  const y = (lane: number, f: number) => laneTop(lane) + (1 - Math.min(f, top) / top) * CH;
  const stepPath = (lane: number, pts: [number, number][], cap: number) => {
    let d = "";
    pts.forEach(([t, f], i) => { d += i === 0 ? `M${x(t)},${y(lane, Math.min(f, cap))}` : `H${x(t)}V${y(lane, Math.min(f, cap))}`; });
    return d ? d + `H${x(end)}` : "";
  };
  const svgX = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * W;
  };
  const svgY = (clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return ((clientY - r.top) / r.height) * H;
  };
  const laneAt = (clientY: number) => sides[Math.max(0, Math.min(sides.length - 1, Math.floor((svgY(clientY) - TOP + GAP / 2) / (CH + GAP))))]!;
  const round = (t: number) => Math.round(t * 10) / 10;
  /** The starting charge at a height in a lane: whole steps of the requirement when it's a small count (6 specials: 1/6
   *  steps), else 1%; 0 up to the lane's top. */
  const startAt = (side: Side, clientY: number) => {
    const lane = sides.indexOf(side), k = discreteNeed(condOf(side), g[side]!.need);
    // at most 100% before the battle (user 2026-12-01)
    const f = Math.max(0, Math.min(1, (1 - (svgY(clientY) - laneTop(lane)) / CH) * top));
    const step = k ? 1 / k : 0.01;
    return Math.round(f / step) * step;
  };
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const side = laneAt(e.clientY);
    // on the line's start (left edge): drag the charge before the battle up or down
    const slackX = (10 * W) / svg.current!.getBoundingClientRect().width;
    if (Math.abs(svgX(e.clientX) - x(0)) <= slackX) {
      setStartDrag({ side, f: startAt(side, e.clientY) });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    const t = round(tAt(svgX(e.clientX)));
    const pins = props.pins[side];
    // on a pin (within 8 screen pixels): drag it (or remove it on a plain click)
    const slack = (8 * W) / svg.current!.getBoundingClientRect().width;
    const near = pins.findIndex((p) => Math.abs(x(p) - svgX(e.clientX)) <= slack);
    if (near >= 0) { setDrag({ side, i: near, t: pins[near]!, moved: false, x0: e.clientX }); e.currentTarget.setPointerCapture(e.pointerId); return; }
    const max = g[side]!.uses;
    if (max <= 0) return;
    // a new pin (at most one per launch the team has; past that, the last one moves here)
    const next = pins.length < max ? [...pins, t] : [...pins.slice(0, -1), t];
    props.onPins(side, next.sort((a, b) => a - b));
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (startDrag) { setStartDrag({ ...startDrag, f: startAt(startDrag.side, e.clientY) }); return; }
    if (!drag) return;
    setDrag({ ...drag, t: round(tAt(svgX(e.clientX))), moved: drag.moved || Math.abs(e.clientX - drag.x0) > 3 });
  };
  const onUp = () => {
    if (startDrag) { props.onStart(startDrag.side, Math.round(startDrag.f * 1000) / 10); setStartDrag(undefined); return; }
    if (!drag) return;
    const pins = props.pins[drag.side];
    props.onPins(drag.side, drag.moved ? pins.map((p, i) => (i === drag.i ? drag.t : p)).sort((a, b) => a - b) : pins.filter((_, i) => i !== drag.i));
    setDrag(undefined);
  };
  const pct = (s: Side) => {
    const d = g[s]!;
    const last = d.trace.at(-1)?.[1] ?? 0;
    return d.need ? Math.floor((last / d.need) * 100) : 0;
  };
  return (
    <div className="burst-graph">
      <div className="burst-main">
      <div className="muted small">GP specials: charge over the battle. Tap or click a lane to launch there, drag a pin to move it, tap or click a pin to remove it. A pin launches at its time even before 100% and empties the gauge. Drag the start of a line up or down for the charge before the battle.</div>
      <label className="check-row small" title="Dashed lines: the charge past 100% (it keeps counting until launched) and where it would be without the launches">
        <input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} /> Ghost lines (past 100%, and without the launches)
      </label>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { setDrag(undefined); setStartDrag(undefined); }} role="img" aria-label="GP special charge and launch pins over the battle">
        {[0, 25, 50, 75, 100].map((t) => <text key={t} x={x(t)} y={H - 3} className="bg-axis">{t}s</text>)}
        {sides.map((s, lane) => {
          const d = g[s]!;
          const startF = startDrag?.side === s ? startDrag.f : (props.start[s] ?? 0) / 100;
          const pins = drag?.side === s ? props.pins[s].map((p, i) => (i === drag.i ? drag.t : p)) : props.pins[s];
          const lt = laneTop(lane);
          return (
            <g key={s} className={`bg-${s}`}>
              <text x={PAD} y={lt - 7} className="bg-lane-label">{SIDE_LABEL[s]}: {d.name}{d.boosted ? " (boosted)" : ""}</text>
              {[0, 25, 50, 75, 100].map((t) => <line key={t} x1={x(t)} x2={x(t)} y1={lt} y2={lt + CH} className="bg-grid" />)}
              <line x1={x(0)} x2={x(100)} y1={lt + CH} y2={lt + CH} className="bg-grid" />
              <text x={PAD - 4} y={y(lane, top) + 8} className="bg-axis" style={{ textAnchor: "end" }}>{Math.round(top * 100)}%</text>
              <line x1={x(0)} x2={x(100)} y1={y(lane, 1)} y2={y(lane, 1)} className="bg-full" />
              <text x={W - PAD + 3} y={y(lane, 1) + 3} className="bg-axis" style={{ textAnchor: "start" }}>100%</text>
              {ghost && series[s].uncut.length > 0 && <path d={stepPath(lane, series[s].uncut, Infinity)} className="bg-line bg-uncut"><title>The charge without the launches</title></path>}
              {ghost && top > 1 && <path d={stepPath(lane, series[s].pts, Infinity)} className="bg-line bg-uncut"><title>The charge past 100% (it keeps counting until launched)</title></path>}
              <path d={stepPath(lane, series[s].pts, 1)} className="bg-line" />
              <circle cx={x(0)} cy={y(lane, startF)} r={5} className="bg-start"><title>Charge before the battle: {chargeText(condOf(s), d.need, startF)} (drag up or down)</title></circle>
              {d.readyAt.map((t, i) => <path key={`r${i}`} d={`M${x(t)},${y(lane, 1) - 4}l4,4l-4,4l-4,-4z`} className="bg-ready"><title>Full at {t.toFixed(1)} s</title></path>)}
              {d.launches.map((l, i) => <path key={`l${i}`} d={`M${x(l.t)},${y(lane, 0) - 9}l5,9h-10z`} className="bg-launch"><title>Launched at {l.t.toFixed(1)} s</title></path>)}
              {pins.map((p, i) => (
                <g key={`p${i}`} className="bg-pin">
                  <line x1={x(p)} x2={x(p)} y1={lt - 2} y2={lt + CH + 2} />
                  <path d={`M${x(p)},${lt - 2}h9l-3,4l3,4h-9z`} />
                  <title>Launch at {p.toFixed(1)} s (drag to move, click to remove)</title>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="gp-summary small">
        {sides.map((s) => {
          const d = g[s]!;
          return (
            <span key={s} className={`gp-sum-${s}`}>
              {SIDE_LABEL[s]}: {d.name}{d.boosted ? " (boosted)" : ""} — {pct(s)}% at the end; {d.launches.length ? `launched at ${d.launches.map((l) => `${l.t.toFixed(1)}s`).join(", ")}` : "not launched"}{props.auto?.[s] ? " (auto special)" : ""}
              {props.pins[s].length > 0 && <button className="link small" onClick={() => props.onPins(s, [])}>clear pins</button>}
              <span className="gp-start">start <ChargeInput c={condOf(s)} need={d.need} pct={props.start[s] ?? 0} onPct={(v) => props.onStart(s, v)} /></span>
            </span>
          );
        })}
      </div>
      </div>
      <GpKits db={props.db} leaders={props.leaders} result={props.result} />
    </div>
  );
}

/**
 * A GP special's charge, picked in the requirement's own terms (user 2026-12-01): step by step when it counts a few of
 * something ("2 of 6 specials"), else in % (hovering shows "40% (80,000 of 200,000 damage dealt)").
 */
export function ChargeInput(props: { c?: Condition; need: number; pct: number; onPct: (pct: number) => void; max?: number }) {
  const k = discreteNeed(props.c, props.need);
  const frac = props.pct / 100;
  // "after N s of battle" counts from 0 in every battle
  if (byClock(props.c)) return <span className="muted" title="This GP special counts the battle's own time: nothing carries over between battles">none ({props.need} s into every battle)</span>;
  const tip = `The GP special's charge before the battle: ${chargeText(props.c, props.need, frac)}`;
  if (k) {
    const top = Math.floor(((props.max ?? 100) / 100) * k);
    const cur = Math.max(0, Math.min(top, Math.round(frac * k)));
    return (
      <select className="charge-input" title={tip} value={cur} onChange={(e) => props.onPct((Number(e.target.value) / k) * 100)}>
        {Array.from({ length: top + 1 }, (_, i) => <option key={i} value={i}>{i} of {k}</option>)}
      </select>
    );
  }
  return (
    <span className="charge-input" title={tip}>
      <input type="number" className="num-input sm" min={0} max={props.max ?? 100} step={5} value={Math.round(props.pct * 10) / 10} onChange={(e) => props.onPct(Math.max(0, Math.min(props.max ?? 100, Number(e.target.value) || 0)))} />%
    </span>
  );
}

/** The GP leaders' kits, folded by default, beside the chart: what fills each GP special, the ability and the special. */
function GpKits(props: { db: UnitDb; leaders: Record<Side, GpLeaderConfig | undefined>; result: SimResult }) {
  const g = props.result.gp;
  const sides = (["atk", "def"] as const).filter((s) => g?.[s] && props.leaders[s]);
  if (!sides.length) return null;
  return (
    <details className="gp-kits">
      <summary>GP leaders: requirement, ability and special</summary>
      {sides.map((s) => {
        const l = props.leaders[s]!, d = g![s]!;
        const rec = props.db.byId.get(l.member.unitId);
        if (!rec || !props.db.hasDetail(rec.id)) return null;
        return (
          <div key={s} className={`gp-kit gp-sum-${s}`}>
            <div className="small"><b>{SIDE_LABEL[s]}: {d.name}</b>{d.boosted ? " (boosted)" : ""}</div>
            <div className="small" title={d.boosted ? `Without the boost: ${burstConditionText(gpCondition(rec, l), burstNeed(gpCondition(rec, l), 0))} · ${burstUses(rec, l, 0)} use${burstUses(rec, l, 0) === 1 ? "" : "s"}` : undefined}><b>Charge:</b> <Typed text={burstConditionText(gpCondition(rec), d.need)} /> · {d.uses} use{d.uses === 1 ? "" : "s"}{d.boosted && <span className="muted"> (boosted: hover for the usual)</span>}</div>
            <div className="small"><b>Ability (lv {l.abilityLevel ?? 5}):</b><ul className="kit-lines">{effectLines(gpAbility(rec, l)).map((x, i) => <li key={i}><Typed text={x} /></li>)}</ul></div>
            <div className="small"><b>Special (lv {l.burstLevel ?? 5}):</b><ul className="kit-lines">{effectLines(gpBurst(rec, l)?.effects).map((x, i) => <li key={i}><Typed text={x} /></li>)}</ul></div>
          </div>
        );
      })}
    </details>
  );
}

/**
 * Each team's GP special launch settings (user 2026-12-01), the same ones in the Battle panel and the team generator:
 * auto special and the charge before the battle per team, and the search for the best time to launch yours.
 */
export function GpLaunchSettings(props: {
  auto: Record<Side, GpAuto>; start: Record<Side, number>; opt: { on: boolean; every: number };
  onAuto: (side: Side, on: boolean) => void; onStart: (side: Side, pct: number) => void; onOpt: (o: { on: boolean; every: number }) => void;
  need: (side: Side) => { c?: Condition; need: number };
  /** Where it's shown: the Battle panel or the team generator (the notes differ a little). */
  where: "battle" | "generator";
}) {
  const times = launchOptions(props.opt.every).length;
  return (
    <div className="gp-auto-box">
      <div className="settings-row gp-auto">
        <span className="settings-label">GP specials</span>
        {(["atk", "def"] as const).map((side) => {
          const n = props.need(side);
          return (
            <span key={side} className="gp-auto-side">
              <b className={`gp-sum-${side}`}>{side === "atk" ? "Yours" : "Opponent's"}</b>
              <label className="check-row" title={side === "atk" ? "Your GP special goes off the moment it's full, every use, in every battle. Placing a launch pin on the chart unticks it." : "The opponent launches its GP special the way the game's own opponent does. Placing a launch pin on the chart unticks it."}>
                <input type="checkbox" checked={props.auto[side].on} onChange={(e) => props.onAuto(side, e.target.checked)} /> auto special
              </label>
              <span className="small">charge before the battle <ChargeInput c={n.c} need={n.need} pct={props.start[side]} onPct={(v) => props.onStart(side, v)} /></span>
            </span>
          );
        })}
      </div>
      <p className="muted small">
        Auto special: yours goes off as soon as it's full, every use. The opponent's goes off as in the game: once full, at
        once in match 3 or when they are behind in matches won; otherwise each KO after that has a chance to set it off
        (20% when your unit falls, 30% when theirs does). Unticked, a special launches only at the pins you place on a battle's chart{props.where === "generator" ? " (the team generator uses no pins: it isn't launched)" : " (none: never)"}.
      </p>
      <div className="settings-row gp-auto">
        <label className="check-row" title="The win rate and the team generator also play each battle with your GP special launched at other times, to find the best one">
          <input type="checkbox" checked={props.opt.on} onChange={(e) => props.onOpt({ ...props.opt, on: e.target.checked })} /> Find the best time to launch your GP special
        </label>
        {props.opt.on && (
          <label className="small" title="Smaller steps find the time more exactly, but take longer">
            try every{" "}
            <select value={props.opt.every} onChange={(e) => props.onOpt({ ...props.opt, every: Number(e.target.value) })}>
              {OPT_STEPS.map((v) => <option key={v} value={v}>{v} s</option>)}
            </select>{" "}
            <span className="muted">({times} choices)</span>
          </label>
        )}
      </div>
      {props.opt.on && (
        <p className="muted small">
          {props.where === "generator"
            ? "Each team is also played with your special launched as soon as it's full, never, and once full but not before each step; teams are ranked by their best time, which is shown with each result."
            : "The win rate also plays each battle with your special launched as soon as it's full, never, and once full but not before each step, and shows which works best. Your settings above still give the main win rate."}
          {" "}A launch only happens once the special is full. The battles are shared up to the moment it goes off, so this costs a few times the battles, not one run per choice; smaller steps take longer.
        </p>
      )}
    </div>
  );
}

const TW = 600, TH = 170, TL = 40, TR = 14, TT = 14, TB = 28;
/**
 * The best time to launch your GP special (the timing search's results): the win rate by launch time (once full, not
 * before that time; 0 = as soon as full) with its 95% range, never launching as a dashed line, and when the special
 * was full (bars along the bottom); a few lines on what that means.
 */
export function GpTimingView(props: { s: GpSweepStats }) {
  const x = sweepSummary(props.s);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const times = x.rows.filter((r) => typeof r.at === "number").sort((a, b) => (a.at as number) - (b.at as number));
  const all = x.rows.flatMap((r) => [r.rate - r.margin, r.rate + r.margin]);
  const lo = Math.max(0, Math.floor(Math.min(...all) * 20) / 20), hi = Math.min(1, Math.ceil(Math.max(...all) * 20) / 20);
  const span = Math.max(0.05, hi - lo);
  const px = (t: number) => TL + (t / 100) * (TW - TL - TR);
  const py = (v: number) => TT + (1 - (v - lo) / span) * (TH - TT - TB);
  const line = times.map((r, i) => `${i ? "L" : "M"}${px(r.at as number)},${py(r.rate)}`).join("");
  const band = times.length ? `${times.map((r, i) => `${i ? "L" : "M"}${px(r.at as number)},${py(Math.min(1, r.rate + r.margin))}`).join("")}${[...times].reverse().map((r) => `L${px(r.at as number)},${py(Math.max(0, r.rate - r.margin))}`).join("")}Z` : "";
  const histMax = Math.max(1, ...props.s.readyHist);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + f * span);
  const step = times.length > 1 ? (times[1]!.at as number) - (times[0]!.at as number) : 10;
  const bestText = x.best.at === "never" ? "don't launch it" : x.best.at === 0 ? "launch it as soon as it's full" : `hold it until ${x.best.at} s, then launch it once it's full`;
  const range = typeof x.best.at === "number" && x.lo != null && x.hi != null && x.hi > x.lo ? (x.lo === 0 ? `Anything up to ${x.hi} s is about as good (within the best one's 95% range).` : `Anywhere from ${x.lo} to ${x.hi} s is about as good (within the best one's 95% range).`) : "";
  return (
    <div className="gp-timing">
      <p className="small"><b>Best time for your GP special:</b> {bestText}: {pct(x.best.rate)} ± {pct(x.best.margin)}. {range}</p>
      <ul className="small gp-timing-notes">
        <li>As soon as it's full: {x.asap ? pct(x.asap.rate) : "?"} · never: {x.never ? pct(x.never.rate) : "?"}.</li>
        <li>{x.readyShare > 0 ? <>Your special was full in {Math.round(x.readyShare * 100)}% of the battles{x.readyAvg != null && <>, at {x.readyAvg.toFixed(1)} s on average</>} (bars below); the battles last {x.avgEnd.toFixed(1)} s on average without it.</> : "Your special was never full before the battle ended: when it goes off doesn't matter here."}</li>
        <li>{x.swing < 0.02 ? "When it goes off hardly ever changes who wins." : `When it goes off changed who won in ${Math.round(x.swing * 100)}% of the battles.`}</li>
      </ul>
      <svg viewBox={`0 0 ${TW} ${TH}`} className="gp-timing-chart" role="img" aria-label="Win rate by the time your GP special is launched">
        {ticks.map((v, i) => <g key={i}><line x1={TL} x2={TW - TR} y1={py(v)} y2={py(v)} className="bg-grid" /><text x={TL - 4} y={py(v) + 3} className="bg-axis" style={{ textAnchor: "end" }}>{Math.round(v * 100)}%</text></g>)}
        {[0, 20, 40, 60, 80, 100].map((t) => <text key={t} x={px(t)} y={TH - TB + 12} className="bg-axis">{t}s</text>)}
        <text x={TW - TR} y={TH - 3} className="bg-axis" style={{ textAnchor: "end" }}>launched once full, not before (s)</text>
        {props.s.readyHist.map((c, i) => c > 0 && (
          <rect key={i} x={px(i * 10) + 1} width={px(10) - px(0) - 2} y={TH - TB - (c / histMax) * 22} height={(c / histMax) * 22} className="gp-timing-ready">
            <title>Full at {i * 10}–{i * 10 + 10} s in {c} battle{c === 1 ? "" : "s"}</title>
          </rect>
        ))}
        {x.never && <g><line x1={TL} x2={TW - TR} y1={py(x.never.rate)} y2={py(x.never.rate)} className="gp-timing-never" /><text x={TW - TR - 2} y={py(x.never.rate) - 3} className="bg-axis" style={{ textAnchor: "end" }}>never {pct(x.never.rate)}</text></g>}
        <path d={band} className="gp-timing-band" />
        <path d={line} className="gp-timing-line" />
        {times.map((r) => (
          <g key={String(r.at)}>
            {(r === x.best || r.at === 0) && <circle cx={px(r.at as number)} cy={py(r.rate)} r={r === x.best ? 5 : 4} className={r === x.best ? "gp-timing-best" : "gp-timing-dot"} />}
            <rect x={px(r.at as number) - Math.max(3, (px(step) - px(0)) / 2)} width={Math.max(6, px(step) - px(0))} y={TT} height={TH - TT - TB} fill="transparent">
              <title>{launchShort(r.at)} ({launchText(r.at)}): {pct(r.rate)} ± {pct(r.margin)}</title>
            </rect>
          </g>
        ))}
        {typeof x.best.at === "number" && <text x={Math.min(TW - TR - 40, px(x.best.at) + 7)} y={py(x.best.rate) - 7} className="bg-axis gp-timing-label" style={{ textAnchor: "start" }}>best {pct(x.best.rate)}</text>}
      </svg>
      <p className="muted small">{props.s.n.toLocaleString()} battles, each played with {props.s.at.length} launch choices ({(props.s.sims / Math.max(1, props.s.n)).toFixed(1)} battles simulated per battle, shared up to the launch). The best of many choices measured on the same battles reads a little high.</p>
    </div>
  );
}

/** A generator result's best launch time in a line, with the full view folded under it. */
export function GpTimingLine(props: { s: GpSweepStats; at?: number | "never" }) {
  const x = sweepSummary(props.s);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <details className="gp-timing-line-box small">
      <summary title="Your GP special launched at each time tried, on this team's battles">GP special: <b>{launchText(props.at ?? x.best.at)}</b> · as soon as full {x.asap ? pct(x.asap.rate) : "?"} · never {x.never ? pct(x.never.rate) : "?"}</summary>
      <GpTimingView s={props.s} />
    </details>
  );
}
