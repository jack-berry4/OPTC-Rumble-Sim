/**
 * The team generator's progress, at a glance (user, 2026-11-30: no walls of text): the phases as steps, the current
 * phase's candidates narrowing down (the funnel), the best team so far with its measure, a few figures, the chart, and
 * a "How does this work?" that opens on demand. Phase names and texts: src/ui/genPhases.ts.
 */
import type { UnitDb } from "../data/unitDb";
import { memberKey, rangeOf, type GenProgress, type Measured, type StopReason } from "../engine/generator";
import { fillerAlternatives } from "../engine/fillers";
import type { MemberConfig, TeamConfig } from "../engine/types";
import { HOW_INTRO, MODE_HOW, PHASES, phaseName, type StepId } from "./genPhases";
import type { GenPoint } from "./genRun";
import { colorClass } from "./TeamEditor";
import { UnitThumb } from "./UnitThumb";

const ORDER: StepId[] = ["units", "starts", "singles", "pairs", "final", "kicks"];
/** Battles kept per phase at the end of its funnel (src/engine/generator.ts). */
const KEEP: Partial<Record<StepId, number>> = { starts: 4, singles: 3, pairs: 3, kicks: 1, final: 1 };

/**
 * A team's units in a row (bench after a gap), with the badges: "Lv N" on low-level death-special copies, how often a
 * bench unit came in. A bench filler (a place whose unit came in at most the set share: src/engine/fillers.ts) shows as
 * a blank "?" with the team conditions it has to keep; hovering lists the units that fit, the one simulated first.
 */
export function GenTeam(props: {
  db: UnitDb; m: Measured; size?: number; variantKeys: Set<string>; fillerKeys: Set<string>; assault: boolean;
  fillerPool?: MemberConfig[]; fillerMaxRate?: number; maxCc?: TeamConfig["maxCc"];
  /** Units to mark (a team type's variant: the units its best team doesn't have). */
  mark?: Set<number>;
  /** A tap on a unit (the results: "I don't have it" ...). */
  onUnit?: (id: number) => void;
}) {
  const { db, m } = props;
  const size = props.size ?? 30;
  const rates = m.benchTop ?? m.benchIn;
  const where = m.benchTop ? (props.assault ? "the runs at or above the aimed score" : "the runs") : "the battles";
  return (
    <span className="gen-units">
      {m.team.members.map((x, i) => {
        const r = x ? db.byId.get(x.unitId) : undefined;
        const low = x && props.variantKeys.has(memberKey(x)) && x.level != null;
        const rate = i >= 5 && x ? rates?.[i - 5] : undefined;
        const filler = !!x?.filler && !!r;
        if (filler) {
          const needs = x!.filler!.needs;
          const alts = fillerAlternatives(db, m.team.members, i, props.fillerPool ?? [], props.maxCc ?? m.team.maxCc);
          const shown = alts.slice(0, 6);
          return (
            <span key={i} className={`gen-unit gen-filler ${i === 5 ? "bench-start" : ""}`} style={{ width: size, height: size }} tabIndex={0}
              aria-label={`Bench filler${needs.length ? `, keeps ${needs.join(", ")}` : ""}, simulated with ${r!.name}`}>
              <span className="gen-filler-q">?</span>
              {needs.length > 0 && <span className="gen-filler-need">{shortNeed(needs[0]!)}{needs.length > 1 ? ` +${needs.length - 1}` : ""}</span>}
              {rate != null && <span className="gen-badge in filler">F {Math.round(rate * 100)}%</span>}
              <span className="gen-filler-pop" role="tooltip">
                <b>Bench filler</b>
                <span className="muted">
                  {rate != null ? `Came in ${Math.round(rate * 100)}% of ${where}. ` : ""}
                  Any unit with high HP will do{needs.length ? ", as long as it is:" : "."}
                </span>
                {needs.length > 0 && <span className="gen-filler-needs">{needs.map((n) => <span key={n} className="gen-need-chip">{n}</span>)}</span>}
                <span className="muted">The one simulated, then other units that fit (most HP first):</span>
                {shown.map((c) => (
                  <span key={`${c.m.unitId}@${c.m.level ?? ""}`} className={`gen-filler-alt ${c.m.unitId === x!.unitId ? "on" : ""}`}>
                    <UnitThumb id={c.m.unitId} size={28} colorClass={(() => { const cr = db.byId.get(c.m.unitId); return cr ? colorClass(cr) : undefined; })()} />
                    <span className="gen-filler-alt-name">{unitTitle(db, c.m.unitId)}</span>
                    <span className="gen-filler-alt-hp">HP {hpText(c.hp)} · cost {c.cost}</span>
                  </span>
                ))}
                {alts.length > shown.length && <span className="muted">and {alts.length - shown.length} more</span>}
              </span>
            </span>
          );
        }
        const tip = r ? [
          r.name,
          low ? `Level ${x!.level}: a low-level copy, there to go down early and set its death special off` : "",
          rate != null ? `Came in from the bench in ${Math.round(rate * 100)}% of ${where}` : "",
        ].filter(Boolean).join("\n") : "empty";
        return (
          <span key={i} className={`gen-unit ${i === 5 ? "bench-start" : ""} ${x && props.mark?.has(x.unitId) ? "gen-unit-diff" : ""}`} title={props.mark?.has(x?.unitId ?? -1) ? `${tip}\nNot in this type's best team` : tip}>
            {r ? (props.onUnit && x ? <button type="button" className="gen-unit-btn" aria-label={`${r.name}: leave it out, keep it in or change its build`} onClick={() => props.onUnit!(x.unitId)}><UnitThumb id={r.id} size={size} colorClass={colorClass(r)} /></button> : <UnitThumb id={r.id} size={size} colorClass={colorClass(r)} />) : <span className="thumb-missing" style={{ width: size, height: size, display: "inline-block" }} />}
            {low && <span className="gen-badge lv">Lv {x!.level}</span>}
            {rate != null && <span className="gen-badge in">{Math.round(rate * 100)}%</span>}
          </span>
        );
      })}
    </span>
  );
}

const unitTitle = (db: UnitDb, id: number | undefined) => (id != null ? db.byId.get(id)?.name ?? `#${id}` : "?");
const hpText = (hp: number | undefined) => (hp ? Math.round(hp).toLocaleString("en-US") : "?");
/** A condition on the small tile: "[STR]" -> "STR", "Free Spirit" -> "Free Spi…". */
const shortNeed = (label: string) => { const t = label.replace(/[[\]]/g, "").split(" / ")[0]!; return t.length > 9 ? `${t.slice(0, 8)}…` : t; };

/** The phases as steps: done, now, to come. In a kick's own rounds both "Bigger changes" and the inner phase light up. */
function GenSteps(props: { phase: StepId | "done"; kick?: { k: number; of: number }; running: boolean; ended?: StopReason }) {
  const cur = props.phase === "done" ? ORDER.length : ORDER.indexOf(props.phase);
  const inKick = !!props.kick;
  const paused = !props.running && props.ended === "stopped" && props.phase !== "done";
  return (
    <ol className="gen-steps" aria-label="Search phases">
      {ORDER.map((id, i) => {
        const here = i === cur || (inKick && id === "kicks");
        const now = props.running && here;
        const done = !now && !(paused && here) && (props.phase === "done" || i < cur || (inKick && id !== "kicks"));
        const label = id === "kicks" && props.kick ? `${phaseName(id)} ${props.kick.k}/${props.kick.of === Infinity ? "∞" : props.kick.of}` : phaseName(id);
        return <li key={id} className={now ? "now" : paused && here ? "paused" : done ? "done" : undefined} title={PHASES[i]!.how}>{label}{paused && here ? " (paused)" : ""}</li>;
      })}
    </ol>
  );
}

/** The phase's candidates narrowing down: 236 → 79 → 27 → 9 → 3, with the battles each played. */
function GenFunnel(props: { funnel: NonNullable<GenProgress["funnel"]>; phase: StepId; running: boolean }) {
  const { funnel } = props;
  const keep = KEEP[props.phase] ?? 1;
  // how far along: the battles per team so far against the round's most (or the teams left, without one)
  const last = funnel.steps.at(-1);
  const first = funnel.steps[0];
  const pct = props.phase === "final" ? 1
    : funnel.max && last && first && funnel.max > first.n ? Math.min(1, Math.log(last.n / first.n + 1e-9) / Math.log(funnel.max / first.n))
    : Math.min(1, funnel.steps.length / Math.max(1, Math.ceil(Math.log(Math.max(1, funnel.total / keep)) / Math.log(3)) + 1));
  return (
    <div className="gen-funnel">
      <div className="gen-funnel-steps" title={`Each step: the teams still in, and the battles each has played${funnel.max ? ` (up to ${funnel.max.toLocaleString()})` : ""}. Teams clearly behind the leader drop out, and only the best share goes on.`}>
        <b>{funnel.total.toLocaleString()}</b>
        {funnel.steps.map((s, i) => (
          <span key={i}>{i > 0 && <><span className="gen-arrow">›</span><b>{s.left.toLocaleString()}</b></>}<small className="muted"> × {s.n.toLocaleString()}</small></span>
        ))}
        {props.running && pct < 1 && <span className="muted"> ›…</span>}
      </div>
      <div className="gen-bar" aria-hidden><span style={{ width: `${Math.round(pct * 100)}%` }} /></div>
    </div>
  );
}

const ENDED: Record<StopReason, string> = { done: "Done", target: "Reached your target", perfect: "Done: the best team wins every battle", stopped: "Paused" };

/** Where the search stands (see the module docs). */
export function GenProgressView(props: {
  db: UnitDb; progress?: GenProgress; history: GenPoint[]; running: boolean; stopping: boolean; prep?: string; ended?: StopReason;
  battlesBefore: number; fmt: (v: number) => string; fmtFit: (m: Measured) => string; assault: boolean; variantKeys: Set<string>; fillerKeys: Set<string>; resumeNote?: string;
  fillerPool: MemberConfig[]; fillerMaxRate: number; maxCc?: TeamConfig["maxCc"];
}) {
  const { progress: p, history: h, fmt } = props;
  // paused: the steps show where it stopped
  const pausedIn = p?.pausedIn && p.pausedIn !== "done" ? p.pausedIn : undefined;
  const phase: StepId | "done" = props.prep ? "units" : !props.running ? (props.ended === "stopped" && pausedIn ? pausedIn : "done") : p?.phase ?? "units";
  const best = p?.best[0];
  const first = h[0];
  const gains = h.filter((x) => x.better).length;
  const d = (v: number) => (props.assault ? `${v >= 0 ? "+" : "−"}${Math.round(Math.abs(v)).toLocaleString()}` : `${v >= 0 ? "+" : "−"}${(Math.abs(v) * 100).toFixed(1)} pts`);
  const battles = props.battlesBefore + (props.running ? p?.battles ?? 0 : 0);
  const shownBattles = props.running ? battles : h.at(-1)?.battles ?? battles;
  // the line under the steps: what this phase is doing, with the figures that matter for it
  const now = (() => {
    if (props.prep) return props.prep;
    if (!props.running) return props.stopping ? "Stopping…" : props.ended ? ENDED[props.ended] : "";
    if (props.stopping) return "Pausing after this step…";
    if (!p) return "";
    if (p.phase === "starts" && p.starts) {
      const s = p.starts;
      return [s.base && `${s.base} base teams`, s.yours && `${s.yours} of yours`, s.themes && `${s.themes} theme teams`, s.earlier && `${s.earlier} found before`, s.generated && `${s.generated} generated before`].filter(Boolean).join(" · ");
    }
    if (p.phase === "singles" && p.counts) return `Round ${p.round}: ${[p.counts.units && `${p.counts.units} unit swaps`, p.counts.swaps && `${p.counts.swaps} place swaps`, p.counts.fillers && `${p.counts.fillers} bench fillers`].filter(Boolean).join(" · ")}`;
    if (p.phase === "pairs") return `Round ${p.round}: no single change helped`;
    if (p.phase === "final") return p.note.startsWith("A team reached") ? "A team reached your target: checking it" : `The top teams on ${p.funnel?.steps[0]?.n.toLocaleString() ?? ""} battles each`;
    if (p.phase === "kicks" && p.kick) return `From the best team: ${p.funnel?.total ?? ""} bigger changes`;
    return "";
  })();
  const lead = props.running && p?.challenger && p.current && (p.phase === "singles" || p.phase === "pairs") ? p.challenger.fit - p.current.fit : undefined;
  return (
    <div className="gen-status">
      <GenSteps phase={phase} kick={p?.kick} running={props.running || !!props.prep} ended={props.ended} />
      {now && <div className="gen-now">{now}</div>}
      {props.resumeNote && <div className="gen-resume-note muted small">{props.resumeNote}</div>}
      {props.running && p?.funnel && p.funnel.total > 0 && phase !== "units" && phase !== "done" && <GenFunnel funnel={p.funnel} phase={phase} running={props.running} />}
      {best && (
        <div className="gen-best">
          <span className="gen-best-label muted small">Best so far</span>
          <GenTeam db={props.db} m={best} size={26} variantKeys={props.variantKeys} fillerKeys={props.fillerKeys} fillerPool={props.fillerPool} fillerMaxRate={props.fillerMaxRate} maxCc={props.maxCc} assault={props.assault} />
          <b className="gen-fit" title={`${best.n} battles, 95% range`}>{props.fmtFit(best)}</b>
          {lead != null && <span className={`gen-lead-chip ${lead > 0 ? "ahead" : ""}`} title="The best change being tested, against the current team, on the same battles">{lead > 0 ? `a change leads by ${d(lead)}` : "no change ahead yet"}</span>}
        </div>
      )}
      <div className="gen-tiles">
        {first && best && <div className="gen-tile" title={`From the best starting team's ${fmt(first.fit)}`}><span>Since the start</span><b>{d(best.fit - first.fit)}</b></div>}
        <div className="gen-tile" title="Better teams found by the changes"><span>Better teams</span><b>{gains}</b></div>
        <div className="gen-tile" title="Different teams measured so far"><span>Teams tested</span><b>{(p?.tested ?? h.at(-1)?.tried ?? 0).toLocaleString()}</b></div>
        {p?.cover && p.cover.of > 0 && (
          <div className="gen-tile" title={`Around the best team: of its ${p.cover.of.toLocaleString()} single changes (a unit swapped in, two places swapped), how many were tested. All possible teams are far too many to count as a share.`}>
            <span>Changes tried</span><b>{Math.round((100 * p.cover.tested) / p.cover.of)}%</b>
          </div>
        )}
        <div className="gen-tile"><span>Battles</span><b>{shownBattles.toLocaleString()}</b></div>
        {(p?.reused || p?.capped) ? (
          <div className="gen-tile" title={`Teams whose battle setup (the same units, builds, opponent and rules) was already measured, in this search or an earlier one: ${(p.reused ?? 0).toLocaleString()} taken over instead of played again; ${(p.capped ?? 0).toLocaleString()} at the max runs per battle, so not played any more.`}>
            <span>Known already</span><b>{(p.reused ?? 0).toLocaleString()}</b>
          </div>
        ) : null}
      </div>
      {h.length > 1 && <GenChart points={h} assault={props.assault} />}
    </div>
  );
}

/** "How does this work?": the phases as a short numbered list, opened on demand. */
export function GenHow(props: { mode?: string }) {
  return (
    <details className="gen-how">
      <summary>How does this work?</summary>
      <p className="small">{HOW_INTRO}</p>
      <div className="gen-how-funnel small" aria-label="Example: teams narrowed down step by step">
        {[[240, 24], [80, 72], [27, 216], [9, 500]].map(([t, b], i) => (
          <span key={i} style={{ width: `${100 - i * 14}%`, minWidth: "fit-content" }}>{t} teams × {b!.toLocaleString()} battles</span>
        ))}
      </div>
      <ol className="gen-how-steps small">
        {PHASES.map((p) => <li key={p.id}><b>{p.name}</b> {p.how}</li>)}
      </ol>
      <h4 className="gen-how-modes">Game mode details</h4>
      {MODE_HOW.map((m) => (
        <details key={m.mode} className="gen-how-mode small" open={props.mode === m.mode}>
          <summary>{m.title}{props.mode === m.mode ? " (this mode)" : ""}</summary>
          <ul>{m.points.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </details>
      ))}
      <p className="muted small">Pause any time and resume later (it's saved in this browser); change the opponent, rules or units and Resume reuses what still holds. Results are simulated, not checked in the game.</p>
    </details>
  );
}

/** Compact numbers for the chart's axis (19.5M, 870K; win rates as %). */
const compact = (v: number, assault: boolean) => {
  if (!assault) return `${(v * 100).toFixed(0)}%`;
  const a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e3 ? `${Math.round(v / 1e3)}K` : String(Math.round(v));
};

/**
 * The search over time: the best team's measure against the battles simulated, its 95% range as a band, the change
 * being tested dashed, a dot where a better team turned up; a legend under it.
 */
function GenChart(props: { points: GenPoint[]; assault: boolean }) {
  const pts = props.points;
  const W = 600, H = 110, L = 40, R = 8, T = 8, B = 14;
  const minX = pts[0]!.battles;
  const maxX = Math.max(minX + 1, pts.at(-1)!.battles);
  const vals = pts.flatMap((p) => [p.fit - 1.96 * p.se, p.fit + 1.96 * p.se, ...(p.challenger != null ? [p.challenger] : [])]);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || (props.assault ? 1 : 0.01);
  const y0 = props.assault ? lo - pad : Math.max(0, lo - pad), y1 = props.assault ? hi + pad : Math.min(1, hi + pad);
  const x = (b: number) => L + ((W - L - R) * (b - minX)) / (maxX - minX);
  const y = (v: number) => T + (H - T - B) * (1 - (v - y0) / Math.max(1e-9, y1 - y0));
  const full = (v: number) => (props.assault ? Math.round(v).toLocaleString() : `${(v * 100).toFixed(1)}%`);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.battles).toFixed(1)},${y(p.fit).toFixed(1)}`).join(" ");
  const band = `${pts.map((p, i) => `${i ? "L" : "M"}${x(p.battles).toFixed(1)},${y(p.fit + 1.96 * p.se).toFixed(1)}`).join(" ")} ${pts.slice().reverse().map((p) => `L${x(p.battles).toFixed(1)},${y(p.fit - 1.96 * p.se).toFixed(1)}`).join(" ")} Z`;
  const chal = pts.filter((p) => p.challenger != null);
  return (
    <div className="gen-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The best team's measure over the search">
        <path d={band} className="gen-band" />
        <path d={line} className="gen-line" fill="none" />
        {chal.length > 1 && <path d={chal.map((p, i) => `${i ? "L" : "M"}${x(p.battles).toFixed(1)},${y(Math.max(y0, Math.min(y1, p.challenger!))).toFixed(1)}`).join(" ")} className="gen-chal" fill="none" />}
        {[y0, (y0 + y1) / 2, y1].map((v, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="gen-grid" />
            <text x={L - 4} y={y(v) + 3} className="gen-axis" textAnchor="end"><title>{full(v)}</title>{compact(v, props.assault)}</text>
          </g>
        ))}
        {pts.filter((p) => p.better).map((p, i) => <circle key={i} cx={x(p.battles)} cy={y(p.fit)} r={3.5} className="gen-dot"><title>{`A better team: ${full(p.fit)}`}</title></circle>)}
        <text x={W - R} y={H - 2} className="gen-axis" textAnchor="end">{maxX.toLocaleString()} battles</text>
      </svg>
      <ul className="gen-legend small muted">
        <li><svg width="18" height="8"><line x1="0" x2="18" y1="4" y2="4" className="gen-line" /></svg>Best team</li>
        <li><svg width="18" height="8"><rect width="18" height="8" className="gen-band" /></svg>its 95% range</li>
        <li><svg width="18" height="8"><line x1="0" x2="18" y1="4" y2="4" className="gen-chal" /></svg>Best change being tested</li>
        <li><svg width="10" height="10"><circle cx="5" cy="5" r="3.5" className="gen-dot" /></svg>Better team found</li>
      </ul>
    </div>
  );
}


/**
 * How sure a result is (user 2026-12-12: an indicator of certainty while it runs): from its 95% range's half-width,
 * "rough" over 10 points of win rate (10% of a score), "fair" over 4, else "solid".
 */
export function certaintyOf(m: Measured, winRate: boolean): { level: "rough" | "fair" | "solid"; lo: number; hi: number } {
  const r = rangeOf(m, winRate);
  const half = (r.hi - r.lo) / 2;
  const rel = winRate ? half : half / Math.max(1e-9, Math.abs(m.fit));
  return { level: rel > 0.1 ? "rough" : rel > 0.04 ? "fair" : "solid", ...r };
}

/** A result's 95% range on the list's shared scale (`lo`-`hi` of every row), with its value as a dot. */
export function RangeBar(props: { m: Measured; winRate: boolean; scale: { lo: number; hi: number }; fmt: (v: number) => string }) {
  const c = certaintyOf(props.m, props.winRate);
  const span = Math.max(1e-9, props.scale.hi - props.scale.lo);
  const x = (v: number) => `${(100 * Math.min(1, Math.max(0, (v - props.scale.lo) / span))).toFixed(1)}%`;
  const name = { rough: "Rough: few battles yet", fair: "Fair", solid: "Solid" }[c.level];
  return (
    <span className={`gen-range ${c.level}`} title={`${name}. 95% range ${props.fmt(c.lo)} – ${props.fmt(c.hi)} after ${props.m.n.toLocaleString()} battles: the true result is most likely in it. Rows whose bars overlap may be as good as each other.`}>
      <span className="gen-range-track"><span className="gen-range-bar" style={{ left: x(c.lo), width: `calc(${x(c.hi)} - ${x(c.lo)})` }} /><span className="gen-range-dot" style={{ left: x(props.m.fit) }} /></span>
      <span className="gen-range-word">{c.level}</span>
    </span>
  );
}
