/**
 * Pirate Rumble rule sets (user, 2026-11-22): the game's rules in effect today by default (from the game data, updated
 * by Sync Data.bat), any Rumble stage's rules, and your own saved sets.
 */
import { useEffect, useMemo, useState } from "react";
import { listStages, loadRumbleRules, seasonInfo, stageAt, stageChangeTime, stageLabel as labelOf, stageRules, type GameStage, type RumbleRulesFile } from "../engine/gameRules";
import { gameRule, type GlobalRule } from "../engine/rules";
import { Typed } from "./Typed";
import { SourceSwitch, type Source } from "./SourceSwitch";

export interface RuleSet { name: string; rules: GlobalRule[]; savedAt: number }
const SETS_KEY = "rumble-sim-rule-sets-v1";
/** The stage the rules were loaded from (not today's); NONE = no season rules, only the game's last-30-s rule (user 2026-12-20). */
const NONE = 0;
const STAGE_KEY = "rumble-sim-rules-stage";
const loadStage = (): number | undefined => { try { const v = localStorage.getItem(STAGE_KEY); return v ? Number(v) : undefined; } catch { return undefined; } };
const saveStage = (id: number | undefined) => { try { if (id == null) localStorage.removeItem(STAGE_KEY); else localStorage.setItem(STAGE_KEY, String(id)); } catch { /* storage unavailable */ } };
const loadSets = (): RuleSet[] => { try { return JSON.parse(localStorage.getItem(SETS_KEY) ?? "[]") as RuleSet[]; } catch { return []; } };

export function RuleSets(props: {
  rules: GlobalRule[];
  /** The rules follow the game's current stage (changed on every visit). */
  follow: boolean;
  onFollow: (on: boolean) => void;
  onRules: (rules: GlobalRule[], what: string) => void;
  /** The game's rules (locked) or your own. */
  view: Source;
  onView: (v: Source) => void;
  /** Every unit (name and release date): each season is named after its unit (seasonInfo). */
  units?: readonly { id: number; name: string; released?: string; game?: { released?: string } }[];
}) {
  const { view, onView: setView } = props;
  const [file, setFile] = useState<RumbleRulesFile>();
  const [err, setErr] = useState<string>();
  const [stageId, setStageId] = useState<number | undefined>(loadStage);
  const [sets, setSetsRaw] = useState<RuleSet[]>(loadSets);
  const [pick, setPick] = useState(0);
  const [name, setName] = useState("");
  const setSets = (s: RuleSet[]) => { setSetsRaw(s); try { localStorage.setItem(SETS_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } };
  useEffect(() => { loadRumbleRules().then(setFile, (e) => setErr(String(e))); }, []);
  const seasons = useMemo(() => (file ? seasonInfo(file, props.units) : undefined), [file, props.units]);
  const stageLabel = (s: GameStage) => labelOf(s, undefined, seasons?.get(s.arena));
  const today = file ? stageAt(file) : undefined;
  const stages = file ? listStages(file).sort((a, b) => b.start - a.start || b.id - a.id) : [];

  // the game's stage the rules came from (when not following today's)
  const pickedStage = stages.find((s) => s.id === stageId);
  const none = !props.follow && stageId === NONE;
  const value = none ? String(NONE) : props.follow || !pickedStage ? "" : String(pickedStage.id);
  const choose = (v: string) => {
    if (!file) return;
    if (!v) {
      if (!today) return;
      props.onFollow(true); setStageId(undefined); saveStage(undefined);
      props.onRules(stageRules(file, today).rules, `today's rules: ${stageLabel(today)}`);
      return;
    }
    if (v === String(NONE)) {
      props.onFollow(false); setStageId(NONE); saveStage(NONE);
      props.onRules([gameRule("last30")], "none");
      return;
    }
    const st = stages.find((s) => String(s.id) === v);
    if (!st) return;
    props.onFollow(false); setStageId(st.id); saveStage(st.id);
    props.onRules(stageRules(file, st).rules, stageLabel(st));
  };
  // rules changed by hand: they're your own now
  const gameRules = file && (props.follow ? today : pickedStage);
  const differs = none ? JSON.stringify(props.rules) !== JSON.stringify([gameRule("last30")]) : !!gameRules && JSON.stringify(stageRules(file!, gameRules).rules) !== JSON.stringify(props.rules);
  useEffect(() => { if (view === "game" && file && (differs || (!props.follow && !pickedStage && !none))) setView("mine"); }, [differs, file]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = props.follow ? today : pickedStage;

  return (
    <div className="rule-sets">
      {err && <p className="error small">Couldn't load the game's rules: {err}</p>}
      <SourceSwitch what="Rules" value={view}
        gameTitle="The rules of a Rumble stage, from the game's data (today's by default: they change with the game)"
        mineTitle="Rules you make or edit yourself, and your saved rule sets"
        onChange={(v) => { setView(v); if (v === "game") choose(value); else props.onFollow(false); }} />
      {view === "game" && file && (
        <>
          <div className="ed-row">
            <span>Stage</span>
            <select value={value} onChange={(e) => choose(e.target.value)}>
              <option value={String(NONE)}>None (only the last 30 s rule)</option>
              {today && <option value="">Today's: {stageLabel(today)} (changes with the game)</option>}
              {stages.map((s) => <option key={s.id} value={s.id}>{stageLabel(s)}{s.id === today?.id ? " · today" : ""}</option>)}
            </select>
          </div>
          <div className="muted small">Stages change at 12:00 Japan time ({stageChangeTime()} your time). To change them, switch to My own.</div>
          {none && <div className="muted small rule-text">No season rules: only the game's own boost in the last 30 seconds.</div>}
          {shown && !none && <div className="muted small rule-text"><Typed text={shown.text} /></div>}
        </>
      )}
      {view === "mine" && (
        <>
          <div className="ed-row">
            <span>My rule sets</span>
            {sets.length > 0 && (
              <>
                <select value={pick} onChange={(e) => setPick(Number(e.target.value))}>{sets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select>
                <button onClick={() => { const s = sets[pick]; if (s) { props.onFollow(false); props.onRules(s.rules, `your set “${s.name}”`); } }}>Load</button>
                <button className="link danger" onClick={() => { setSets(sets.filter((_, i) => i !== pick)); setPick(0); }}>Delete</button>
              </>
            )}
            <input className="name-input" value={name} placeholder="name for the current rules" maxLength={40} onChange={(e) => setName(e.target.value)} />
            <button disabled={!name.trim()} onClick={() => { setSets([{ name: name.trim(), rules: props.rules, savedAt: Date.now() }, ...sets.filter((s) => s.name !== name.trim())]); setName(""); setPick(0); }}>Save current</button>
          </div>
          <div className="muted small">Edit the rules below; save them to load them again later.</div>
        </>
      )}
    </div>
  );
}
