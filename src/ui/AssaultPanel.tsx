/**
 * Assault Rumble UI (docs/PLAN_MODES.md section 2): the score settings (extra damage at 0 HP, the modifiers), one
 * battle's score, and a run's score statistics.
 */
import { SourceSwitch } from "./SourceSwitch";
import { useEffect, useState } from "react";
import { assaultImmortal, assaultMultiplier, assaultScore, customFromSelections, defeatBonus, RECRUIT_BOOSTS, scoreParts, type AssaultModifier, type AssaultSettings, type TrustyPick } from "../engine/assault";
import { BOSS_TEAM_MAX, newBossId, type BossDef } from "../engine/boss";
import { assaultLevelMult, bossStats, gameBossTeam, loadAssaultSeasons, seasonRules, specialEffects, type AssaultSeasons } from "../engine/gameKit";
import type { GlobalRule } from "../engine/rules";
import { UnitThumb } from "./UnitThumb";
import type { ScoreStats, ValueStats } from "../sim/simulate";
import type { SimResult } from "../sim/types";
import { Segmented } from "./controls";
import { usePersistedChoice } from "./persist";
import { Typed } from "./Typed";

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function AssaultSettingsEditor(props: { settings: AssaultSettings; onChange: (s: AssaultSettings) => void }) {
  const s = props.settings;
  const setMod = (i: number, patch: Partial<AssaultModifier>) => props.onChange({ ...s, modifiers: s.modifiers.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const immortal = assaultImmortal(s);
  const recruitKnown = s.recruit === 1 || RECRUIT_BOOSTS.some(([, x]) => Math.abs(x - s.recruit) < 1e-9);
  return (
    <div className="assault-settings">
      <SourceSwitch what="Multipliers" value={s.custom ? "mine" : "game"}
        gameTitle="Worked out from the boss team loaded, the trusty characters and your OPTC level, as the game does"
        mineTitle="Set the multipliers yourself"
        onChange={(v) => props.onChange(v === "mine" ? { ...s, custom: true, modifiers: customFromSelections(s), immortal: s.level >= 10 } : { ...s, custom: false })} />
      {!s.custom && (
        <>
          <label className="ed-row" title="Your account's OPTC level (not your Pirate Level) boosts every Assault score (game data). The results screen doesn't show it.">
            <span>Your OPTC level</span>
            <select value={recruitKnown ? String(s.recruit) : "other"} onChange={(e) => { if (e.target.value !== "other") props.onChange({ ...s, recruit: Number(e.target.value) }); }}>
              <option value="1">below 58 (no bonus)</option>
              {RECRUIT_BOOSTS.map(([lv, x]) => <option key={lv} value={String(x)}>{lv}+ (×{x.toFixed(2)})</option>)}
              {!recruitKnown && <option value="other">×{s.recruit}</option>}
            </select>
          </label>
          <table className="score-parts small">
            <tbody>
              <tr><td>Assault Lv {s.level}{s.level >= 10 ? " (max)" : ""}</td><td>×{assaultLevelMult(s.level).toFixed(3).replace(/0$/, "")}</td><td className="muted">from the boss team loaded{s.level >= 10 ? "; bosses stay at 0 HP (Break!)" : "; bosses go down like any unit"}</td></tr>
              <tr><td>Defeat</td><td>×1.00 to ×2.00</td><td className="muted">when every boss is defeated: ×2.00 if the first boss breaks within 10 s, then 0.05 less per 5 s (fitted to the results checked)</td></tr>
              <tr><td>Trusty</td><td>×{s.trusty.mult.toFixed(2)}</td><td className="muted">the trusty characters ticked above (each multiplies)</td></tr>
              <tr><td>OPTC level</td><td>×{s.recruit.toFixed(2)}</td><td className="muted">not shown on the results screen</td></tr>
            </tbody>
          </table>
        </>
      )}
      <label className={`ed-row ${immortal ? "" : "disabled"}`} title="It's unknown whether a boss in Break takes more damage, so the default is none.">
        <span>Boss in Break (0 HP) takes</span>
        <input type="number" className="num-input sm" min={0} step={5} value={s.zeroTakenPct} onChange={(e) => props.onChange({ ...s, zeroTakenPct: Math.max(0, Number(e.target.value) || 0) })} />
        <span className="muted small">% more damage (×{(1 + s.zeroTakenPct / 100).toFixed(2)})</span>
      </label>
      {s.custom && (
        <>
          <label className="check-row" title="At the max Assault Lv (10) a boss at 0 HP stays in the battle and keeps acting; at lower levels bosses go down like any unit">
            <input type="checkbox" checked={s.immortal} onChange={(e) => props.onChange({ ...s, immortal: e.target.checked })} />
            Max Assault Lv: bosses stay at 0 HP
          </label>
          <div className="table-wrap">
          <table className="preset-table assault-mods">
            <thead><tr><th /><th>Score modifier</th><th>×</th><th>Applies</th><th /></tr></thead>
            <tbody>
              {s.modifiers.map((m, i) => (
                <tr key={m.id} className={m.enabled ? "" : "off"}>
                  <td><input type="checkbox" checked={m.enabled} onChange={(e) => setMod(i, { enabled: e.target.checked })} /></td>
                  <td><input className="name-input" value={m.label} onChange={(e) => setMod(i, { label: e.target.value })} /></td>
                  <td>
                    {m.byTime
                      ? null
                      : <input type="number" className="num-input sm" step={0.1} min={0} value={m.mult} onChange={(e) => setMod(i, { mult: Math.max(0, Number(e.target.value) || 0) })} />}
                    {m.when === "defeat" && (
                      <label className="small check-row" title="x2.00 if the first boss breaks within 10 s, then 0.05 less per 5 s (fitted to the results checked). Untick for a fixed number.">
                        <input type="checkbox" checked={!!m.byTime} onChange={(e) => setMod(i, { byTime: e.target.checked || undefined })} /> by break time
                      </label>
                    )}
                  </td>
                  <td>
                    <select value={m.when} onChange={(e) => setMod(i, { when: e.target.value as AssaultModifier["when"] })}>
                      <option value="always">always</option>
                      <option value="defeat">if every boss is defeated</option>
                    </select>
                  </td>
                  <td><button className="icon remove" title="Remove" onClick={() => props.onChange({ ...s, modifiers: s.modifiers.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <button className="link small" onClick={() => props.onChange({ ...s, modifiers: [...s.modifiers, { id: Date.now().toString(36), label: "Modifier", mult: 1.2, enabled: true, when: "always" }] })}>+ modifier</button>
        </>
      )}
      <p className="muted small">Score = (damage dealt to the bosses + life score) × the multipliers that apply. Life score: the HP left on your team, bench at full{immortal ? ", ×2.9 at the max level" : ""}.</p>
    </div>
  );
}

/** One battle's score, part by part. */
export function BattleScore(props: { result: SimResult; settings: AssaultSettings }) {
  const a = props.result.assault;
  if (!a) return null;
  const m = assaultMultiplier(a, props.settings);
  const bosses = props.result.units.filter((u) => u.side === "def");
  return (
    <div className="battle-score">
      <div className="score-total" title="(damage + life) × modifiers">Score {fmt(assaultScore(a, props.settings))}</div>
      <div className="small">
        Damage {fmt(a.damage)} + life {fmt(a.life)} = {fmt(a.damage + a.life)} × {m.toFixed(2)}
        {" · "}{a.defeated ? "every boss defeated" : `${bosses.filter((b) => b.zeroAt !== undefined || !b.alive).length} of ${bosses.length} bosses defeated`}
      </div>
      <div className="muted small">
        {bosses.map((b) => `${b.name}: ${b.zeroAt !== undefined ? `0 HP at ${b.zeroAt.toFixed(1)}s` : !b.alive ? "KO'd" : `${fmt(b.hp)} HP left`}, took ${fmt(b.damageTaken)}`).join(" · ")}
      </div>
      <div className="muted small">
        {scoreParts(a, props.settings).map((p) => `${p.label} ×${p.mult.toFixed(2)}`).join(" · ")}
        {a.firstBreakAt !== undefined && ` · first boss broke at ${a.firstBreakAt.toFixed(1)}s${a.defeated ? "" : ` (defeat bonus ×${defeatBonus(a.firstBreakAt).toFixed(2)} if every boss had been defeated)`}`}
      </div>
    </div>
  );
}

type ScoreView = "full" | "damage";
/** The two views of a run's scores: what each number is called, and the line that says what's in it. */
const SCORE_VIEWS: Record<ScoreView, { noun: string; Noun: string; about: string }> = {
  full: { noun: "score", Noun: "Score", about: "The final score: (damage + life score) × the multipliers, such as the defeat bonus." },
  damage: { noun: "damage", Noun: "Damage", about: "Only the damage dealt to the bosses: no life score, defeat bonus or other multipliers." },
};

/**
 * A run's scores: average with its 95% range, spread, best / worst seeds, a histogram; of the full score or of the
 * damage alone (user 2026-12-30). Both are collected during the run, so switching plays nothing again.
 */
export function ScoreSummary(props: { score: ScoreStats; onPick: (seed: number) => void }) {
  const [view, setView] = usePersistedChoice<ScoreView>("rumble-sim-score-view", ["full", "damage"], "full");
  const { n, defeated, lifeSum, damage } = props.score;
  const s: ValueStats = view === "damage" ? damage : props.score;
  const { noun, Noun, about } = SCORE_VIEWS[view];
  const mean = s.sum / n;
  const sd = Math.sqrt(Math.max(0, s.sumSq / n - mean * mean));
  const margin = (1.96 * sd) / Math.sqrt(n);
  // 30 bins from the lowest to the highest value
  const BINS = 30;
  const width = (s.max - s.min) / BINS || 1;
  const bins = new Array<number>(BINS).fill(0);
  for (const v of s.sample) bins[Math.min(BINS - 1, Math.floor((v - s.min) / width))]!++;
  const top = Math.max(1, ...bins);
  return (
    <div className="score-summary">
      <div className="score-view">
        <Segmented<ScoreView> label="Show" value={view} onChange={setView}
          options={[{ value: "full", label: "Full score" }, { value: "damage", label: "Damage only" }]} />
        <span className="muted small" aria-live="polite">{about}</span>
      </div>
      <div className="stats">
        <div className="stat"><div className="stat-label">Average {noun}</div><div className="stat-value">{fmt(mean)}</div><div className="stat-sub">± {fmt(margin)} (95%), spread {fmt(sd)}</div></div>
        <div className="stat"><div className="stat-label">Best / worst {noun}</div><div className="stat-value">{fmt(s.max)}</div><div className="stat-sub">worst {fmt(s.min)}</div></div>
        <div className="stat"><div className="stat-label">Boss team defeated</div><div className="stat-value">{((defeated / n) * 100).toFixed(1)}%</div><div className="stat-sub">of {fmt(n)} battles</div></div>
        {view === "full" && <div className="stat"><div className="stat-label">Avg damage / life</div><div className="stat-value">{fmt(damage.sum / n)}</div><div className="stat-sub">life {fmt(lifeSum / n)}</div></div>}
      </div>
      {n > 1 && s.max > s.min && (
        <>
          <div className="score-hist" role="img" title={`How often each ${noun} came up`} aria-label={`How often each ${noun} came up, from ${fmt(s.min)} to ${fmt(s.max)}`}>
            {bins.map((c, k) => (
              <div key={k} className="hist-bar" style={{ height: `${(c / top) * 100}%` }} title={`${Noun} ${fmt(s.min + k * width)}–${fmt(s.min + (k + 1) * width)}: ${c} battle${c === 1 ? "" : "s"}`} />
            ))}
          </div>
          <div className="winbar-axis score-axis muted"><span>{fmt(s.min)}</span><span>{noun}</span><span>{fmt(s.max)}</span></div>
        </>
      )}
      <div className="seed-lists">
        <SeedChips label={view === "damage" ? "Most damage seeds" : "Best seeds"} what={Noun} list={s.best} onPick={props.onPick} />
        <SeedChips label={view === "damage" ? "Least damage seeds" : "Worst seeds"} what={Noun} list={s.worst} onPick={props.onPick} />
      </div>
    </div>
  );
}

function SeedChips(props: { label: string; what: string; list: { seed: number; value: number }[]; onPick: (s: number) => void }) {
  return (
    <div className="stat seed-box">
      <div className="stat-label seed-head"><span>{props.label}</span></div>
      <div className="seed-scroll">
        {props.list.map((x) => <button key={x.seed} className="seed-chip" title={`${props.what} ${fmt(x.value)}: run this battle`} onClick={() => props.onPick(x.seed)}>{x.seed}</button>)}
      </div>
    </div>
  );
}

/** A season's trusty multiplier for the owned ones: each multiplies (user 2026-12-01: two x1.4 = x1.96). */
function trustyMult(season: { trusty: { unitId: number | null; coef: number }[] }, owned: number[]): number {
  const set = new Set(owned);
  return Math.round(season.trusty.filter((t) => t.unitId != null && set.has(t.unitId)).reduce((m, t) => m * t.coef, 1) * 10000) / 10000;
}

/**
 * Load an Assault Rumble boss team straight from the game's data (public/game/assault-seasons.json): a season, one of
 * its boss teams and an Assault Lv. Loading sets the boss team (stats, kits, resistances, attack patterns from the
 * game), that team's season rules, and the Assault Lv. The trusty characters ticked here set the score's Trusty
 * multiplier right away (user 2026-12-01); the box ticks them only when another season is picked.
 */
export function GameBossLoader(props: {
  /** Unit ids in My box (a trusty character there counts as owned). */
  owned: Set<number>;
  onLoad: (x: { bosses: BossDef[]; rules: GlobalRule[]; level: number; title: string }) => void;
  /** The owned trusty characters picked, and their change. */
  trusty: TrustyPick;
  onTrusty: (t: TrustyPick) => void;
  /** The boss team is empty (a first visit): load today's team at the max level once the seasons are in, so the run
   *  buttons work right away. */
  autoLoad?: boolean;
}) {
  const [data, setData] = useState<AssaultSeasons>();
  const [err, setErr] = useState<string>();
  const [seasonId, setSeasonId] = useState<number>();
  const [teamIdx, setTeamIdx] = useState(0);
  const [level, setLevel] = useState(10); // the max level by default (user, 2026-11-22)
  useEffect(() => { loadAssaultSeasons().then(setData, (e) => setErr(String(e))); }, []);
  const now = Date.now() / 1000;
  const isNow = (s: { start: number; end: number }) => s.start <= now && now <= s.end;
  // today's first, as in every mode's game lists (user 2026-12-04)
  const seasons = data ? [...data.seasons].sort((a, b) => Number(isNow(b)) - Number(isNow(a)) || b.id - a.id) : [];
  const season = data ? seasons.find((s) => s.id === seasonId) ?? seasons.find((s) => s.start <= now && now <= s.end) ?? seasons[0]! : undefined;
  /** A season's trusty characters ticked from the box (a season picked for the first time). */
  const fromBox = (se: NonNullable<typeof season>): TrustyPick => {
    const owned = se.trusty.filter((t) => t.unitId != null && props.owned.has(t.unitId)).map((t) => t.unitId!);
    return { season: se.id, owned, mult: trustyMult(se, owned) };
  };
  // another season than the ticks are for: start again from the box
  useEffect(() => { if (season && props.trusty.season !== season.id) props.onTrusty(fromBox(season)); }, [season?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // first visit: today's boss team without a click (an empty boss team can't run)
  const [autoDone, setAutoDone] = useState(false);
  useEffect(() => {
    if (!props.autoLoad || autoDone || !data || !season) return;
    setAutoDone(true);
    const team = season.teams[0];
    const lv = team?.levels.find((l) => l.level === level) ?? team?.levels[0];
    if (!team || !lv || !data.decks[String(lv.deck)]?.units.length) return;
    const taken = new Set<number>();
    const bosses = gameBossTeam(data, season, team, lv.level, () => { const id = newBossId(taken); taken.add(id); return id; });
    props.onLoad({
      bosses,
      rules: seasonRules(season, team, data.tags).map((r) => ({ ...r, source: `assault:${season.id}:${team.boss}` })),
      level: lv.level, title: `${team.name} boss team (Assault Lv ${lv.level}, season ${season.id})`,
    });
  }, [props.autoLoad, autoDone, data, season?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="error small">Couldn't load the game's Assault Rumble data: {err}</p>;
  if (!data) return <p className="muted small">Loading the game's Assault Rumble seasons…</p>;
  if (!season) return null;
  const team = season.teams[Math.min(teamIdx, season.teams.length - 1)]!;
  const lv = team.levels.find((l) => l.level === level) ?? team.levels[0]!;
  const deck = data.decks[String(lv.deck)];
  const pick = props.trusty.season === season.id ? props.trusty : fromBox(season);
  const ownedNow = new Set(pick.owned);
  const date = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const load = () => {
    const taken = new Set<number>();
    const bosses = gameBossTeam(data, season, team, level, () => { const id = newBossId(taken); taken.add(id); return id; });
    props.onLoad({
      bosses,
      rules: seasonRules(season, team, data.tags).map((r) => ({ ...r, source: `assault:${season.id}:${team.boss}` })),
      level, title: `${team.name} boss team (Assault Lv ${level}, season ${season.id})`,
    });
  };
  return (
    <div className="game-loader">
      <div className="ed-row">
        <span>Season</span>
        <select value={season.id} onChange={(e) => { setSeasonId(Number(e.target.value)); setTeamIdx(0); }}>
          {seasons.map((s) => <option key={s.id} value={s.id}>{`${isNow(s) ? "Today's: " : ""}#${s.id}: ${s.teams.map((t) => t.name).join(", ")} (${date(s.start)})`}</option>)}
        </select>
      </div>
      <div className="ed-row">
        <span>Boss team</span>
        <select value={teamIdx} onChange={(e) => setTeamIdx(Number(e.target.value))}>{season.teams.map((t, i) => <option key={t.boss} value={i}>{t.name}</option>)}</select>
        <span>Assault Lv</span>
        <select value={level} onChange={(e) => setLevel(Number(e.target.value))} title="The level you're fighting (after a win the results screen shows the next one)">
          {team.levels.map((l) => <option key={l.level} value={l.level}>{l.level}{l.level === 10 ? " (max)" : ""}</option>)}
        </select>
        <span className="muted small">score ×{assaultLevelMult(level)} · boss HP ×{lv.hp} · ATK ×{lv.atk}</span>
      </div>
      <div className="game-boss-preview">
        {deck?.units.slice(0, BOSS_TEAM_MAX).map((u, i) => {
          const st = bossStats(u, lv);
          const sp = u.special ? specialEffects(u.special.text) : { notes: [] as string[] };
          const tip = [`${u.name} - ${u.subName}`, `Special (lv ${u.special?.level ?? "-"}, ${u.special?.ct ?? "-"} s): ${u.special?.text ?? "none"}`, `Ability (lv ${u.ability?.level ?? "-"}): ${u.ability?.text ?? "none"}`, `Resistances: ${u.resist?.text ?? "none"}`].join("\n");
          return (
            <div key={i} className="game-boss" title={tip}>
              {u.baseId != null && <UnitThumb id={u.baseId} size={44} badge={u.color} />}
              <div>
                <div className="small"><b>{u.name}</b> <span className="muted"><Typed text={u.color} /> {u.classes.join("/")} · {u.style}</span></div>
                <div className="small muted">HP {fmt(st.hp)} · ATK {fmt(st.atk)} · RCV {fmt(st.rcv)} · DEF {st.def} · SPD {st.spd}</div>
                {sp.notes.length > 0 && <div className="small warn-text">{sp.notes.length} special part{sp.notes.length === 1 ? "" : "s"} to add by hand</div>}
              </div>
            </div>
          );
        })}
        {deck && deck.additionalBehaviors > 0 && <div className="muted small">Game value “additional behavior count”: {deck.additionalBehaviors} (the main boss, first in the team, gets 1 + this many places in the NEXT queue).</div>}
      </div>
      <div className="muted small">Season rules: <Typed text={season.rulesText} /></div>
      {season.trusty.length > 0 && (
        <div className="ed-row ed-chips" title="Trusty characters: each one you own multiplies the score (they multiply together). Ticking one changes the score right away. Units in My box are ticked when you pick a season.">
          <span>Trusty owned</span>
          {season.trusty.map((t, i) => {
            const on = t.unitId != null && ownedNow.has(t.unitId);
            return (
              <button key={i} className={`ed-chip ${on ? "on" : ""}`} onClick={() => { if (t.unitId == null) return; const n = new Set(ownedNow); if (on) n.delete(t.unitId); else n.add(t.unitId); const owned = [...n]; props.onTrusty({ season: season.id, owned, mult: trustyMult(season, owned) }); }}>
                {t.unitId != null && <UnitThumb id={t.unitId} size={20} />} {t.name} ×{t.coef}
              </button>
            );
          })}
          <span className="muted small">→ Trusty ×{pick.mult.toFixed(2)} (score)</span>
        </div>
      )}
      <div className="row-btns boss-load-row">
        <button className="primary boss-load" disabled={!deck?.units.length} onClick={load}>⬇ Load this boss team</button>
        <span className="muted small">Replaces the boss team and its rules (the season's rules for this team), and sets the Assault Lv.</span>
      </div>
    </div>
  );
}
