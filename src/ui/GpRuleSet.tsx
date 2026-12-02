/**
 * Grand Party rule sets (docs/GP_FULL_PLAN.md section 6, user 2026-12-01): play by the season's rules (default) or by
 * a set of your own, loaded from any season of the game's data and edited: who each leader boost is for (types,
 * classes, tags, character groups, picked characters), its requirement cut, extra uses and stat boosts, and the rules
 * for both teams. Each boost shows its tags as chips and the units that would get it. Sets are shared by code.
 */
import { useMemo, useRef, useState } from "react";
import type { UnitRecord } from "../data/schema";
import type { UnitDb } from "../data/unitDb";
import { gpSeasonRules, leaderCondText, seasonLabel, type GpBoostPart, type GpLeaderCond, type GpSeasonRules, type GpSeasonsFile } from "../engine/gp";
import { copySeason, decodeRuleSet, emptyRuleSet, encodeRuleSet, groupUnits, newPart, partMatches, type GpRuleSetState } from "../engine/gpRuleSet";
import { describeRule } from "../engine/rules";
import { Stepper } from "./controls";
import { RulesEditor } from "./RulesEditor";
import { colorClass, FloatingPop, UnitSearch } from "./TeamEditor";
import { UnitThumb } from "./UnitThumb";
import "./gpRuleSet.css";

const COLORS = ["STR", "DEX", "QCK", "PSY", "INT"];
const CLASSES = ["Fighter", "Slasher", "Striker", "Shooter", "Free Spirit", "Driven", "Cerebral", "Powerhouse"];
/** How many matching units are drawn (the count is always whole). */
const SHOW_MAX = 80;

const toggle = (list: string[] | undefined, v: string) => { const l = list ?? []; return l.includes(v) ? l.filter((x) => x !== v) : [...l, v]; };
/** A condition without empty lists (and `any` only while it means something). */
function tidy(c: GpLeaderCond): GpLeaderCond {
  const out: GpLeaderCond = {};
  for (const k of ["colors", "classes", "tags", "groups"] as const) if (c[k]?.length) out[k] = c[k];
  for (const k of ["units", "ids"] as const) if (c[k]?.length) out[k] = c[k];
  if (c.any && [out.colors, out.classes, out.tags].filter(Boolean).length > 1) out.any = true;
  return out;
}

export function GpRuleSetPanel(props: {
  db: UnitDb;
  file?: GpSeasonsFile;
  /** The picked season's rules (from the game's data). */
  season?: GpSeasonRules;
  state: GpRuleSetState;
  onState: (s: GpRuleSetState) => void;
  /** Units in your box (listed first among the matches). */
  owned?: Set<number>;
  onNotice?: (text: string) => void;
}) {
  const { db, file, season, state } = props;
  const set = state.set;
  const seasons = useMemo(() => (file ? [...file.seasons].sort((a, b) => b.start - a.start || b.id - a.id) : []), [file]);
  const [pick, setPick] = useState<number>();
  const chosen = seasons.find((s) => s.id === (pick ?? season?.id)) ?? seasons[0];
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string>();
  /** Editing the set uses it (as editing Pirate Rumble's rules stops following the game's). */
  const edit = (s: GpSeasonRules) => props.onState({ use: "mine", set: s });
  const putPart = (i: number, p: GpBoostPart) => set && edit({ ...set, parts: set.parts.map((x, j) => (j === i ? p : x)) });
  const tags = useMemo(() => [...new Set([...db.all.flatMap((u) => u.tags), ...Object.values(file?.tags ?? {}).filter((t): t is string => !!t)])].sort(), [db, file]);
  const groups = useMemo(() => Object.values(file?.groups ?? {}).map((g) => g.name).filter((n): n is string => !!n).sort(), [file]);
  // units with Rumble data (a GP leader needs a GP kit too, which the index doesn't say)
  const pool = useMemo(() => db.all.filter((u) => u.style), [db]);

  const loadSeason = () => {
    if (!file || !chosen) return;
    edit(copySeason(gpSeasonRules(file, chosen), `Season ${seasonLabel(chosen)}`));
    props.onNotice?.(`Grand Party: the season ${seasonLabel(chosen)} is loaded into your rule set, and your rule set is in use.`);
  };
  const copyCode = () => {
    if (!set) return;
    const c = encodeRuleSet(set);
    setCode(c);
    setErr(undefined);
    void navigator.clipboard?.writeText(c).then(() => props.onNotice?.("Rule set code copied."), () => props.onNotice?.("Copy the code from the box."));
  };
  const loadCode = () => {
    try {
      const s = decodeRuleSet(code);
      edit(s);
      setErr(undefined);
      setCode("");
      props.onNotice?.(`Grand Party: loaded the rule set “${s.name || "Untitled"}” (${s.parts.length} boost${s.parts.length === 1 ? "" : "s"}, ${s.rules.length} rule${s.rules.length === 1 ? "" : "s"}).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="gp-ruleset">
      <h4>Rules</h4>
      <div className="ed-row gp-rs-use" role="radiogroup" aria-label="Which Grand Party rules">
        <label className="check-row" title="The season picked above: its rules and boosted leaders, from the game's data">
          <input type="radio" name="gp-rs-use" checked={state.use === "season" || !set} onChange={() => props.onState({ ...state, use: "season" })} />
          As the season says
        </label>
        <label className="check-row" title={set ? "Your own rule set (below): its rules and leader boosts replace the season's" : "Load a season into your rule set (or start an empty one) first"}>
          <input type="radio" name="gp-rs-use" disabled={!set} checked={state.use === "mine" && !!set} onChange={() => set && props.onState({ ...state, use: "mine" })} />
          <span>My rule set{set ? <span className="muted"> “{set.name || "Untitled"}”</span> : null}</span>
        </label>
      </div>
      {file && (
        <div className="ed-row">
          <span>Load season</span>
          <select value={chosen?.id ?? ""} onChange={(e) => setPick(Number(e.target.value))} aria-label="Season to load">
            {seasons.map((s) => <option key={s.id} value={s.id}>{seasonLabel(s)}{s.id === season?.id ? " · picked above" : ""}</option>)}
          </select>
          <button disabled={!chosen} title="Copy this season's rules and leader boosts into your rule set (it replaces what's there), to edit them" onClick={loadSeason}>Into my rule set</button>
          <button className="link" title="An empty rule set: no boosts, no rules" onClick={() => edit(emptyRuleSet())}>Start empty</button>
        </div>
      )}
      <div className="ed-row">
        <span>Share</span>
        <button disabled={!set} title="Copy your rule set as a code (RSGR1.…) to share it" onClick={copyCode}>Copy code</button>
        <input className="name-input gp-rs-code" value={code} placeholder="Paste a rule set code (RSGR1.…)" onChange={(e) => { setCode(e.target.value); setErr(undefined); }} onFocus={(e) => e.target.select()} />
        <button disabled={!code.trim() || code === (set ? encodeRuleSet(set) : "")} title="Load the pasted code into your rule set (it replaces what's there)" onClick={loadCode}>Load code</button>
      </div>
      {err && <p className="error small">{err}</p>}

      {state.use === "season" || !set ? (
        season && (
          <div className="gp-rs-parts">
            <p className="muted small">The season's leader boosts (load it into your rule set to change them):</p>
            {season.parts.length === 0 && <p className="muted small">No leader boosts this season.</p>}
            {season.parts.map((p, i) => <PartView key={i} index={i} part={p} pool={pool} owned={props.owned} />)}
          </div>
        )
      ) : (
        <div className="gp-rs-edit">
          <p className="muted small">Your rule set is in use: the season picked above isn't (battles, win rates, full GP runs and the team generator all use this set).</p>
          <div className="ed-row">
            <span>Name</span>
            <input className="name-input gp-rs-name" value={set.name ?? ""} maxLength={60} placeholder="Name of this rule set" onChange={(e) => edit({ ...set, name: e.target.value })} />
            {set.from !== undefined && <span className="muted small">copied from season {file?.seasons.find((s) => s.id === set.from) ? seasonLabel(file.seasons.find((s) => s.id === set.from)!) : `#${set.from}`}</span>}
          </div>
          <details className="mini">
            <summary>Description <span className="muted small">(the season's text, for reference)</span></summary>
            <textarea className="gp-rs-text" value={set.text} rows={3} onChange={(e) => edit({ ...set, text: e.target.value })} />
          </details>
          <details className="mini" open={set.rules.length > 0}>
            <summary>Rules for both teams ({set.rules.length})</summary>
            <RulesEditor db={db} rules={set.rules} onChange={(rules) => edit({ ...set, rules })} />
          </details>
          <h5 className="gp-rs-h">Leader boosts ({set.parts.length})</h5>
          {set.parts.map((p, i) => (
            <PartEditor key={i} index={i} part={p} pool={pool} owned={props.owned} db={db} file={file} tags={tags} groups={groups}
              onChange={(np) => putPart(i, np)} onRemove={() => edit({ ...set, parts: set.parts.filter((_, j) => j !== i) })} />
          ))}
          <button onClick={() => edit({ ...set, parts: [...set.parts, newPart()] })} title="Another leader boost: a team whose GP leader matches it gets it">+ Add leader boost</button>
          {set.notes.length > 0 && <p className="muted small">From the season's data, not used: {set.notes.join("; ")}.</p>}
        </div>
      )}
    </div>
  );
}

/** A boost's numbers in words. */
const partSummary = (p: GpBoostPart) =>
  [p.reqCutPct ? `requirement −${p.reqCutPct}%` : "", p.extraUses ? `uses ${p.extraUses > 0 ? "+" : ""}${p.extraUses}` : "", p.rules.length ? `${p.rules.length} stat boost${p.rules.length === 1 ? "" : "s"}${p.foe ? " for the team facing it" : ""}` : ""]
    .filter(Boolean).join(", ") || "nothing";

/** Tags as chips (the season's "[Elbaph Arc] [Royalty]"). */
function TagChips(props: { tags?: string[]; onRemove?: (t: string) => void }) {
  if (!props.tags?.length) return null;
  return (
    <span className="gp-rs-chips">
      {props.tags.map((t) => (
        <span key={t} className="gp-rs-tag">{t}{props.onRemove && <button className="icon" title={`Remove [${t}]`} aria-label={`Remove ${t}`} onClick={() => props.onRemove!(t)}>×</button>}</span>
      ))}
    </span>
  );
}

/** Who gets a boost: how many units match (in your box), and their thumbnails in a collapsible. */
function Matches(props: { when: GpLeaderCond; pool: UnitRecord[]; owned?: Set<number> }) {
  const list = useMemo(() => partMatches(props.pool, props.when, props.owned), [props.pool, props.when, props.owned]);
  const mine = props.owned ? list.filter((u) => props.owned!.has(u.id)).length : 0;
  return (
    <details className="mini gp-rs-matches">
      <summary title="Units whose type / class / tags match (any with a GP kit can be the leader)">
        Who gets it: {list.length} unit{list.length === 1 ? "" : "s"}{props.owned ? <span className="muted small"> ({mine} in your box)</span> : null}
      </summary>
      <div className="gp-rs-thumbs">
        {list.slice(0, SHOW_MAX).map((u) => (
          <span key={u.id} className={`gp-rs-thumb ${props.owned?.has(u.id) ? "owned" : ""}`} title={`#${u.id} ${u.name}${props.owned?.has(u.id) ? " (in your box)" : ""}`}>
            <UnitThumb id={u.id} size={32} colorClass={colorClass(u)} />
          </span>
        ))}
        {list.length > SHOW_MAX && <span className="muted small">… and {list.length - SHOW_MAX} more</span>}
      </div>
    </details>
  );
}

/** A season's boost, read only. */
function PartView(props: { index: number; part: GpBoostPart; pool: UnitRecord[]; owned?: Set<number> }) {
  const p = props.part;
  return (
    <div className="gp-rs-part">
      <div className="gp-rs-part-head"><b>Boost {props.index + 1}:</b> if the leader is {leaderCondText(p.when)} <TagChips tags={p.when.tags} /></div>
      <div className="small">{partSummary(p)}</div>
      {p.rules.length > 0 && <ul className="kit-lines small">{p.rules.map((r, i) => <li key={i}>{describeRule(r)}</li>)}</ul>}
      <Matches when={p.when} pool={props.pool} owned={props.owned} />
    </div>
  );
}

/** One boost of your set, editable. */
function PartEditor(props: {
  index: number; part: GpBoostPart; pool: UnitRecord[]; owned?: Set<number>; db: UnitDb; file?: GpSeasonsFile; tags: string[]; groups: string[];
  onChange: (p: GpBoostPart) => void; onRemove: () => void;
}) {
  const { part: p, db } = props;
  const w = p.when;
  const setWhen = (c: GpLeaderCond) => props.onChange({ ...p, when: tidy(c) });
  const [tag, setTag] = useState("");
  const [picking, setPicking] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const addTag = () => { const t = tag.trim().replace(/^\[|\]$/g, ""); if (t && !w.tags?.includes(t)) setWhen({ ...w, tags: [...(w.tags ?? []), t] }); setTag(""); };
  const setGroups = (groups: string[]) => setWhen({ ...w, groups, units: groupUnits(props.file, groups) });
  const kinds = [w.colors, w.classes, w.tags].filter((x) => x?.length).length;
  const listId = `gp-rs-tags-${props.index}`;

  return (
    <div className="gp-rs-part" ref={anchor}>
      <div className="gp-rs-part-head">
        <b>Boost {props.index + 1}:</b> if the leader is {leaderCondText(w)}
        <button className="icon remove" title="Remove this boost" aria-label="Remove this boost" onClick={props.onRemove}>×</button>
      </div>
      <div className="chips">
        <span className="chips-label">Type</span>
        {COLORS.map((c) => <button key={c} className={`chip-btn type-${c} ${w.colors?.includes(c) ? "on" : ""}`} aria-pressed={!!w.colors?.includes(c)} onClick={() => setWhen({ ...w, colors: toggle(w.colors, c) })}>{c}</button>)}
      </div>
      <div className="chips">
        <span className="chips-label">Class</span>
        {CLASSES.map((c) => <button key={c} className={`chip-btn ${w.classes?.includes(c) ? "on" : ""}`} aria-pressed={!!w.classes?.includes(c)} onClick={() => setWhen({ ...w, classes: toggle(w.classes, c) })}>{c}</button>)}
      </div>
      <div className="chips">
        <span className="chips-label">Tags</span>
        <TagChips tags={w.tags} onRemove={(t) => setWhen({ ...w, tags: w.tags?.filter((x) => x !== t) })} />
        <datalist id={listId}>{props.tags.map((t) => <option key={t} value={t} />)}</datalist>
        <input className="name-input gp-rs-tag-input" list={listId} value={tag} placeholder="add a tag, e.g. Straw Hat Pirates" onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addTag(); }} />
        <button disabled={!tag.trim()} title="Add this tag (a leader with any of the tags counts)" onClick={addTag}>+</button>
      </div>
      <div className="chips">
        <span className="chips-label" title="A leader that is one of these characters gets the boost whatever its type, class and tags">Chars</span>
        {(w.groups ?? []).map((g) => <span key={g} className="gp-rs-tag">“{g}”<button className="icon" title={`Remove ${g}`} onClick={() => setGroups(w.groups!.filter((x) => x !== g))}>×</button></span>)}
        {props.groups.some((g) => !w.groups?.includes(g)) && (
          <select value="" aria-label="Add a character group" title="The game's character groups (every version of that character)" onChange={(e) => e.target.value && setGroups([...(w.groups ?? []), e.target.value])}>
            <option value="">+ group…</option>
            {props.groups.filter((g) => !w.groups?.includes(g)).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        )}
        {(w.ids ?? []).map((id) => {
          const r = db.byId.get(id);
          return (
            <span key={id} className="gp-rs-pick" title={r ? `#${id} ${r.name}` : `#${id}`}>
              {r ? <UnitThumb id={id} size={26} colorClass={colorClass(r)} /> : `#${id}`}
              <button className="icon" title="Remove this character" onClick={() => setWhen({ ...w, ids: w.ids!.filter((x) => x !== id) })}>×</button>
            </span>
          );
        })}
        <button title="Pick a unit: as the leader it gets this boost" onClick={() => setPicking(true)}>+ unit</button>
      </div>
      {kinds > 1 && (
        <label className="check-row small" title="Off: every kind listed must match (the game's “DEX-Striker”). On: any one of them will do">
          <input type="checkbox" checked={!!w.any} onChange={(e) => setWhen({ ...w, any: e.target.checked })} />
          Any one of type / class / tags will do
        </label>
      )}
      <div className="ed-row gp-rs-nums">
        <label title="How much less the GP special's requirement needs (rounded up; the game: 40%)">Requirement −
          <Stepper compact label="Requirement cut %" value={p.reqCutPct} min={0} max={100} step={5} onChange={(v) => v !== undefined && props.onChange({ ...p, reqCutPct: v })} />%
        </label>
        <label title="More (or, negative, fewer) GP special uses (the game: +1)">Uses
          <Stepper compact label="Extra uses" value={p.extraUses} min={-5} max={5} step={1} onChange={(v) => v !== undefined && props.onChange({ ...p, extraUses: v })} />
        </label>
        <label title="Who the stat boosts below go to: the matching leader's team (the game), or the team facing that leader">Stat boosts for
          <select value={p.foe ? "foe" : "team"} onChange={(e) => props.onChange({ ...p, foe: e.target.value === "foe" || undefined })}>
            <option value="team">the leader's team</option>
            <option value="foe">the team facing it</option>
          </select>
        </label>
      </div>
      <details className="mini" open={p.rules.length > 0 && p.rules.length <= 3}>
        <summary>Stat boosts ({p.rules.length})</summary>
        <RulesEditor db={db} rules={p.rules} noSide onChange={(rules) => props.onChange({ ...p, rules })} />
      </details>
      <Matches when={w} pool={props.pool} owned={props.owned} />
      {picking && (
        <FloatingPop anchor={anchor} offset={40}>
          <UnitSearch db={db} autoFocus onCancel={() => setPicking(false)} onPick={(u: UnitRecord) => { setPicking(false); if (!w.ids?.includes(u.id)) setWhen({ ...w, ids: [...(w.ids ?? []), u.id] }); }} />
        </FloatingPop>
      )}
    </div>
  );
}
