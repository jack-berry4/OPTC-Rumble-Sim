import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { PREVIEW_PORTRAITS } from "./data/previewUnits";
import { loadUnitDb, type UnitDb } from "./data/unitDb";
import { noSupporters, teamWithoutSupporters } from "./data/supportOnly";
import type { WinRateSummary } from "./sim/simulate";
import type { SimOptions, SimResult } from "./sim/types";
import { latestChallenge, singleSavedOf } from "./engine/singleMatches";
import { KIZARU_ATTACKERS, NYDATO_AUTHOR, NYDATO_DATE, NYDATO_TEAMS, ROBIN_ATTACKERS, TEST_TEAMS, USOHACHI_ATTACKERS, topNydatoTeam } from "./engine/defaultTeams";
import { placementProblem, ruleBreaks, validateTeam } from "./engine/team";
import { DEFAULT_PRESETS, MAX_CC, MIN_ACCOUNT_CC, type Cc, type PresetDef } from "./engine/stats";
import { AccountCc } from "./ui/AccountCc";
import type { MemberConfig, TeamConfig } from "./engine/types";
import { PresetEditor } from "./ui/PresetEditor";
import { RulesEditor } from "./ui/RulesEditor";
import { APP_DEFAULT_RULES, describeRule, type GlobalRule } from "./engine/rules";
import { DEV_EXTRAS } from "./devExtras";
import { FEATURES } from "./features";
import { RecentPanel } from "./ui/RecentPanel";
import { GenAutoAddSetting, SavedTeamsList, TeamsDialog, SIDE_NAMES, type BuiltInList, type Side } from "./ui/TeamLibrary";
import { AUTHOR_MAX, AUTHOR_PLACEHOLDER, cleanAuthor, teamOnly, type SavedTeam, type TeamShare } from "./engine/teamCode";
import { DefaultBuild, SearchOptions, TeamEditor, type BoxLink, type Dnd, type SlotRef } from "./ui/TeamEditor";
import { usePersistedChoice, usePersistedFlag, usePersistedNumber } from "./ui/persist";
import type { GameMode } from "./engine/types";
import { bossFromUnit, bossMember, BOSS_TEAM_MAX, newBossId, registerBosses, type BossDef } from "./engine/boss";
import { assaultImmortal, migrateAssault, type AssaultSettings } from "./engine/assault";
import { burstNeed, gpCondition, gpSeasonRules, launchOptions, leaderBoost, loadGpSeasons, seasonAt, type GpOptions, type GpSeasonsFile, type GpSideOptions } from "./engine/gp";
import type { Condition } from "./data/schema";
import { AssaultSettingsEditor, BattleScore, GameBossLoader, ScoreSummary } from "./ui/AssaultPanel";
import { assaultLevelMult, loadAssaultSeasons, refreshSeasonRules } from "./engine/gameKit";
import { AccuracyNote, afterAccuracyNote } from "./ui/FirstRunNotice";
import { cleanRuleSetState, type GpRuleSetState } from "./engine/gpRuleSet";
import { DEFAULT_OPT, GpLaunchSettings, GpSettings, GpSpecialChart, GpTimingView, LeaderSlot, NO_AUTO, NO_PINS, type GpState } from "./ui/GpPanel";
import type { RunModeOptions } from "./sim/simulate";
import { RuleSets } from "./ui/RuleSets";
import { BossTeamsDialog, type BossTeamShare, type SavedBossTeam } from "./ui/BossTeams";
import { loadRumbleRules, stageAt, stageRules } from "./engine/gameRules";
import { mergeIntoBox, migrateBoxes, updateCopy, type Boxes } from "./ui/boxes";
import { clearWin, stableSplit, startWin, stopWin, useWinRun } from "./ui/winRun";
import { stabilityOf } from "./engine/stability";
import { stabilityText } from "./ui/genTeams";
import { fixSide, GP_MATCHES, otherTeamUnits, setupPlayable, sidePlayable, withTeam, type GpSetup, type GpSideParty, type SavedGpParty } from "./engine/gpParty";
import type { GenGpParty } from "./ui/Generator";
import { DEFAULT_GP_RUN, type GpRunOptions } from "./ui/gpRunOptions";
import { GpSeasonBanner } from "./ui/GpSeasonBanner";
import { UpdateNotice } from "./ui/UpdateNotice";
import { TouchTips } from "./ui/TouchTips";
import { isNewcomer } from "./ui/newcomer";
import { Guide, StartHere, type Goal } from "./ui/StartHere";
import { Term } from "./ui/Term";
import { plainWin } from "./ui/plainWin";
import { SourceSwitch, type Source } from "./ui/SourceSwitch";
import { startGpRun, stopGpRun, useGpRun } from "./ui/gpRunStore";
import { simPool } from "./ui/simPool";
import { ENGINE_CHOICES, ENGINE_KEY, ENGINE_OPTIONS, engineChoice } from "./ui/engineChoice";
import type { InvestMatchup } from "./ui/InvestPanel";
import type { EngineId } from "./sim/engine";
import { askResetData } from "./ui/resetData";
import { mergeSweeps } from "./engine/gpSweep";
import { compactFrames } from "./sim/compactFrames";

/** The battle replay (field art, SVG field layer) is a large chunk, loaded only once a battle is shown. */
const Replay = lazy(() => import("./ui/Replay").then((m) => ({ default: m.Replay })));
// Loaded after the first screen (their own chunks): the team generator (always mounted, so it follows at once) and the
// screenshot import (when it is opened). The simulator itself loads with the first single battle (runOne).
const GeneratorPanel = lazy(() => import("./ui/Generator").then((m) => ({ default: m.GeneratorPanel })));
const InvestTab = lazy(() => import("./ui/InvestPanel").then((m) => ({ default: m.InvestTab })));
const ImportDialog = lazy(() => import("./ui/ImportDialog").then((m) => ({ default: m.ImportDialog })));
const Wiki = lazy(() => import("./ui/Wiki"));
const TierList = lazy(() => import("./ui/TierList").then((m) => ({ default: m.TierList })));
const NewUnits = lazy(() => import("./ui/NewUnits").then((m) => ({ default: m.NewUnits })));
// panels most visits never open (2026-12-22: out of the first load): My Boxes, the boss editor, the GP rule sets and full GP
const BoxesPage = lazy(() => import("./ui/BoxesPage").then((m) => ({ default: m.BoxesPage })));
const BossEditor = lazy(() => import("./ui/BossEditor").then((m) => ({ default: m.BossEditor })));
const GpRuleSetPanel = lazy(() => import("./ui/GpRuleSet").then((m) => ({ default: m.GpRuleSetPanel })));
const GpPartyPanel = lazy(() => import("./ui/GpParty").then((m) => ({ default: m.GpPartyPanel })));

const STORAGE_KEY = "rumble-sim-teams-v3";
/** Game mode, and each mode's own teams (Rumble keeps the old key). */
const MODE_KEY = "rumble-sim-mode";
const MODES = ([
  ["rumble", "Pirate Rumble", "Regular Rumble battles: your team attacks the opponent's"],
  ["gp", "Grand Party", "Each team has a GP leader: its GP ability works for the team, and you launch its GP special"],
  ["assault", "Assault Rumble", "Your team against up to 4 bosses that never go down: play for the score"],
] as [GameMode, string, string][]).filter(([m]) => m !== "gp" || FEATURES.grandParty); // src/features.ts
const teamsKey = (m: GameMode) => (m === "rumble" ? STORAGE_KEY : `rumble-sim-teams-${m}-v1`);
/** Grand Party note under the generator's title: which GP specials go off. */
const gpGeneratorNote = (gp: GpState, timing: boolean) => {
  const yours = timing ? "your special at its best time (below)" : gp.auto?.atk.on ? "your special as soon as it's full" : "";
  const theirs = gp.auto?.def.on ? "the opponent's as in the game" : "";
  const on = [yours, theirs].filter(Boolean);
  return `Grand Party: teams are rated with both GP leaders' abilities, the season's boosts and its rules. ${on.length ? `GP specials: ${on.join(", ")}; ` : "GP specials aren't launched (tick auto special below to count them); "}launch pins aren't used here.`;
};
/** Grand Party: the season picked and the launch pins (v1 held the old start charge / launch plan / boost editor). */
const GP_KEY = "rumble-sim-gp-v2";
/** Grand Party: the user's own rules (besides the season's). */
const GP_RULES_KEY = "rumble-sim-gp-rules-v1";
/** Grand Party: as the season says, or the user's own rule set (src/engine/gpRuleSet.ts, user 2026-12-01). */
const GP_RULESET_KEY = "rumble-sim-gp-ruleset-v1";
/** The full Grand Party: both sides' 3 teams and leaders, the view and match (docs/GP_FULL_PLAN.md). */
const GP_SETUP_KEY = "rumble-sim-gp-setup-v1";
const GP_PARTIES_KEY = "rumble-sim-gp-parties-v1";
const GP_RUN_KEY = "rumble-sim-gp-run-v1";
const SPEED_KEY = "rumble-sim-battles-per-s";
/** "My box": the units you own (team generator, screenshot import); one box, before My Boxes. */
const BOX_KEY = "rumble-sim-box-v1";
/** My Boxes: several named boxes and the one in use (2026-11-23). */
const BOXES_KEY = "rumble-sim-boxes-v1";
/** The page shown: the simulator (in its game mode) or My Boxes. */
const VIEW_KEY = "rumble-sim-view";
/** The quick build new units get (and the import / generator start from): "Lv 99" unless changed (user, 2026-11-23). */
const DEFAULT_BUILD_KEY = "rumble-sim-default-build";
const ASSAULT_KEY = "rumble-sim-assault-v1";
const RECENT_KEY = "rumble-sim-recent-v1";
const PRESETS_KEY = "rumble-sim-presets-v1";
/** Night mode: follow the system ("auto"), or always light / dark [user 2026-11-18]. */
type Theme = "auto" | "light" | "dark";
const THEME_KEY = "rumble-sim-theme";
const THEMES: [Theme, string, string][] = [
  ["auto", "Auto", "Follow your system's light / dark setting"],
  ["light", "Off", "Always light"],
  ["dark", "On", "Always dark"],
];
/** data-theme on <html>: the stylesheet's dark colors apply with "dark", or with the system's dark mode unless "light". */
function applyTheme(t: Theme) {
  if (t === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}
const SAVED_TEAMS_KEY = "rumble-sim-saved-teams-v1";
/** Set once the test runs' teams / units have been added to Saved teams / Recent units (so deleting them sticks). */
const TEST_TEAMS_KEY = "rumble-sim-test-teams-added-v1";
const TEST_UNITS_KEY = "rumble-sim-test-units-added-v1";
const AUTHOR_KEY = "rumble-sim-default-author";
const SAVED_TEAMS_MAX = 200;
const PANEL_KEY = "rumble-sim-panel-widths";
/** The run panel shown under the teams: one battle (with the replay), the win rate, or the team generator. */
/** The run panels: one battle with the win rate (user, 2026-12-01: the win rate in the same tab, above the battle, as before), and the generator. */
type RunPanel = "battle" | "gen" | "invest";
const RUN_PANEL_KEY = "rumble-sim-run-panel";
/** Phones, tablets upright and narrow windows: the side panel is a drawer over the page, closed at first (layout.css). */
const NARROW = "(max-width: 900px)";
const isNarrow = () => typeof matchMedia === "function" && matchMedia(NARROW).matches;
const RULES_KEY = "rumble-sim-global-rules-v1";
/** Pirate Rumble rules follow the game's stage of the day (default) or are the user's own. */
const RULES_FOLLOW_KEY = "rumble-sim-rules-follow-v1";
/** Assault Rumble's own rules (they come with the boss team), and the saved boss teams. */
const ASSAULT_RULES_KEY = "rumble-sim-assault-rules-v1";
/** Set once the saved season rules have been read again (2026-12-30: they missed the tag and HP rules). */
const ASSAULT_RULES_READ_KEY = "rumble-sim-assault-rules-read";
const BOSS_TEAMS_KEY = "rumble-sim-saved-boss-teams-v1";
/** Your account's cotton candy maximum: a site setting, for every mode's team. */
const ACCOUNT_CC_KEY = "rumble-sim-account-cc-v1";
/** Side panel width while a team's settings are open, and (wider) while both teams are collapsed. */
const PANEL_DEFAULTS = { narrow: 250, wide: 400 };
const RECENT_MAX = 30;

function loadJson<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}
function saveJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable: just won't persist */
  }
}

/**
 * Stored copies of test run 6's Kizaru (exact stats HP 9,005) saved before he was marked LLB 4 get llbLevel 4, so his
 * LLB ability (Shooter HP up) and LLB special apply. Leaves every other member alone.
 */
const fixMember = <M extends MemberConfig | null>(m: M): M =>
  m && m.unitId === 3704 && m.exact?.hp === 9005 && m.llbLevel == null ? { ...m, llbLevel: 4 } : m;
const fixTeam = (t: TeamConfig): TeamConfig => ({ ...t, members: t.members.map(fixMember) });

/** Developer only (src/devExtras.ts): Kizaru 3704, Usohachi 2806, Luffy 2087, King 3137, Nico Robin 4375 as recorded. */
const TEST_UNITS = [KIZARU_ATTACKERS.members[0]!, USOHACHI_ATTACKERS.members[0]!, ...ROBIN_ATTACKERS.members.slice(0, 3)] as MemberConfig[];
const isTestUnit = (m: MemberConfig) => TEST_UNITS.some((u) => JSON.stringify(u) === JSON.stringify(m));
const isTestTeam = (e: SavedTeam) => TEST_TEAMS.some((t) => t.id === e.id);

/** Nydato's teams as saved teams (title, author, made 2026-11-14). */
const NYDATO_SAVED: SavedTeam[] = NYDATO_TEAMS.map((t, i) => ({ id: t.id, title: t.title, authors: [NYDATO_AUTHOR], team: t.team, savedAt: NYDATO_DATE - i }));
/** The built-in team lists (own tabs in the team library). */
const BUILT_IN_TEAMS: BuiltInList[] = [
  { id: "nydato", label: "Nydato's sheet", teams: NYDATO_SAVED },
  // the game's single-match opponents (user 2026-12-12), its Normal and Event tabs: to load, not for the generator
  { id: "single", label: "Single matches", teams: singleSavedOf("normal") },
  { id: "single-event", label: "Event matches", teams: singleSavedOf("event") },
];
/** First visit (user 2026-12-13): Nydato's highest rated team attacks the game's newest Challenge match. */
const withMeta = (e: SavedTeam): TeamConfig => ({ ...e.team, meta: { title: e.title, authors: e.authors } });
const nydatoSaved = (id: string) => NYDATO_SAVED.find((t) => t.id === id) ?? NYDATO_SAVED[0]!;
const firstTeams = {
  atk: withMeta(nydatoSaved(topNydatoTeam(NYDATO_TEAMS)?.id ?? "")),
  def: withMeta(latestChallenge() ?? nydatoSaved("nydato-str")),
};

/** A new boss before the editor: based on Luffy until a unit is picked or copied. */
const newBossDraft = (): BossDef => ({
  id: newBossId(), baseId: 1, name: "New boss", color: "[STR]", classes: ["Fighter"], tags: [], families: [], style: "ATK",
  stats: { hp: 1_000_000, atk: 5_000, rcv: 500, def: 200, spd: 150 },
  abilities: [], special: { cooldown: 30, effects: [] }, pattern: [{ action: "attack", type: "Normal" }], resilience: [], target: { criteria: "near" },
});

/** Always 8 positions (null = empty). */
/** Eight places; a boss team keeps only its first BOSS_TEAM_MAX places (older saves could hold a 5th boss). */
const pad = (t: TeamConfig): TeamConfig => ({
  ...t, members: Array.from({ length: 8 }, (_, i) => { const m = t.members[i] ?? null; return m?.boss && i >= BOSS_TEAM_MAX ? null : m; }),
});

function loadSaved(mode: GameMode = "rumble"): { atk: TeamConfig; def: TeamConfig } | undefined {
  try {
    const raw = localStorage.getItem(teamsKey(mode));
    if (!raw) return undefined;
    const v = JSON.parse(raw) as { atk: TeamConfig; def: TeamConfig };
    return { atk: fixTeam(v.atk), def: fixTeam(v.def) };
  } catch {
    return undefined;
  }
}

/** Loads the lightweight unit index, then runs the simulator app. The 10 MB database is no longer bundled. */
export function App() {
  const [db, setDb] = useState<UnitDb>();
  const [loadError, setLoadError] = useState<string>();
  useEffect(() => {
    let live = true;
    loadUnitDb().then((d) => live && setDb(d), (e) => live && setLoadError(String(e)));
    return () => { live = false; };
  }, []);
  if (loadError) return <div className="app-loading error">Couldn't load the unit database: {loadError}</div>;
  if (!db) return <div className="app-loading" role="status">Loading units…</div>;
  return <Sim db={db} />;
}

/** A mode's teams on a first visit: Nydato's teams; Grand Party gives them leaders; Assault Rumble starts with no bosses. */
function firstTeamsFor(mode: GameMode): { atk: TeamConfig; def: TeamConfig } {
  // Grand Party: each team's first unit leads (user 2026-12-01)
  const lead = (t: TeamConfig): TeamConfig => { const m = t.members.find((x): x is MemberConfig => !!x); return m ? { ...t, leader: { member: { ...m } } } : t; };
  if (mode === "gp") return { atk: lead(firstTeams.atk), def: lead(firstTeams.def) };
  if (mode === "assault") return { atk: firstTeams.atk, def: { members: [] } };
  return firstTeams;
}

function Sim({ db }: { db: UnitDb }) {
  const [mode, setModeRaw] = usePersistedChoice<GameMode>(MODE_KEY, MODES.map(([m]) => m), "rumble");
  const saved = useMemo(() => loadSaved(mode), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [atk, setAtkRaw] = useState<TeamConfig>(pad(saved?.atk ?? firstTeamsFor(mode).atk));
  const [def, setDefRaw] = useState<TeamConfig>(pad(saved?.def ?? firstTeamsFor(mode).def));
  const [gp, setGp] = useState<GpState>(() => {
    const g = loadJson<GpState>(GP_KEY);
    // one charge before the battle per team (an earlier version kept another one with auto special); at most 100%
    const start = (s: Side) => Math.min(100, g?.auto?.[s]?.on && g.auto[s].start != null ? g.auto[s].start! : g?.start?.[s] ?? 0);
    return {
      season: g?.season, pins: { atk: g?.pins?.atk ?? [], def: g?.pins?.def ?? [] }, start: { atk: start("atk"), def: start("def") },
      auto: { atk: { on: !!g?.auto?.atk?.on }, def: { on: !!g?.auto?.def?.on } }, opt: { ...DEFAULT_OPT, ...g?.opt },
    };
  });
  /** The game's Grand Party seasons (public/game/gp-seasons.json): at once in Grand Party, else a moment after the page
   *  is up (the "Grand Party Ongoing!" note at the top needs it). */
  const [gpFile, setGpFile] = useState<GpSeasonsFile>();
  const [gpFileError, setGpFileError] = useState<string>();
  useEffect(() => {
    if (gpFile) return;
    const go = () => loadGpSeasons().then(setGpFile, (e) => setGpFileError(String(e)));
    if (mode === "gp") { go(); return; }
    const t = setTimeout(go, 1500);
    return () => clearTimeout(t);
  }, [mode, gpFile]);
  const gpSeasonData = useMemo(() => {
    if (!gpFile) return undefined;
    const s = (gp.season !== undefined ? gpFile.seasons.find((x) => x.id === gp.season) : undefined) ?? seasonAt(gpFile);
    return s ? gpSeasonRules(gpFile, s) : undefined;
  }, [gpFile, gp.season]);
  /** The rules in use: the season's, or your own rule set (everything GP reads `gpSeason`, user 2026-12-01). */
  const [gpRuleSet, setGpRuleSet] = useState<GpRuleSetState>(() => cleanRuleSetState(loadJson(GP_RULESET_KEY)));
  useEffect(() => saveJson(GP_RULESET_KEY, gpRuleSet), [gpRuleSet]);
  const gpSeason = gpRuleSet.use === "mine" && gpRuleSet.set ? gpRuleSet.set : gpSeasonData;
  /** A team's GP requirement and what it needs after the season's cut (the charge pickers show it in its own terms). */
  const gpNeedOf = (side: Side): { c?: Condition; need: number } => {
    const l = (side === "atk" ? atk : def).leader;
    const r = l ? db.byId.get(l.member.unitId) : undefined;
    if (!l || !r || !db.hasDetail(r.id)) return { need: 0 };
    const c = gpCondition(r, l);
    return { c, need: burstNeed(c, leaderBoost(r, gpSeason, l.boost).reqCutPct) };
  };
  /** Your GP leader has a GP special (its timing can be searched). */
  const atkLeaderRec = atk.leader ? db.byId.get(atk.leader.member.unitId) : undefined;
  const atkHasGp = !!atkLeaderRec && db.hasDetail(atkLeaderRec.id) && !!atkLeaderRec.kit.gpSpecials?.length;
  /** The launch times the timing search tries (win rate, team generator), when it's on. */
  const gpSweepAt = mode === "gp" && atkHasGp && (gp.opt ?? DEFAULT_OPT).on ? launchOptions((gp.opt ?? DEFAULT_OPT).every) : undefined;
  /** The battle's Grand Party options: the season, each team's charge before the battle, and when its special goes
   *  off: auto special in every battle (yours as soon as it's full, user 2026-12-01; theirs as in the game), else at its pins (none: never). */
  const gpOptions = (st: GpState = gp): GpOptions => {
    const side = (s: Side): GpSideOptions => {
      const startPct = Math.min(100, st.start?.[s] ?? 0);
      // the opponent's goes off as the game's own opponent does it (in one match of a full GP: match 3 is known, the score isn't)
      if (st.auto?.[s].on) return { startPct, launch: s === "def" ? { mode: "game", ...(gpSetup ? { no: gpSetup.match } : {}) } : { mode: "ready" } };
      return { startPct, launch: st.pins[s].length ? { mode: "times", times: st.pins[s] } : { mode: "never" } };
    };
    return { season: gpSeason, atk: side("atk"), def: side("def") };
  };
  /** Assault Rumble's boss team: picked from the game's or your own (display; user 2026-12-04). */
  const [bossSource, setBossSource] = usePersistedChoice<Source>("rumble-sim-boss-source", ["game", "mine"], "game");
  const [assault, setAssault] = useState<AssaultSettings>(() => migrateAssault(loadJson<AssaultSettings>(ASSAULT_KEY)));
  /** The boss being edited (Assault Rumble): its position on the boss team, and whether it's new. */
  const [bossEdit, setBossEdit] = useState<{ index: number; boss: BossDef; isNew: boolean }>();
  const [boxes, setBoxes] = useState<Boxes>(() => migrateBoxes(loadJson<Boxes>(BOXES_KEY), loadJson<MemberConfig[]>(BOX_KEY)));
  /** The box in use (team generator, owned trusty bonus, import). */
  const box = (boxes.list.find((b) => b.id === boxes.active) ?? boxes.list[0]!).units;
  const boxIds = useMemo(() => new Set(box.map((m) => m.unitId)), [box]);
  const setBox = (f: MemberConfig[] | ((b: MemberConfig[]) => MemberConfig[])) =>
    setBoxes((all) => ({ ...all, list: all.list.map((b) => (b.id === all.active ? { ...b, units: typeof f === "function" ? f(b.units) : f } : b)) }));
  /** The account's cotton candy max (every team's, saved): box units on "max" follow it. */
  const setAccountCc = (cc: Cc) => { setAtkRaw((t) => pad({ ...t, maxCc: cc })); saveJson(ACCOUNT_CC_KEY, cc); };
  const boxName = (boxes.list.find((b) => b.id === boxes.active) ?? boxes.list[0]!).name;
  /** Changing a box unit's build on a team changes it in the box too (user, 2026-11-25). */
  const [boxSync, setBoxSync] = usePersistedFlag("rumble-sim-box-sync", true);
  /** The team generator is running (switching game mode stops it). */
  const [genRunning, setGenRunning] = useState(false);
  const [defaultBuildLabel, setDefaultBuildLabel] = useState(() => loadJson<string>(DEFAULT_BUILD_KEY) ?? "Lv 99");
  useEffect(() => saveJson(DEFAULT_BUILD_KEY, defaultBuildLabel), [defaultBuildLabel]);
  const [view, setView] = usePersistedChoice<"sim" | "boxes">(VIEW_KEY, ["sim", "boxes"], "sim");
  /** A box video being read in My Boxes: it keeps going (the page stays on, hidden) while you're elsewhere. */
  const [boxBusy, setBoxBusy] = useState<{ text: string; stop: () => void }>();
  /** My Boxes kept on out of sight: from a read started there until you come back to it once it's done. */
  const [boxesHeld, setBoxesHeld] = useState(false);
  useEffect(() => { if (boxBusy) setBoxesHeld(true); else if (view === "boxes") setBoxesHeld(false); }, [boxBusy, view]);
  const [importing, setImporting] = useState(false);
  const setAtk = (t: TeamConfig) => setAtkRaw(pad(t));
  const setDef = (t: TeamConfig | ((cur: TeamConfig) => TeamConfig)) => setDefRaw((cur) => pad(typeof t === "function" ? t(cur) : t));
  const [recent, setRecent] = useState<MemberConfig[]>(() => {
    // The test runs' special units with their exact recorded stats: developer only (src/devExtras.ts), added once
    const list = (loadJson<MemberConfig[]>(RECENT_KEY) ?? []).map(fixMember);
    if (!DEV_EXTRAS) return list.filter((m) => !isTestUnit(m));
    if (loadJson<boolean>(TEST_UNITS_KEY)) return list;
    return [...TEST_UNITS, ...list.filter((m) => !isTestUnit(m))].slice(0, RECENT_MAX);
  });
  const [recentOpen, setRecentOpen] = useState(() => !isNarrow());
  const [sideTab, setSideTab] = useState<"recent" | "teams" | "box">("recent");
  const [savedTeams, setSavedTeams] = useState<SavedTeam[]>(() => {
    // Nydato's teams and the recorded test runs' teams, each added once (deleting one keeps it deleted)
    let list = (loadJson<SavedTeam[]>(SAVED_TEAMS_KEY) ?? []).map((e) => ({ ...e, team: fixTeam(e.team) }));
    // Nydato's teams have their own tab now (always the sheet's current ones): drop the copies older versions saved
    list = list.filter((e) => !NYDATO_SAVED.some((t) => t.id === e.id));
    // the recorded test runs' teams: developer only (src/devExtras.ts)
    if (!DEV_EXTRAS) return list.filter((e) => !isTestTeam(e));
    if (loadJson<boolean>(TEST_TEAMS_KEY)) return list;
    const add = TEST_TEAMS.filter((t) => !list.some((e) => e.id === t.id))
      .map((t, i): SavedTeam => ({ id: t.id, title: t.title, authors: ["Test runs"], team: t.team, savedAt: Date.now() - i }));
    return [...list, ...add];
  });
  const [defaultAuthor, setDefaultAuthor] = useState<string>(() => loadJson<string>(AUTHOR_KEY) ?? "");
  const [library, setLibrary] = useState<{ side: Side; mode: "save" | "load" }>();
  const [openTeams, setOpenTeams] = useState({ atk: false, def: false });
  const [rules, setRules] = useState<GlobalRule[]>(() => (loadJson<GlobalRule[]>(RULES_KEY) ?? APP_DEFAULT_RULES).filter((r) => !r.source?.startsWith("assault:")));
  // the game's rules of the day by default; rules a user saved before (other than the old default) stay theirs
  const [rulesFollow, setRulesFollow] = useState<boolean>(() => {
    const f = loadJson<boolean>(RULES_FOLLOW_KEY);
    if (f !== undefined) return f;
    // (assault rules kept with them by an earlier version don't count)
    const saved = loadJson<GlobalRule[]>(RULES_KEY)?.filter((r) => !r.source?.startsWith("assault:"));
    return !saved || JSON.stringify(saved) === JSON.stringify(APP_DEFAULT_RULES);
  });
  /** Pirate Rumble's rules from the game (locked) or your own (user 2026-12-04). */
  const [rulesSource, setRulesSource] = usePersistedChoice<Source>("rumble-sim-rules-source", ["game", "mine"], rulesFollow ? "game" : "mine");
  /** Grand Party: your own rules for both teams, besides the season's (user 2026-12-01). */
  const [gpRules, setGpRules] = useState<GlobalRule[]>(() => loadJson<GlobalRule[]>(GP_RULES_KEY) ?? []);
  useEffect(() => saveJson(GP_RULES_KEY, gpRules), [gpRules]);
  /** Grand Party's rules come from your own rule set: then your extra rules count too; the game's season has none (user 2026-12-05). */
  const gpMine = gpRuleSet.use === "mine" && !!gpRuleSet.set;
  const gpExtraRules = useMemo(() => (gpMine ? gpRules : []), [gpMine, gpRules]);
  const [assaultRules, setAssaultRules] = useState<GlobalRule[]>(() => loadJson<GlobalRule[]>(ASSAULT_RULES_KEY) ?? (loadJson<GlobalRule[]>(RULES_KEY) ?? []).filter((r) => r.source?.startsWith("assault:")));
  // supporters can't be on a Rumble team (user 2026-12-30): out of teams and boxes, whatever way they got there (an
  // older save, a link, a screenshot); src/data/supportOnly.ts
  useEffect(() => { setAtkRaw((t) => teamWithoutSupporters(db, t)); setDefRaw((t) => teamWithoutSupporters(db, t)); }, [db, atk, def]);
  useEffect(() => setBoxes((all) => (all.list.some((b) => noSupporters(db, b.units) !== b.units) ? { ...all, list: all.list.map((b) => ({ ...b, units: noSupporters(db, b.units) })) } : all)), [db, boxes]);
  useEffect(() => setSavedTeams((l) => (l.some((e) => teamWithoutSupporters(db, e.team) !== e.team) ? l.map((e) => ({ ...e, team: teamWithoutSupporters(db, e.team) })) : l)), [db, savedTeams]);
  useEffect(() => setRecent((l) => noSupporters(db, l)), [db, recent]);
  const [savedBossTeams, setSavedBossTeams] = useState<SavedBossTeam[]>(() => loadJson<SavedBossTeam[]>(BOSS_TEAMS_KEY) ?? []);
  const [bossLibrary, setBossLibrary] = useState(false);
  const [panelWidths, setPanelWidths] = useState(() => ({ ...PANEL_DEFAULTS, ...loadJson<typeof PANEL_DEFAULTS>(PANEL_KEY) }));
  // More room for the side panel when neither team's settings are open.
  const panelMode = openTeams.atk || openTeams.def ? "narrow" : "wide";
  const [dragging, setDragging] = useState<SlotRef>();
  /** Tap to move: the unit picked (touch screens have no drag and drop). */
  const [picked, setPicked] = useState<SlotRef>();
  const [notice, setNotice] = useState<string>();
  const [theme, setTheme] = usePersistedChoice<Theme>(THEME_KEY, ["auto", "light", "dark"], "auto");
  /** Battle engine (src/sim/engine.ts): Classic is kept for comparison (internal review note: docs/RELEASE_1.2.0.md). */
  const [engine, setEngine] = usePersistedChoice<EngineId>(ENGINE_KEY, ENGINE_CHOICES, "current");
  useEffect(() => applyTheme(theme), [theme]);
  const potentialList = db.potentialNames;
  const [presets, setPresets] = useState<PresetDef[]>(() => {
    const saved = loadJson<PresetDef[]>(PRESETS_KEY);
    // Older saved builds used total potential/socket levels: start those over from the defaults.
    if (!saved || !saved.every((p) => typeof p.potentialLevel === "number")) return DEFAULT_PRESETS;
    // Builds saved before the cotton candy choice: the default build of the same name's choice, else keep.
    // Builds saved before the premium potentials choice: the default build of the same name's potentials, else off.
    return saved.map((p) => {
      const d = DEFAULT_PRESETS.find((x) => x.label === p.label);
      const q = p.cc ? p : { ...p, cc: d?.cc ?? "keep" };
      return q.premiumPotentials !== undefined ? q : { ...q, premiumPotentials: d?.premiumPotentials ?? false, ...(d ? { potentialLevel: d.potentialLevel } : {}) };
    });
  });
  const [seed, setSeed] = useState(1);
  const [battles, setBattles] = useState(1000);
  /** Win rate steadiness (user 2026-12-05): this % of the battles against the opponent with slightly changed builds. */
  const [stableOn, setStableOn] = usePersistedFlag("rumble-sim-win-stable-v1", true);
  const [stablePct, setStablePct] = usePersistedNumber("rumble-sim-win-stable-pct-v1", 20, 5, 50);
  const [single, setSingle] = useState<SimResult>();
  const [singleSeed, setSingleSeed] = useState(seed); // the seed the shown battle ran with
  /** The win rate run: kept outside React (src/ui/winRun.ts), so switching panels or pages doesn't stop it. */
  const win = useWinRun();
  const summary = win.mode === mode ? win.summary : undefined;
  const progress = win.mode === mode && win.running ? { done: win.done, total: win.total } : undefined;
  const history = win.history;
  const stopped = win.mode === mode ? win.stopped : undefined;
  const [panel, setPanel] = usePersistedChoice<RunPanel>(RUN_PANEL_KEY, ["battle", "gen", "invest"], "battle");
  /** The matchup loaded into the Investment Test with "Check investments" (else it tests the teams above). */
  const [investFrom, setInvestFrom] = useState<InvestMatchup>();
  const [investSeen, setInvestSeen] = useState(panel === "invest");
  useEffect(() => { if (panel === "invest") setInvestSeen(true); }, [panel]);
  const checkInvest = (m: Omit<InvestMatchup, "mode">) => {
    setInvestFrom({ ...m, mode });
    setPanel("invest");
    setTimeout(() => document.querySelector(".run-tabs")?.scrollIntoView({ block: "start" }), 0);
  };
  /** The generator's panel loads the first time it is opened (then stays on, out of sight, so a search keeps its view). */
  const [genSeen, setGenSeen] = useState(panel === "gen");
  useEffect(() => { if (panel === "gen") setGenSeen(true); }, [panel]);
  const [error, setError] = useState<string>();
  const [showSettings, setShowSettings] = useState(false);
  /** The wiki panel (src/ui/Wiki.tsx): closed, or open at a page ("" = the start). */
  const [wiki, setWiki] = useState<string | undefined>();
  // the unit tier list (src/ui/TierList.tsx): closed, or the side it opens at
  const [tiers, setTiers] = useState<"atk" | "def" | "assault" | undefined>();
  // "New Unit Breakdown" (src/ui/NewUnits.tsx): announced units, shown while one of the units it covers is still a preview
  const [newUnits, setNewUnits] = useState(false);
  /** The start card (open for first-time visitors, until closed; Help brings it back) and the guide, once asked for. */
  const [startOpen, setStartOpen] = usePersistedFlag("rumble-sim-start-open", isNewcomer());
  const [guide, setGuide] = useState<Goal>();
  /** The "?" marks (src/ui/Term.tsx); off with "Hide all help", on again with Help. */
  const [tips, setTips] = usePersistedFlag("rumble-sim-tips", true);
  useEffect(() => { document.documentElement.classList.toggle("no-tips", !tips); }, [tips]);
  const [runOptions, setRunOptions] = usePersistedFlag("rumble-sim-run-options-open", !isNewcomer());
  const hasPreview = useMemo(() => [...PREVIEW_PORTRAITS].some((id) => db.byId.get(id)?.preview), [db]);
  const [hideFiveStar, setHideFiveStar] = usePersistedFlag("rumble-sim-search-hide-5star", true);
  const searchOptions = useMemo(() => ({ hideFiveStar }), [hideFiveStar]);

  useEffect(() => saveJson(teamsKey(mode), { atk, def }), [atk, def]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveJson(GP_KEY, gp), [gp]);
  // ---- the full Grand Party (user 2026-12-01): the teams shown are match k of the setup -------------------------
  const [gpSetup, setGpSetup] = useState<GpSetup | undefined>(() => {
    const g = loadJson<GpSetup>(GP_SETUP_KEY);
    return g ? { atk: fixSide(g.atk), def: fixSide(g.def), match: Math.max(0, Math.min(GP_MATCHES - 1, g.match | 0)), view: g.view === "full" ? "full" : "one" } : undefined;
  });
  useEffect(() => { if (gpSetup) saveJson(GP_SETUP_KEY, gpSetup); }, [gpSetup]);
  // an edit of the shown teams goes into the setup (a leader picked there becomes the side's)
  useEffect(() => {
    if (mode !== "gp") return;
    setGpSetup((cur) => {
      const base: GpSetup = cur ?? { atk: fixSide(undefined, atk), def: fixSide(undefined, def), match: 0, view: "one" };
      return { ...base, atk: withTeam(base.atk, base.match, atk), def: withTeam(base.def, base.match, def) };
    });
  }, [mode, atk, def]); // eslint-disable-line react-hooks/exhaustive-deps
  // the leader as the setup has it (its build is its unit's) back on the shown teams
  useEffect(() => {
    if (mode !== "gp" || !gpSetup) return;
    const a = gpSetup.atk.teams[gpSetup.match]!, d = gpSetup.def.teams[gpSetup.match]!;
    if (JSON.stringify(a.leader) !== JSON.stringify(atk.leader)) setAtkRaw((t) => pad({ ...t, leader: a.leader }));
    if (JSON.stringify(d.leader) !== JSON.stringify(def.leader)) setDefRaw((t) => pad({ ...t, leader: d.leader }));
  }, [gpSetup]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A change of the setup itself (another match shown, teams swapped, a party loaded): the shown teams follow. */
  const applyGpSetup = (next: GpSetup) => {
    const moved = !gpSetup || next.match !== gpSetup.match || JSON.stringify(next.atk.teams[next.match]?.members) !== JSON.stringify(atk.members) || JSON.stringify(next.def.teams[next.match]?.members) !== JSON.stringify(def.members);
    setGpSetup(next);
    setAtkRaw(pad(next.atk.teams[next.match]!));
    setDefRaw(pad(next.def.teams[next.match]!));
    if (moved) { setSingle(undefined); clearWin(); }
  };
  useEffect(() => setGpSetup((cur) => {
    if (!cur) return cur;
    const side = (p: GpSetup["atk"]) => { const teams = p.teams.map((t) => teamWithoutSupporters(db, t)); return teams.some((t, i) => t !== p.teams[i]) ? { ...p, teams } : p; };
    const a = side(cur.atk), d = side(cur.def);
    return a === cur.atk && d === cur.def ? cur : { ...cur, atk: a, def: d };
  }), [db, gpSetup]);
  const [gpParties, setGpParties] = useState<SavedGpParty[]>(() => loadJson<SavedGpParty[]>(GP_PARTIES_KEY) ?? []);
  useEffect(() => saveJson(GP_PARTIES_KEY, gpParties), [gpParties]);
  const [gpRunOpts, setGpRunOpts] = useState<GpRunOptions>(() => ({ ...DEFAULT_GP_RUN, ...loadJson<GpRunOptions>(GP_RUN_KEY) }));
  useEffect(() => saveJson(GP_RUN_KEY, gpRunOpts), [gpRunOpts]);
  const gpRun = useGpRun();
  /**
   * Battles per second on this device (time estimates): from the last win rate or GP run, kept between visits. A
   * share's `ms` is one worker's time, so the page does about (workers x 1000 / ms per battle).
   */
  const [speedSeen, setSpeedSeen] = useState<number | undefined>(() => loadJson<number>(SPEED_KEY));
  useEffect(() => {
    const per = (ms: number, n: number) => (n >= 30 && ms > 0 ? (simPool().size * 1000 * n) / ms : undefined);
    const v = (!win.running && win.summary ? per(win.summary.ms, win.summary.battles * (win.summary.gpSweep ? win.summary.gpSweep.sims / Math.max(1, win.summary.gpSweep.n) : 1)) : undefined)
      ?? (!gpRun.running && gpRun.summary?.gpRun ? per(gpRun.summary.ms, gpRun.summary.gpRun.sims) : undefined);
    if (v && Math.abs(v - (speedSeen ?? 0)) > 1) { setSpeedSeen(v); saveJson(SPEED_KEY, v); }
  }, [win.running, gpRun.running]); // eslint-disable-line react-hooks/exhaustive-deps
  const winSpeed = () => speedSeen;
  useEffect(() => saveJson(BOXES_KEY, boxes), [boxes]);
  useEffect(() => saveJson(ASSAULT_KEY, assault), [assault]);
  /** Switch game mode: each mode keeps its own teams; results of the other mode are cleared. */
  const setMode = (m: GameMode) => {
    if (m !== mode && genRunning && !confirm(`The team generator is still running. Switching to ${MODES.find((x) => x[0] === m)?.[1] ?? "another mode"} stops it, and what it has found so far is lost. Switch anyway?`)) return;
    setView("sim");
    if (m === mode) return;
    saveJson(teamsKey(mode), { atk, def });
    const t = (m === "gp" && gpSetup ? { atk: gpSetup.atk.teams[gpSetup.match]!, def: gpSetup.def.teams[gpSetup.match]! } : undefined) ?? loadSaved(m) ?? firstTeamsFor(m);
    setModeRaw(m);
    const acct = loadJson<TeamConfig["maxCc"]>(ACCOUNT_CC_KEY) ?? atk.maxCc;
    setAtkRaw(pad({ ...t.atk, ...(acct ? { maxCc: acct } : {}) }));
    setDefRaw(pad(t.def));
    setSingle(undefined);
    clearWin();
  };
  useEffect(() => saveJson(RECENT_KEY, recent), [recent]);
  useEffect(() => saveJson(PRESETS_KEY, presets), [presets]);
  useEffect(() => saveJson(SAVED_TEAMS_KEY, savedTeams), [savedTeams]);
  // the test runs' teams and units are in the lists now (set here, not in the initializers: dev mode runs those twice)
  useEffect(() => {
    // with the developer extras off they're not in the lists; forget they were added, so turning them on adds them again
    for (const k of [TEST_TEAMS_KEY, TEST_UNITS_KEY]) if (DEV_EXTRAS) saveJson(k, true); else try { localStorage.removeItem(k); } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => saveJson(AUTHOR_KEY, defaultAuthor), [defaultAuthor]);
  useEffect(() => saveJson(PANEL_KEY, panelWidths), [panelWidths]);
  useEffect(() => saveJson(RULES_KEY, rules), [rules]);
  useEffect(() => saveJson(RULES_FOLLOW_KEY, rulesFollow), [rulesFollow]);
  useEffect(() => saveJson(ASSAULT_RULES_KEY, assaultRules), [assaultRules]);
  useEffect(() => {
    if (mode !== "assault" || loadJson<number>(ASSAULT_RULES_READ_KEY) === 1) return;
    loadAssaultSeasons().then((d) => { setAssaultRules((rs) => refreshSeasonRules(d, rs)); saveJson(ASSAULT_RULES_READ_KEY, 1); }, () => { /* offline: tried again next time */ });
  }, [mode]);
  useEffect(() => saveJson(BOSS_TEAMS_KEY, savedBossTeams), [savedBossTeams]);
  // following the game: today's stage's rules on every visit
  useEffect(() => {
    if (!rulesFollow) return;
    let live = true;
    loadRumbleRules().then((f) => { const st = stageAt(f); if (live && st) setRules(stageRules(f, st).rules); }, () => { /* no game data: keep the rules */ });
    return () => { live = false; };
  }, [rulesFollow]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(undefined), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  /**
   * Put a unit (with its levels and upgrades) at the front of Recent units. Copies of a character are kept (different
   * builds of one unit); only a whole team replaced by Load skips exact duplicates.
   */
  const remember = (list: MemberConfig[], m: MemberConfig) => [m, ...list].slice(0, RECENT_MAX);
  const rememberOnce = (list: MemberConfig[], m: MemberConfig) => {
    const key = JSON.stringify(m);
    return [m, ...list.filter((x) => JSON.stringify(x) !== key)].slice(0, RECENT_MAX);
  };
  const retire = (m: MemberConfig) => setRecent((r) => remember(r, m));

  /** Save a team to the local history (newest first) and tag the team with its title and authors. */
  const saveTeam = (side: Side, share: TeamShare) => {
    const entry: SavedTeam = { ...share, team: teamOnly(share.team), id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: Date.now() };
    setSavedTeams((list) => [entry, ...list].slice(0, SAVED_TEAMS_MAX));
    const t = side === "atk" ? atk : def;
    setTeam(side, { ...t, meta: { title: share.title, authors: share.authors } });
    setNotice(`Saved “${share.title || "Untitled team"}” to history.`);
  };
  /** Load a team into a side. The units it replaces move to Recent units. */
  const loadTeam = (share: TeamShare, side: Side) => {
    const old = side === "atk" ? atk : def;
    const moved = old.members.filter((m): m is MemberConfig => !!m);
    if (moved.length) setRecent((r) => [...moved].reverse().reduce(rememberOnce, r));
    setTeam(side, { ...teamOnly(share.team), meta: { title: share.title, authors: share.authors } });
    setLibrary(undefined);
    setNotice(`Loaded “${share.title || "Untitled team"}” into ${SIDE_NAMES[side]}${moved.length ? `. Its previous ${moved.length} unit${moved.length === 1 ? "" : "s"} moved to Recent units` : ""}.`);
  };
  const savedList = (compact: boolean) => (
    <SavedTeamsList
      db={db}
      saved={savedTeams}
      builtIn={BUILT_IN_TEAMS}
      teams={{ atk, def }}
      compact={compact}
      onLoad={loadTeam}
      onDelete={(id) => setSavedTeams((l) => l.filter((e) => e.id !== id))}
    />
  );

  // Assault Rumble bosses get a unit record (portrait, lists, the simulator), wherever they are
  registerBosses(db, [atk, def, { members: recent }]);
  const teams = { atk, def };
  const setTeam = (side: "atk" | "def", t: TeamConfig) => (side === "atk" ? setAtk(t) : setDef(t));
  const bossTeam = (side: "atk" | "def") => mode === "assault" && side === "def";
  /** Make a boss from a regular unit (dropped on the boss team). */
  const toBoss = async (m: MemberConfig): Promise<MemberConfig> => {
    if (m.boss) return m;
    await db.ensure([m.unitId]);
    const b = bossFromUnit(db.byId.get(m.unitId)!, newBossId(def.members.map((x) => x?.unitId ?? 0)));
    b.stats.hp = Math.max(b.stats.hp, 1_000_000);
    return bossMember(b);
  };
  const label = (m: MemberConfig) => db.byId.get(m.unitId)?.name.split(" - ")[0] ?? `#${m.unitId}`;

  /**
   * Drag and drop: team ↔ team swaps the two positions (empty positions too); Recent → team puts that unit in
   * (the unit there goes to Recent); team → Recent takes the unit off the team. Moves that would break the
   * duplicate / family / cost rules for a legal unit are refused.
   */
  const moveUnit = (src: SlotRef, dst: SlotRef) => {
    if (src.from === dst.from && src.index === dst.index) return;
    if (dst.from === "box") return;
    // a box unit: a copy of it goes where it's dropped (the box keeps it); the unit it replaces goes to Recent
    if (src.from === "box") {
      const m = box[src.index];
      if (!m) return;
      const copy = { ...m };
      if (dst.from === "recent") { setRecent((r) => remember(r, copy)); return; }
      if (bossTeam(dst.from)) {
        if (dst.index >= BOSS_TEAM_MAX) return;
        void toBoss(copy).then((bm) => {
          setDef((cur) => ({ ...cur, members: cur.members.map((x, i) => (i === dst.index ? bm : x)) }));
          setNotice(`Made a boss from ${label(copy)}: click it to edit.`);
        });
        return;
      }
      const dt = teams[dst.from];
      const there = dt.members[dst.index] ?? null;
      const why = placementProblem(db, dt, dst.index, copy);
      if (why) return setNotice(`Can't put ${label(copy)} there: ${why}.`);
      setTeam(dst.from, { ...dt, members: dt.members.map((x, i) => (i === dst.index ? copy : x)) });
      if (there) setRecent((r) => remember(r, there));
      return;
    }
    if (src.from === "recent" && dst.from === "recent") return;
    const srcMember = src.from === "recent" ? recent[src.index] : teams[src.from].members[src.index];
    // Assault Rumble: a unit dropped on the boss team becomes a boss (a copy: the original stays where it was);
    // a boss can't join a regular team
    if (dst.from !== "recent" && bossTeam(dst.from) && src.from !== dst.from) {
      if (!srcMember || dst.index >= BOSS_TEAM_MAX) return;
      void toBoss(srcMember).then((b) => {
        setDef((cur) => ({ ...cur, members: cur.members.map((x, i) => (i === dst.index ? b : x)) }));
        setNotice(`Made a boss from ${label(srcMember)}: click it to edit.`);
      });
      return;
    }
    if (dst.from !== "recent" && !bossTeam(dst.from) && srcMember?.boss) return setNotice("A boss can only go on the boss team.");
    if (dst.from === "recent" && src.from !== "recent" && bossTeam(src.from)) {
      const m = teams[src.from].members[src.index];
      if (m) { retire(m); setDef({ ...def, members: def.members.map((x, i) => (i === src.index ? null : x)) }); }
      return;
    }
    if (dst.from === "recent") {
      if (src.from === "recent") return;
      const t = teams[src.from];
      const m = t.members[src.index];
      if (!m) return;
      retire(m);
      setTeam(src.from, { ...t, members: t.members.map((x, i) => (i === src.index ? null : x)) });
      return;
    }
    const dt = teams[dst.from];
    const there = dt.members[dst.index] ?? null;
    if (src.from === "recent") {
      const m = recent[src.index];
      if (!m) return;
      const why = placementProblem(db, dt, dst.index, m);
      if (why) return setNotice(`Can't put ${label(m)} there: ${why}.`);
      setTeam(dst.from, { ...dt, members: dt.members.map((x, i) => (i === dst.index ? m : x)) });
      setRecent((r) => {
        const rest = r.filter((_, i) => i !== src.index);
        return there ? remember(rest, there) : rest;
      });
      return;
    }
    const st = teams[src.from];
    const moving = st.members[src.index] ?? null;
    if (!moving) return;
    if (src.from === dst.from) {
      const members = [...st.members];
      members[src.index] = there;
      members[dst.index] = moving;
      setTeam(src.from, { ...st, members });
      return;
    }
    // Across teams: each unit has to fit its new team.
    const newDst = { ...dt, members: dt.members.map((x, i) => (i === dst.index ? moving : x)) };
    const newSrc = { ...st, members: st.members.map((x, i) => (i === src.index ? there : x)) };
    const why = placementProblem(db, dt, dst.index, moving) ?? (there ? placementProblem(db, st, src.index, there) : undefined);
    if (why) return setNotice(`Can't swap: ${why}.`);
    setTeam(dst.from, newDst);
    setTeam(src.from, newSrc);
  };
  const dnd: Dnd = {
    dragging,
    picked,
    start: (s) => { setPicked(undefined); setDragging(s); },
    end: () => setDragging(undefined),
    drop: (d) => {
      const src = dragging ?? picked;
      if (src) moveUnit(src, d);
      setDragging(undefined);
      setPicked(undefined);
    },
    // tap to move: the side panel (a drawer on phones) closes so the teams can be tapped
    pick: (s) => { setPicked(s); if (s && s.from !== "atk" && s.from !== "def" && isNarrow()) setRecentOpen(false); },
  };
  useEffect(() => {
    if (!picked) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setPicked(undefined); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [picked]);
  const pickedName = picked && (() => {
    const m = picked.from === "recent" ? recent[picked.index] : picked.from === "box" ? box[picked.index] : teams[picked.from].members[picked.index];
    return m ? label(m) : undefined;
  })();

  // Heavy per-unit detail (kit, stats, Limit Break, game data) is fetched on demand. Keep the detail loaded for every
  // unit the UI shows as a full card — both teams and Recent units — bumping a version when it arrives so they re-render.
  const [, bumpDetail] = useState(0);
  const detailIds = useMemo(() => {
    const ids = new Set<number>();
    for (const m of [...atk.members, ...def.members, ...recent]) if (m) ids.add(m.boss ? m.boss.baseId : m.unitId);
    for (const t of [atk, def]) if (t.leader) ids.add(t.leader.member.unitId);
    return [...ids];
  }, [atk, def, recent]);
  useEffect(() => {
    let live = true;
    void db.ensure(detailIds).then(() => { if (live) bumpDetail((n) => n + 1); });
    return () => { live = false; };
  }, [db, detailIds]);
  /** The units on both teams, whose detail a simulation needs. */
  const teamUnitIds = () => [
    ...[...atk.members, ...def.members].filter((m): m is MemberConfig => !!m && !m.boss).map((m) => m.unitId),
    ...(mode === "gp" ? [atk.leader, def.leader].filter((l) => !!l).map((l) => l!.member.unitId) : []),
  ];
  /** Assault Rumble: a boss team with its rules and Assault Lv (loaded from the game, a save or a code). */
  const applyBossTeam = (s: BossTeamShare) => {
    setDef({ members: s.bosses.map(bossMember), meta: { title: s.title, authors: s.authors } });
    setAssaultRules(s.rules);
    // the score follows the boss team's Assault Lv (the custom table's row too, when it's in use)
    setAssault((a) => ({
      ...a,
      level: s.level,
      immortal: s.level >= 10,
      modifiers: a.modifiers.map((m) => (m.id === "level" ? { ...m, label: `Assault Lv ${s.level}${s.level >= 10 ? " (max)" : ""}`, mult: assaultLevelMult(s.level) } : m)),
    }));
  };
  const currentBossTeam = (): BossTeamShare => {
    const level = assault.level;
    return { title: def.meta?.title ?? "", authors: def.meta?.authors ?? [], bosses: def.members.filter((m) => m?.boss).map((m) => m!.boss!), rules: assaultRules, level };
  };
  const loadGameBossTeam = (x: { bosses: BossDef[]; rules: GlobalRule[]; level: number; title: string }) => {
    applyBossTeam({ title: x.title, authors: ["Game data"], bosses: x.bosses, rules: x.rules, level: x.level });
    const notes = x.bosses.reduce((n, b) => n + (b.game?.notes.length ?? 0), 0);
    setNotice(`Loaded ${x.title}: ${x.bosses.length} boss${x.bosses.length === 1 ? "" : "es"}, ${x.rules.length} rules${notes ? `; ${notes} kit part${notes === 1 ? "" : "s"} couldn't be read (see each boss's editor)` : ""}.`);
  };
  /** Assault Rumble below the max level: the generator still has the bosses go into Break (user 2026-12-01), with a warning. */
  const genAssumesBreak = mode === "assault" && !assaultImmortal(assault);
  /** The rules of this mode's battles: Pirate Rumble's global rules, the boss team's in Assault Rumble, your own in
   *  Grand Party (besides the season's: user 2026-12-01). */
  const modeRules = mode === "rumble" ? rules : mode === "assault" ? assaultRules : gpExtraRules;
  /** The rules in use, in a word or two (the team generator's "Rules: today's"; the tooltip has them all). */
  const rulesInfo = () => {
    const on = modeRules.filter((r) => r.enabled);
    const label = mode === "gp" ? (gpMine ? "custom" : gp.season === undefined ? "today's" : "another season's")
      : !on.length || on.every((r) => r.effect.kind === "game") ? "none"
      : mode === "assault" ? (bossSource === "game" ? "the boss team's" : "custom")
      : rulesFollow ? "today's" : rulesSource === "game" ? "another day's" : "custom";
    const lines = [...(mode === "gp" && !gpMine && gpSeasonData ? [gpSeasonData.text] : []), ...on.map(describeRule)];
    return { label, title: `${lines.length ? lines.join("\n") : mode === "gp" ? "Your own rule set" : "No rules: every unit plays as it is"}\n\nChange them in the settings above.` };
  };
  /** What a battle in this mode needs besides the teams; `many` (the win rate): with the GP special timing search. */
  const modeOpts = (many = false): RunModeOptions => (mode === "gp" ? { mode, gp: gpOptions(gp), ...(many && gpSweepAt ? { gpSweep: { at: gpSweepAt } } : {}) } : mode === "assault" ? { mode, assault: { zeroTakenPct: assault.zeroTakenPct, immortal: assaultImmortal(assault) }, scoring: assault } : {});

  const valid = validateTeam(db, atk, { forBattle: true }).length === 0 && validateTeam(db, def, { forBattle: true }).length === 0;
  // team rules broken (cost, families, special customizations): battles run, with a warning by the run buttons
  const breaks = [
    ...ruleBreaks(db, atk).map((b) => ({ side: "atk" as const, b })),
    ...(mode === "assault" ? [] : ruleBreaks(db, def).map((b) => ({ side: "def" as const, b }))),
  ];
  /** The box in use, for team units with its builds (not while a box video is being read into it). */
  const boxLink: BoxLink | undefined = boxBusy || !box.length ? undefined : {
    units: box, name: boxName, sync: boxSync, onSync: setBoxSync,
    onUpdate: (m) => setBox((b) => updateCopy(b, m)),
  };
  /** Grand Party: a team's launch pins changed (the chart or the replay's "Launch here"): the battle runs again. */
  const setPins = (side: "atk" | "def", times: number[]) => {
    // placing pins unticks that team's auto special (user 2026-12-01)
    setGpRerun({ ...gp, pins: { ...gp.pins, [side]: times }, auto: { ...(gp.auto ?? NO_AUTO), [side]: { on: false } } });
  };
  /** Grand Party: new launch settings; the battle shown runs again with them. */
  const setGpRerun = (next: GpState) => {
    setGp(next);
    if (single?.gp) void runOne(singleSeed, next);
  };
  /** Grand Party: a team's charge before the battle (% of its requirement, at most 100) changed: the battle runs again. */
  const setStart = (side: "atk" | "def", pct: number) => {
    setGpRerun({ ...gp, start: { atk: gp.start?.atk ?? 0, def: gp.start?.def ?? 0, [side]: Math.max(0, Math.min(100, pct)) } });
  };
  const setAuto = (side: "atk" | "def", on: boolean) => setGpRerun({ ...gp, auto: { ...(gp.auto ?? NO_AUTO), [side]: { on } } });
  /** The launch settings box (Battle panel and team generator: the same settings). */
  const gpLaunchBox = (where: "battle" | "generator") => (
    <GpLaunchSettings where={where} auto={gp.auto ?? NO_AUTO} start={gp.start ?? { atk: 0, def: 0 }} opt={gp.opt ?? DEFAULT_OPT} need={gpNeedOf}
      onAuto={setAuto} onStart={setStart} onOpt={(opt) => setGp({ ...gp, opt })} />
  );
  /** "Launch here" in the replay: one more pin, or the last one moved there once every launch is pinned. */
  const addPin = (side: "atk" | "def", t: number) => {
    const max = single?.gp?.[side]?.uses ?? 1;
    const cur = gp.auto?.[side].on ? [] : gp.pins[side];
    setPins(side, (cur.length < max ? [...cur, t] : [...cur.slice(0, -1), t]).sort((a, b) => a - b));
  };
  /** The shown battle is a rerun with other pins: the replay stays at the same moment. */
  const [keepReplayTime, setKeepReplayTime] = useState(false);
  /** A single battle is playing (in its worker). */
  const [singleBusy, setSingleBusy] = useState(false);

  const runOne = async (s = seed, gpRerun?: GpState) => {
    if (!gpRerun) { await new Promise<void>((go) => afterAccuracyNote(go)); }
    setError(undefined);
    try {
      // both teams' detail first: the battle plays in its own worker (src/ui/battleWorker.ts), with their records
      await db.ensure(teamUnitIds());
      const picked = engineChoice(); // the Battle engine setting
      const { scoring: _scoring, ...simMode } = modeOpts();
      void _scoring;
      if (gpRerun && mode === "gp") simMode.gp = gpOptions(gpRerun);
      const opts: SimOptions = { seed: s, frameInterval: 0.1, rules: modeRules, ...simMode };
      const units = [...new Set([...[...atk.members, ...def.members].filter((m): m is MemberConfig => !!m).map((m) => m.unitId), ...teamUnitIds()])]
        .map((uid) => db.byId.get(uid)).filter((u): u is NonNullable<typeof u> => !!u);
      setSingleBusy(true);
      const { runBattleOffPage } = await import("./ui/battleWorker");
      const r = await runBattleOffPage({ atk, def, opts, units, engine: picked }, async () => {
        // no worker: on the page, as before (the simulator code is its own chunk)
        const sim = await import("./sim/engine");
        await sim.loadEngine(picked);
        sim.setEngine(picked);
        const res = sim.runBattle(db, atk, def, opts);
        // the frames share their repeated parts (about 3-4 times less memory: src/sim/compactFrames.ts)
        compactFrames(res.frames);
        return res;
      });
      setKeepReplayTime(!!gpRerun);
      setSingle(r);
      setSingleSeed(s);
    } catch (e) {
      setError(String(e));
    } finally {
      setSingleBusy(false);
    }
  };

  /** A seed from a win rate's lists: into the Seed box, and run it. */
  const pickSeed = (s: number) => { setSeed(s); setPanel("battle"); void runOne(s); };

  /**
   * Win rate: the battles are cut into shares that queue on the page's worker pool (src/ui/winRun.ts, src/ui/simPool.ts:
   * as many workers as the device can spare, shared with a team generator running at the same time).
   */
  const runMany = async () => {
    await new Promise<void>((go) => afterAccuracyNote(go));
    setError(undefined);
    // both teams' detail must be loaded before the workers get their records (the merge comes with the simulator chunk)
    const [{ mergeSummaries }] = await Promise.all([import("./sim/simulate"), db.ensure(teamUnitIds())]);
    const units = [...new Set([...[...atk.members, ...def.members].filter((m): m is MemberConfig => !!m).map((m) => m.unitId), ...teamUnitIds()])]
      .map((uid) => db.byId.get(uid)).filter((u): u is NonNullable<typeof u> => !!u);
    // steadiness: sets of the same battles against their team with changed builds (yours as entered; not Assault: bosses don't change)
    const split = mode !== "assault" && stableOn ? stableSplit(battles, stablePct) : { sets: 0, n: 0 };
    const stable = split.sets ? await import("./engine/genStable").then(({ variantTeams }) => ({
      n: split.n, defs: Array.from({ length: split.sets }, (_, v) => variantTeams(db, atk, def, v, () => true).def),
    })) : undefined;
    startWin(mode, { atk, def, battles: battles - split.sets * split.n, seed, rules: modeRules, vary: "all", units, modeOpts: modeOpts(true) }, mergeSummaries, stable);
  };

  /** Stop early: keep the battles finished so far (the last progress update). */
  const stopMany = stopWin;

  // ---- full Grand Party runs (src/sim/gpRun.ts) -------------------------------------------------------------------
  /** The teams a full GP run plays: each with its launch plan from the setup. */
  const gpRunTeams = (side: Side, g: GpSetup | undefined = gpSetup): TeamConfig[] => g ? g[side].teams.map((t, k) => {
    const p = g[side].plan?.[k];
    // "best" (theirs): the launch time found worst for you; not searched yet: as soon as it's full
    const at = p === "best" ? g[side].planFound?.[k] : p;
    return at == null ? t : { ...t, gpLaunch: at };
  }) : [];
  /** What a full GP run's result is for (it shows as out of date when any of it changes). */
  const gpRunKey = useMemo(() => {
    if (!gpSetup) return "";
    // what a run found for their "worst for you" plans comes from the run: not part of what it's for
    const { planFound: _f, ...def } = gpSetup.def;
    void _f;
    const str = JSON.stringify([gpSetup.atk, def, gpRuleSet.use === "mine" && gpRuleSet.set ? gpRuleSet.set : gp.season, gp.start, gpExtraRules]);
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i)) | 0;
    return `${str.length}:${h}`;
  }, [gpSetup, gp.season, gp.start, gpExtraRules, gpRuleSet]);
  /** The generator's view of the full GP (others' units, the leader on this team, the whole-GP score). */
  const genGp: GenGpParty | undefined = mode === "gp" && gpSetup ? {
    match: gpSetup.match,
    others: otherTeamUnits(gpSetup.atk, gpSetup.match),
    must: gpSetup.atk.leader && !gpSetup.atk.leader.free && gpSetup.atk.leader.at?.team === gpSetup.match ? gpSetup.atk.leader.member : undefined,
    teams: setupPlayable(gpSetup) ? { atk: gpRunTeams("atk"), def: gpRunTeams("def") } : undefined,
    season: gpSeason,
    start: { atk: gp.start?.atk ?? 0, def: gp.start?.def ?? 0 },
    yours: gpSetup.atk.teams,
    theirsReady: Array.from({ length: GP_MATCHES }, (_, k) => sidePlayable(gpSetup.def, k)).every(Boolean),
    yoursEmpty: Array.from({ length: GP_MATCHES }, (_, k) => !sidePlayable(gpSetup.atk, k)),
    leaderAt: gpSetup.atk.leader?.free ? undefined : gpSetup.atk.leader?.at,
    // all 3 teams (from either view: it ends on the Full GP view with the GP run, user 2026-12-01)
    full: {
      onMatch: (k) => applyGpSetup({ ...gpSetup, match: k }),
      onPlan: (k, at) => setGpSetup((s) => s && { ...s, atk: { ...s.atk, plan: Array.from({ length: GP_MATCHES }, (_, j) => (j === k ? at : s.atk.plan?.[j] ?? null)) } }),
      onDone: () => { setGpSetup((s) => s && { ...s, view: "full" }); void runGp(); },
    },
  } : undefined;
  /**
   * A GP screenshot's 3 teams and leader (user 2026-12-01) into your side or theirs of the full GP: Grand Party opens on
   * the Full GP view at match 1. Their teams keep the opponent account's cotton candy max, yours the account's.
   */
  const loadGpParty = (side: "atk" | "def", party: GpSideParty, title: string) => {
    const cur: GpSetup = gpSetup ?? { atk: fixSide(undefined, atk), def: fixSide(undefined, def), match: 0, view: "full" };
    const cc = side === "atk" ? loadJson<TeamConfig["maxCc"]>(ACCOUNT_CC_KEY) ?? atk.maxCc : (mode === "gp" ? def.maxCc : cur.def.teams[0]?.maxCc);
    const p: GpSideParty = { ...party, teams: party.teams.map((t) => ({ ...t, ...(cc ? { maxCc: cc } : {}), meta: { title: `Imported: ${title}`, authors: [] } })) };
    const next: GpSetup = { ...cur, [side]: fixSide(p), match: 0, view: "full" };
    if (mode !== "gp") { saveJson(teamsKey(mode), { atk, def }); setModeRaw("gp"); setView("sim"); }
    applyGpSetup(next);
    setNotice(`Loaded ${title} into Grand Party (Full GP).`);
  };
  /** Grand Party: which match the team editors are for, on both (user 2026-12-01: make it stand out). */
  const gpBadge = mode === "gp" && gpSetup ? <span className="gp-match-badge" title={`These are match ${gpSetup.match + 1}'s teams (pick the match in the Grand Party box above)`}>Match {gpSetup.match + 1} of 3</span> : null;
  const runGp = async () => {
    if (!gpSetup) return;
    await new Promise<void>((go) => afterAccuracyNote(go));
    let setupNow = gpSetup;
    const all0 = [...gpRunTeams("atk"), ...gpRunTeams("def")];
    const ids = [...new Set([...all0.flatMap((t) => t.members.filter((m): m is MemberConfig => !!m && !m.boss).map((m) => m.unitId)), ...all0.map((t) => t.leader?.member.unitId).filter((x): x is number => x != null)])];
    const [{ mergeSummaries }] = await Promise.all([import("./sim/simulate"), db.ensure(ids)]);
    const units = ids.map((uid) => db.byId.get(uid)).filter((u): u is NonNullable<typeof u> => !!u);
    // their specials on "worst for you": every launch time tried for them in that match (from the charge each side
    // had going in, last run), and the one you win least against kept (user 2026-12-01)
    const best = (setupNow.def.plan ?? []).map((p, k) => (p === "best" ? k : -1)).filter((k) => k >= 0);
    if (best.length) {
      const last = gpRun.summary?.gpRun ? (await import("./sim/gpRun")).gpRunSummary(gpRun.summary.gpRun) : undefined;
      const at = launchOptions(10);
      const lane = simPool().lane("gp their launch");
      const found = [...(setupNow.def.planFound ?? [null, null, null])];
      try {
        for (const k of best) {
          setNotice(`Finding their worst-for-you launch time in match ${k + 1}…`);
          const inAtk = k === 0 ? gp.start?.atk ?? 0 : last?.match[k]?.inAtk ?? 0, inDef = k === 0 ? gp.start?.def ?? 0 : last?.match[k]?.inDef ?? 0;
          const atkT = gpRunTeams("atk", setupNow)[k]!, defT = { ...setupNow.def.teams[k]!, gpLaunch: undefined };
          const parts = await Promise.all(Array.from({ length: simPool().size }, (_, i) => lane.run({
            atk: atkT, def: defT, battles: 200, seed, rules: gpExtraRules, vary: "all", start: i, step: simPool().size, units,
            modeOpts: { mode: "gp", gp: { season: gpSeason, atk: { startPct: inAtk }, def: { startPct: inDef } }, gpSweep: { at, side: "def" } },
          })));
          const sw = parts.map((x) => x.gpSweep).reduce((a, b) => mergeSweeps(a, b));
          if (sw) { let bi = 0; sw.wins.forEach((w, i) => { if (w < sw.wins[bi]!) bi = i; }); found[k] = at[bi]!; }
        }
      } finally { lane.stop(); }
      setupNow = { ...setupNow, def: { ...setupNow.def, planFound: found } };
      setGpSetup(setupNow);
    }
    const atkTeams = gpRunTeams("atk", setupNow), defTeams = gpRunTeams("def", setupNow);
    startGpRun(gpRunKey, {
      atk: atkTeams[0]!, def: defTeams[0]!, battles: gpRunOpts.runs, seed, rules: gpExtraRules, vary: "all", units,
      gpRun: { atk: atkTeams, def: defTeams, gp: { season: gpSeason }, start: { atk: gp.start?.atk ?? 0, def: gp.start?.def ?? 0 }, orders: gpRunOpts.orders, noSpecial: gpRunOpts.noSpecial },
    }, mergeSummaries);
  };

  return (
    <div className={`layout ${recentOpen && view !== "boxes" ? "recent-open" : ""} ${picked ? "picking" : ""} ${view === "boxes" ? "no-panel" : ""}`}>
    <TouchTips />
    {/* the side panel is for putting units on teams: not on My Boxes (user 2026-12-23: it read as editing the box) */}
    {recentOpen && view !== "boxes" && <button className="drawer-backdrop" aria-label="Close the side panel" onClick={() => setRecentOpen(false)} />}
    {view !== "boxes" && <RecentPanel
      db={db}
      recent={recent}
      dnd={dnd}
      open={recentOpen}
      maxCc={atk.maxCc}
      presets={presets}
      tab={sideTab}
      onTab={setSideTab}
      teamsContent={savedList(true)}
      teamsCount={savedTeams.length}
      box={box}
      boxName={boxName}
      onEditBox={() => { setView("boxes"); window.scrollTo(0, 0); }}
      {...(boxBusy ? { boxOff: "A box video is being read in My Boxes" } : !box.length ? { boxOff: "No box yet: load one from a box video in My Boxes" } : {})}
      width={panelWidths[panelMode]}
      onResize={(w) => setPanelWidths((p) => ({ ...p, [panelMode]: w < 0 ? PANEL_DEFAULTS[panelMode] : w }))}
      onToggle={() => setRecentOpen(!recentOpen)}
      onChange={setRecent}
    />}
    {library && (
      <TeamsDialog
        db={db}
        side={library.side}
        mode={library.mode}
        teams={{ atk, def }}
        saved={savedTeams}
        builtIn={BUILT_IN_TEAMS}
        defaultAuthor={defaultAuthor}
        onMode={(mode) => setLibrary({ ...library, mode })}
        onSave={saveTeam}
        onLoad={loadTeam}
        onDelete={(id) => setSavedTeams((l) => l.filter((e) => e.id !== id))}
        onScreenshot={() => { setLibrary(undefined); setImporting(true); }}
        onClose={() => setLibrary(undefined)}
      />
    )}
    <DefaultBuild.Provider value={presets.find((p) => p.label === defaultBuildLabel) ?? presets.find((p) => p.label === "Lv 99")}>
    <main className="app">
      <UpdateNotice />
      <GpSeasonBanner file={gpFile} />
      <AccuracyNote />
      <header className="top">
        <div className="top-title">
          <h1>OPTC Rumble Sim</h1>
          <p className="muted">
            Simulates One Piece Treasure Cruise's Rumble battles: test a team, or let it find one for you.{" "}
            <span className="touch-only">Press and hold a button to see what it does. </span>Made by SMHmyHead.
          </p>
        </div>
        <nav className="top-links" aria-label="Guides">
          <button className={`top-link ${startOpen ? "on" : ""}`} aria-expanded={startOpen} title="What you can do here, and a short guide" onClick={() => { if (!startOpen) { window.scrollTo(0, 0); setTips(true); } setStartOpen(!startOpen); }}>
            Help
          </button>
          <button className={`top-link ${wiki !== undefined ? "on" : ""}`} aria-expanded={wiki !== undefined} title="How Pirate Rumble works, and how the simulator models it" onClick={() => setWiki(wiki === undefined ? "" : undefined)}>
            Rumble Mechanic Wiki
          </button>
          <button className={`top-link ${tiers ? "on" : ""}`} aria-expanded={!!tiers} title="The relevant units in tiers, from the site's simulated battles" onClick={() => setTiers(tiers ? undefined : "atk")}>
            Tier List
          </button>
          {hasPreview && (
            <button className={`top-link ${newUnits ? "on" : ""}`} aria-expanded={newUnits} title="Announced units that aren't out yet: their kits, and how they look in the site's simulated battles" onClick={() => setNewUnits(!newUnits)}>
              New Unit Breakdown <span className="top-link-new">New</span>
            </button>
          )}
          <button className={`top-link site-menu-btn ${showSettings ? "on" : ""}`} aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}>
            ⚙ Global Site Settings{engine === "classic" && <span className="engine-tag" title="Battles use the Classic engine (Global Site Settings)">Classic engine</span>} <span aria-hidden="true">{showSettings ? "▴" : "▾"}</span>
          </button>
        </nav>
        <div className="nav-row">
        <div className="mode-bar seg" role="radiogroup" aria-label="Game mode">
          {MODES.map(([m, label, help]) => (
            <button key={m} role="radio" aria-checked={view === "sim" && mode === m} className={view === "sim" && mode === m ? "on" : undefined} title={`${help}. Each mode keeps its own teams.`} onClick={() => setMode(m)}>{label}</button>
          ))}
          <button role="radio" aria-checked={view === "boxes"} className={`boxes-tab ${view === "boxes" ? "on" : ""}`} title="Your boxes of owned units: load one from a box video, change builds" onClick={() => setView("boxes")}>My Boxes</button>
        </div>
        </div>
      </header>
      {startOpen && (
        <StartHere
          onGuide={(g) => { setView("sim"); setPanel(g === "find" ? "gen" : "battle"); setWiki(undefined); setTiers(undefined); setNewUnits(false); setShowSettings(false); setStartOpen(false); setGuide(g); }}
          onTiers={() => setTiers("atk")} onWiki={() => setWiki("")} onClose={() => setStartOpen(false)} onHideAll={() => { setStartOpen(false); setGuide(undefined); setTips(false); }}
        />
      )}
      {guide && <Guide key={guide} goal={guide} onClose={() => setGuide(undefined)} />}
      {wiki !== undefined && <Suspense fallback={null}><Wiki open page={wiki || undefined} onClose={() => setWiki(undefined)} /></Suspense>}
      {tiers && <Suspense fallback={null}><TierList db={db} side={tiers} saved={savedTeams} box={box} boxName={boxName} onClose={() => setTiers(undefined)} /></Suspense>}
      {newUnits && <Suspense fallback={null}><NewUnits db={db} onClose={() => setNewUnits(false)} /></Suspense>}
      {showSettings && (
        <section className="card settings site-settings" aria-label="Global Site Settings">
          <div className="modal-head">
            <h3>Global Site Settings <span className="muted small">— for every game mode (each mode has its own settings by its teams)</span></h3>
            <button className="icon" title="Close" onClick={() => setShowSettings(false)}>✕</button>
          </div>
          <p className="muted small">
            Cotton candy maximum per account: {MIN_ACCOUNT_CC} to {MAX_CC} per stat, set by the amount or by that stat's
            monument level (0-35). Only the amounts a monument level gives are possible; others round up to the next one.
            Units set to “Account max” follow it; units with custom amounts keep them.
          </p>
          <div className="settings-row">
            <span className="settings-label">Your account</span>
            <AccountCc value={atk.maxCc} onChange={(cc) => { setAtk({ ...atk, maxCc: cc }); saveJson(ACCOUNT_CC_KEY, cc); }} />
          </div>
          <div className="settings-row">
            <span className="settings-label">Battle engine</span>
            <div className="seg" role="radiogroup" aria-label="Battle engine">
              {ENGINE_OPTIONS.map(([v, label, help]) => (
                <button key={v} role="radio" aria-checked={engine === v} className={engine === v ? "on" : undefined} title={help} onClick={() => setEngine(v)}>{label}</button>
              ))}
            </div>
          </div>
          <details className="mini engine-note">
            <summary>What's the difference?</summary>
            <p className="muted small">
              <b>Current</b> is built from the game's own battle code and recordings of real battles: turn
              order, special charge and knock-backs work as in the game. <b>Classic</b> is the engine of version 1.0,
              built mostly from battle videos. Win rates can differ by a few points, sometimes more. The tier list and
              the team generator's starting teams are made with Current.
            </p>
          </details>
          <div className="settings-row">
            <span className="settings-label">Default author</span>
            <input
              className="name-input wide"
              value={defaultAuthor}
              maxLength={AUTHOR_MAX}
              placeholder={AUTHOR_PLACEHOLDER}
              onChange={(e) => setDefaultAuthor(e.target.value)}
              onBlur={() => setDefaultAuthor(cleanAuthor(defaultAuthor))}
              title="Filled in when you save a team that has no author yet."
            />
          </div>
          <div className="settings-row">
            <span className="settings-label">Night mode</span>
            <div className="seg" role="radiogroup" aria-label="Night mode">
              {THEMES.map(([v, label, help]) => (
                <button key={v} role="radio" aria-checked={theme === v} className={theme === v ? "on" : undefined} title={help} onClick={() => setTheme(v)}>{label}</button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span className="settings-label">Unit search</span>
            <label className="check-row" title="A 5★ unit that evolves into a 6★ is left out of the search (searching its ID still finds it)">
              <input type="checkbox" checked={hideFiveStar} onChange={(e) => setHideFiveStar(e.target.checked)} />
              Hide 5★ units that have a 6★ form
            </label>
          </div>
          <GenAutoAddSetting />
          <div className="settings-row">
            <span className="settings-label">Default build</span>
            <select value={defaultBuildLabel} onChange={(e) => setDefaultBuildLabel(e.target.value)} title="The quick build a unit gets when you add it to a team or a box; also what the screenshot import and the team generator start from">
              {presets.map((p) => <option key={p.label}>{p.label}</option>)}
            </select>
            <span className="muted small">for units you add, and where the import / generator don't know a build</span>
          </div>
          {/* folded on phones: open, the presets alone are about two screens tall */}
          <details className="mini preset-fold" open={!isNarrow()}>
            <summary><h4>Quick build presets</h4> <span className="muted small">the buttons that set a unit's whole build at once</span></summary>
            <PresetEditor presets={presets} potentials={potentialList} onChange={setPresets} onReset={() => setPresets(DEFAULT_PRESETS)} />
          </details>
          <div className="settings-close-foot"><button className="settings-btn on" onClick={() => { setShowSettings(false); window.scrollTo({ top: 0 }); }}>Close Global Site Settings ▴</button></div>
        </section>
      )}

      {notice && <div className="notice" role="status">{notice}</div>}
      <div className="bg-tasks">
      {view !== "boxes" && boxesHeld && (
        <div className="bg-task" role="status">
          {boxBusy ? <span>My Boxes: {boxBusy.text}</span> : <span>My Boxes: done reading.</span>}
          <button className="small-btn" onClick={() => { setView("boxes"); window.scrollTo(0, 0); }}>{boxBusy ? "Show" : "Review it"}</button>
          {boxBusy && <button className="small-btn" onClick={boxBusy.stop}>Stop</button>}
        </div>
      )}
      {view === "boxes" && genRunning && (
        <div className="bg-task" role="status">
          <span>The team generator is still running.</span>
          <button className="small-btn" onClick={() => { setView("sim"); setPanel("gen"); setTimeout(() => document.querySelector(".run-tabs")?.scrollIntoView({ block: "start" }), 0); }}>Show</button>
        </div>
      )}
      {view === "boxes" && progress && (
        <div className="bg-task" role="status">
          <span>{mode === "assault" ? "Many battles" : "Win rate"}: {progress.done.toLocaleString()} / {progress.total.toLocaleString()} battles.</span>
          <button className="small-btn" onClick={() => { setView("sim"); setPanel("battle"); setTimeout(() => document.querySelector(".run-tabs")?.scrollIntoView({ block: "start" }), 0); }}>Show</button>
          <button className="small-btn" onClick={stopMany}>Stop</button>
        </div>
      )}
      </div>
      {(view === "boxes" || boxesHeld) && (<Suspense fallback={view === "boxes" ? <p className="muted">Loading…</p> : null}>
        <BoxesPage
          hidden={view !== "boxes"}
          onBusy={setBoxBusy}
          db={db} presets={presets} boxes={boxes} onBoxes={setBoxes} teams={[atk]} recent={recent} maxCc={atk.maxCc}
          importActs={{
            onTeam: (side, t, title) => { loadTeam({ title: `Imported: ${title.replace(/^the /, "")}`, authors: [], team: { ...t, maxCc: (side === "atk" ? atk : def).maxCc, leader: t.leader ?? (side === "atk" ? atk : def).leader } }, side); setView("sim"); },
            onSave: (list) => {
              const now = Date.now();
              const entries: SavedTeam[] = list.map((x, i) => ({ title: x.title, authors: [], team: x.team, id: `${now.toString(36)}${i}${Math.random().toString(36).slice(2, 6)}`, savedAt: now }));
              setSavedTeams((l) => [...entries, ...l].slice(0, SAVED_TEAMS_MAX));
            },
            onRecent: (ms) => setRecent((r) => [...ms, ...r].slice(0, RECENT_MAX)),
            onMaxCc: setAccountCc,
            onUpdate: (m) => {
              let n = 0;
              const swap = (t: TeamConfig): TeamConfig => ({ ...t, members: t.members.map((x) => (x && !x.boss && x.unitId === m.unitId ? (n++, { ...m }) : x)) });
              const a2 = swap(atk), d2 = swap(def);
              if (n) { setAtk(a2); setDef(d2); }
              return n;
            },
          }}
        />
      </Suspense>)}
      {view !== "boxes" && (<>
      {mode === "assault" && (
        <section className="card mode-card assault-top">
          <h3>Assault Rumble: boss team <span className="muted small">— the game's boss teams come with their own rules</span></h3>
          <SourceSwitch what="Boss team" value={bossSource} onChange={setBossSource}
            gameTitle="A season's boss team at an Assault Lv, with its rules, from the game's data"
            mineTitle="A boss team you build (on the defending team below) or saved" />
          {bossSource === "game" ? (
            <GameBossLoader owned={new Set(box.map((m) => m.unitId))} onLoad={loadGameBossTeam}
              autoLoad={def.members.every((m) => !m)}
              trusty={assault.trusty} onTrusty={(trusty) => setAssault((a) => ({ ...a, trusty, modifiers: a.modifiers.map((m) => (m.id === "trusty" ? { ...m, mult: trusty.mult } : m)) }))} />
          ) : <p className="muted small">Build the bosses on the boss team below (Customize there), or load one you saved.</p>}
          {bossSource === "mine" && (
            <div className="row-btns">
              <button onClick={() => setBossLibrary(true)} title="Save this boss team (with its rules and Assault Lv) or load a saved one / a code">Save / load boss teams…</button>
            </div>
          )}
          <details className="mini">
            <summary>Rules for this boss team ({assaultRules.length})</summary>
            {bossSource === "game" && <p className="muted small">The game's rules for this boss team: switch to My own to change them.</p>}
            <RulesEditor db={db} rules={assaultRules} locked={bossSource === "game"} onChange={setAssaultRules} />
          </details>
          <details className="mini">
            <summary>Score settings</summary>
            <AssaultSettingsEditor settings={assault} onChange={setAssault} />
          </details>
        </section>
      )}
      {bossLibrary && (
        <BossTeamsDialog
          db={db}
          current={currentBossTeam()}
          saved={savedBossTeams}
          defaultAuthor={defaultAuthor}
          onClose={() => setBossLibrary(false)}
          onSave={(s) => setSavedBossTeams((l) => [{ ...s, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: Date.now() }, ...l].slice(0, SAVED_TEAMS_MAX))}
          onDelete={(id) => setSavedBossTeams((l) => l.filter((x) => x.id !== id))}
          onLoad={(s) => { applyBossTeam(s); setBossLibrary(false); setNotice(`Loaded the boss team “${s.title || "Untitled"}” (Assault Lv ${s.level}, ${s.rules.length} rules).`); }}
        />
      )}
      {mode === "rumble" && (
        <ModeCard id="rumble" title="Pirate Rumble settings" sub="opponent account, global rules">
          <div className="settings-row">
            <span className="settings-label">Opponent account</span>
            <AccountCc value={def.maxCc} onChange={(cc) => setDef({ ...def, maxCc: cc })} />
          </div>
          <h4>Global rules</h4>
          <RuleSets units={db.all} rules={rules} follow={rulesFollow} onFollow={setRulesFollow} view={rulesSource} onView={setRulesSource} onRules={(r, what) => { setRules(r); setNotice(`Rules: ${what}.`); }} />
          <RulesEditor db={db} rules={rules} locked={rulesSource === "game"} onChange={(r) => { setRules(r); setRulesFollow(false); }} />
        </ModeCard>
      )}
      {mode === "gp" && (
        <ModeCard id="gp" title="Grand Party settings" sub="opponent account, the season's rules and boosted leaders">
          <div className="settings-row">
            <span className="settings-label">Opponent account</span>
            <AccountCc value={def.maxCc} onChange={(cc) => setDef({ ...def, maxCc: cc })} />
          </div>
          <h4>Rules</h4>
          <Suspense fallback={<p className="muted small">Loading…</p>}><GpRuleSetPanel db={db} file={gpFile} season={gpSeasonData} state={gpRuleSet} onState={setGpRuleSet} owned={boxIds} onNotice={setNotice}
            gameView={<GpSettings file={gpFile} error={gpFileError} seasonId={gp.season} season={gpSeasonData} onSeason={(season) => setGp({ ...gp, season })} />} /></Suspense>
          {gpMine && (
            <>
              <h4>Your own rules</h4>
              <p className="muted small">For both teams, on top of the rules above.</p>
              <RulesEditor db={db} rules={gpRules} onChange={setGpRules} />
            </>
          )}
        </ModeCard>
      )}
      {mode === "gp" && gpSetup && (<Suspense fallback={<p className="muted">Loading…</p>}>
        <GpPartyPanel
          db={db} setup={gpSetup} onSetup={applyGpSetup} run={gpRun} runKey={gpRunKey} runOpts={gpRunOpts} onRunOpts={setGpRunOpts}
          onRun={() => void runGp()} onStop={stopGpRun} speed={winSpeed()}
          onUseCharge={(st) => setGpRerun({ ...gp, start: { atk: Math.min(100, st.atk), def: Math.min(100, st.def) } })}
          saved={gpParties} onSaved={setGpParties} onNotice={setNotice}
        />
      </Suspense>)}
      <SearchOptions.Provider value={searchOptions}>
      <div className={`teams ${gpBadge ? "gp-teams" : ""}`}>
        <TeamEditor
          title={mode === "assault" ? "Bosses (Assault Rumble)" : <>Opponent (defending){gpBadge}</>} side="def" db={db} team={def} dnd={dnd} presets={presets} onChange={setDef} onRetire={retire} box={boxLink}
          onLibrary={(m) => (mode === "assault" ? setBossLibrary(true) : setLibrary({ side: "def", mode: m }))} open={openTeams.def} onOpen={(v) => setOpenTeams((o) => ({ ...o, def: v }))}
          bosses={mode === "assault" ? {
            onAdd: (index) => setBossEdit({ index, isNew: true, boss: newBossDraft() }),
            onEdit: (index) => { const b = def.members[index]?.boss; if (b) setBossEdit({ index, isNew: false, boss: b }); },
          } : undefined}
          extra={mode === "gp" ? <LeaderSlot db={db} team={def} side="def" season={gpSeason} party={gpSetup ? { side: gpSetup.def, match: gpSetup.match } : undefined} onChange={(leader) => setDef({ ...def, leader })} /> : undefined}
        />
        <TeamEditor
          title={<>Your team (attacking){gpBadge}</>} side="atk" db={db} team={atk} dnd={dnd} presets={presets} onChange={setAtk} onRetire={retire} box={boxLink}
          onLibrary={(m) => setLibrary({ side: "atk", mode: m })} open={openTeams.atk} onOpen={(v) => setOpenTeams((o) => ({ ...o, atk: v }))}
          extra={mode === "gp" ? <LeaderSlot db={db} team={atk} side="atk" season={gpSeason} party={gpSetup ? { side: gpSetup.atk, match: gpSetup.match } : undefined} onChange={(leader) => setAtk({ ...atk, leader })} /> : undefined}
        />
      </div>
      </SearchOptions.Provider>
      <div className="team-actions">
        {mode !== "assault" && <button className="link" onClick={() => { setAtk(def); setDef(atk); }} title="Swap the two teams (each keeps its account's cotton candy max)">Swap sides</button>}
        <button className="link" onClick={() => setImporting(true)} title={`Read teams, the opponent${FEATURES.gpImport ? ", GP teams" : ""} or your whole box from screenshots or a screen recording`}>📷 Import from screenshots</button>
      </div>
      {importing && (<Suspense fallback={null}>
        <ImportDialog
          db={db}
          presets={presets}
          maxCc={atk.maxCc}
          box={box}
          inBox={boxName}
          onClose={() => setImporting(false)}
          onGpParty={loadGpParty}
          onTeam={(side, t, title) => loadTeam({ title: `Imported: ${title.replace(/^the /, "")}`, authors: [], team: { ...t, maxCc: (side === "atk" ? atk : def).maxCc, leader: t.leader ?? (side === "atk" ? atk : def).leader } }, side)}
          onSave={(list) => {
            const now = Date.now();
            const entries: SavedTeam[] = list.map((x, i) => ({ title: x.title, authors: [], team: x.team, id: `${now.toString(36)}${i}${Math.random().toString(36).slice(2, 6)}`, savedAt: now }));
            setSavedTeams((l) => [...entries, ...l].slice(0, SAVED_TEAMS_MAX));
          }}
          // the box keeps one entry per unit: an imported one replaces it (it carries what was read)
          onBox={(ms) => setBox((b) => mergeIntoBox(b, ms))}
          onMaxCc={setAccountCc}
          onRecent={(ms) => setRecent((r) => [...ms, ...r].slice(0, RECENT_MAX))}
          onUpdate={(m) => {
            let n = 0;
            const swap = (t: TeamConfig): TeamConfig => ({ ...t, members: t.members.map((x) => (x && !x.boss && x.unitId === m.unitId ? (n++, { ...m }) : x)) });
            const a2 = swap(atk), d2 = swap(def);
            if (n) { setAtk(a2); setDef(d2); }
            return n;
          }}
        />
      </Suspense>)}
      {bossEdit && (<Suspense fallback={null}>
        <BossEditor
          db={db}
          boss={bossEdit.boss}
          isNew={bossEdit.isNew}
          locked={bossSource === "game" && !bossEdit.isNew}
          onCancel={() => setBossEdit(undefined)}
          onSave={(b) => {
            setDef((cur) => ({ ...cur, members: cur.members.map((x, i) => (i === bossEdit.index ? bossMember(b) : x)) }));
            setBossEdit(undefined);
          }}
        />
      </Suspense>)}

      <RunTabs
        panel={panel} onPanel={setPanel} assault={mode === "assault"} genRunning={genRunning}
        battle={single ? `seed ${singleSeed}` : undefined}
        winRate={progress ? { running: true, text: `${Math.floor((progress.done / Math.max(1, progress.total)) * 100)}%` } : summary ? { running: false, text: summary.score ? "done" : `${(summary.winRate * 100).toFixed(1)}%` } : undefined}
      />

      <div className="run-panel" role="tabpanel" id="run-panel-battle" aria-labelledby="run-tab-battle" hidden={panel !== "battle"}>
      <section className="controls run-bar">
        <div className="run-group" aria-label="One battle">
          <span className="run-title">One battle</span>
          <button className="primary big" disabled={!valid} onClick={() => runOne()}>{singleBusy ? "Running…" : "▶ Run battle"}</button>
          <button disabled={!valid} onClick={() => { setSeed(seed + 1); runOne(seed + 1); }} title="Same teams, another battle (the next seed)">Another battle ▸</button>
          {runOptions && <>
          <label title="Every seed is one particular battle: the same seed and teams always play out the same">
            Seed<Term k="seed" />
            <input type="number" value={seed} min={1} onChange={(e) => setSeed(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <button
            disabled={!valid}
            onClick={() => { const s = 1 + Math.floor(Math.random() * 999_999); setSeed(s); runOne(s); }}
            title="Pick a random seed and run it"
          >
            🎲 Random seed
          </button>
          </>}
        </div>
        <div className="run-group" aria-label="Win rate">
          <span className="run-title">{mode === "assault" ? "Many battles" : "Win rate"}</span>
          <label>
            Battles
            <input type="number" value={battles} min={10} step={100} onChange={(e) => setBattles(Math.max(10, Number(e.target.value) || 10))} />
          </label>
          {runOptions && mode !== "assault" && (
            <label className="win-stable" title={`Check how steady the win rate is: this share of the battles is played against their team with slightly changed builds (potentials, Limit Break, special level and cotton candy, a step up or down; parts marked confirmed and level-1 units stay as they are). Your team stays as entered. The range shows next to the win rate.${stableOn ? ` Now: ${stableSplit(battles, stablePct).sets} sets of ${stableSplit(battles, stablePct).n} battles.` : ""}`}>
              <input type="checkbox" checked={stableOn} onChange={(e) => setStableOn(e.target.checked)} />
              Vary enemy builds<Term k="vary" />
              <input type="number" className="num-input" value={stablePct} min={5} max={50} step={5} disabled={!stableOn} aria-label="Share of battles with changed enemy builds (%)" onChange={(e) => setStablePct(Math.max(5, Math.min(50, Math.round(Number(e.target.value) || 20))))} />%
            </label>
          )}
          {progress ? (
            <button className="danger-btn" onClick={stopMany} title="Stop now and keep the result of the battles run so far">Stop</button>
          ) : (
            <button className="primary big" disabled={!valid} onClick={runMany}>▶ {mode === "assault" ? "Run scores" : "Run win rate"}</button>
          )}
        </div>
        <button className="link small run-options" aria-expanded={runOptions} title={mode === "assault" ? "Pick the battle's seed" : "Pick the battle's seed, and whether some battles use slightly changed enemy builds"} onClick={() => setRunOptions(!runOptions)}>{runOptions ? "Fewer options ▴" : "More options ▾"}</button>
      </section>
      {breaks.length > 0 && (
        <p className="run-warn" role="note" title="These battles run, but the game wouldn't allow this team as it is">
          ⚠ {(["atk", "def"] as const).filter((s) => breaks.some((x) => x.side === s)).map((s) => `${SIDE_NAMES[s]}: ${breaks.filter((x) => x.side === s).map((x) => x.b).join(", ")}`).join(" · ")}
        </p>
      )}
      {mode === "gp" && <section className="card gp-launch-card">{gpLaunchBox("battle")}</section>}
      {win.error && win.mode === mode && <p className="error">{win.error}</p>}
      {(summary || progress) && (
        <section className="card">
          <h3>
            {mode === "assault" ? "Score" : "Win rate"}{" "}
            {progress && <span className="muted">(running: {progress.done.toLocaleString()}/{progress.total.toLocaleString()})</span>}
            {stopped && <span className="muted">(stopped at {stopped.done.toLocaleString()}/{stopped.total.toLocaleString()})</span>}
            {!progress && <button className="icon card-close" title="Close the win rate" aria-label="Close the win rate" onClick={clearWin}>✕</button>}
          </h3>
          {summary?.score && <ScoreSummary score={summary.score} onPick={pickSeed} />}
          {summary && !summary.score && (
            <>
              {!progress && mode === "rumble" && summary.battles > 0 && (() => {
                const w = plainWin(summary.winRate, summary.margin);
                return <p className="win-plain">{w.text}{w.better && <> <button className="small-btn" title="Opens the Team Generator, which looks for teams that beat this opponent" onClick={() => setPanel("gen")}>Find a better team</button></>}</p>;
              })()}
              <WinBar summary={summary} history={history} total={progress?.total ?? stopped?.total ?? summary.battles} running={!!progress} />
              <div className="stats">
                <Stat label="Attacker win rate" value={`${(summary.winRate * 100).toFixed(1)}%`} sub={`± ${(summary.margin * 100).toFixed(1)}% (95%), SE ${(summary.se * 100).toFixed(2)}%`} />
                {win.stable && <StableStat base={summary.winRate} stable={win.stable} />}
                <Stat label="Battles" value={summary.battles.toLocaleString()} sub={`${(summary.ms / Math.max(1, summary.battles)).toFixed(1)} ms each${win.stable ? ` · ${(win.stable.n * win.stable.fits.length).toLocaleString()} more with changed enemy builds` : ""}`} />
                <Stat label="Avg end time" value={`${summary.avgTime.toFixed(1)}s`} />
                <Stat label="Time-outs" value={`${((summary.timeouts / summary.battles) * 100).toFixed(1)}%`} />
                <Stat label="Avg units left" value={`${summary.avgAttackersLeft.toFixed(2)} / ${summary.avgDefendersLeft.toFixed(2)}`} sub="attackers / defenders" />
                <div className="seed-lists">
                <SeedList label="Win seeds" kind="win" seeds={summary.seedLists.win} total={summary.attackerWins} onPick={pickSeed} />
                <SeedList label="Loss seeds" kind="loss" seeds={summary.seedLists.loss} total={summary.battles - summary.attackerWins - summary.timeouts} onPick={pickSeed} help="lost before the time ran out" />
                <SeedList label="Time-out seeds" kind="timeout" seeds={summary.seedLists.timeout} total={summary.timeouts} onPick={pickSeed} help={mode === "gp" ? "lost on time (fewer units standing)" : "lost on time (the attackers never win on time)"} />
                </div>
              </div>
              {summary.gpSweep && <GpTimingView s={summary.gpSweep} />}
              <Unsupported data={summary.unsupported} />
            </>
          )}
          {summary && !progress && mode !== "gp" && (
            <p className="invest-link small">
              <button className="small-btn" onClick={() => checkInvest({ atk, def, rules: modeRules, modeOpts: modeOpts(), seed, title: mode === "assault" ? "the scores" : "the win rate" })}>Check investments</button>
              <span className="muted"> which of these units are worth building further (opens the Investment Test)</span>
            </p>
          )}
        </section>
      )}

      {error && <p className="error">{error}</p>}
      {!single && !summary && !progress && <p className="muted run-empty">Run a battle to watch it play out here, or {mode === "assault" ? "many battles to see the score spread" : "a win rate to see how often your team wins"} (it keeps running if you switch tabs).</p>}
      {single && (
        <section className="card">
          <h3>
            Battle (seed {singleSeed}): {single.assault ? (single.reason === "wipe" ? "your team was wiped out" : "the time ran out") : <>{single.winner === "atk" ? "Attackers" : "Defenders"} win</>}
            {" "}<span className="muted">({single.reason === "wipe" ? "a team has no units left on the field or bench" : "time out"} at {single.time.toFixed(1)}s, {single.decisions.length} random draws)</span>
          </h3>
          {single.assault && <BattleScore result={single} settings={assault} />}
          {single.gp && <GpSpecialChart result={single} pins={{ atk: gp.auto?.atk.on ? [] : gp.pins.atk, def: gp.auto?.def.on ? [] : gp.pins.def }} auto={{ atk: !!gp.auto?.atk.on, def: !!gp.auto?.def.on }} onPins={setPins} start={gp.start ?? { atk: 0, def: 0 }} onStart={setStart} db={db} leaders={{ atk: atk.leader, def: def.leader }} />}
          <Suspense fallback={<p className="muted">Loading replay…</p>}><Replay result={single} db={db} assault={assault} active={panel === "battle"} keepTime={keepReplayTime} gp={single.gp ? { pins: { atk: gp.auto?.atk.on ? [] : gp.pins.atk, def: gp.auto?.def.on ? [] : gp.pins.def }, onPin: addPin } : undefined} /></Suspense>
          <details className="sub-section battle-stats">
            <summary>Battle stats: damage, healing, specials, KOs</summary>
            <UnitTable result={single} />
            <Unsupported data={single.unsupported} />
          </details>
        </section>
      )}
      </div>
      </>)}

      {/* the team generator stays on out of sight (other panels, My Boxes): that doesn't stop it or lose what it found */}
      {genSeen && (
      <div className="run-panel" role="tabpanel" id="run-panel-gen" aria-labelledby="run-tab-gen" hidden={view === "boxes" || panel !== "gen"}>
      <Suspense fallback={<p className="muted">Loading the team generator…</p>}>
      <GeneratorPanel
        mode={mode} onRunning={setGenRunning}
        db={db} atk={atk} def={def} rules={modeRules} rulesInfo={rulesInfo()} modeOpts={mode === "gp" ? { mode, gp: gpOptions({ ...gp, pins: NO_PINS }) } : genAssumesBreak ? { ...modeOpts(), assault: { zeroTakenPct: assault.zeroTakenPct, immortal: true } } : modeOpts()} assault={mode === "assault"} seed={seed}
        note={mode === "gp" ? gpGeneratorNote(gp, !!gpSweepAt) : undefined}
        gpSweepAt={gpSweepAt}
        gpParty={genGp}
        speed={winSpeed()}
        warning={genAssumesBreak ? `Assault Lv ${assault.level} is below the max (10): the team generator still treats the bosses as going into Break at 0 HP (they stay in and all damage keeps counting). That's not how levels under 10 work in the game, where bosses go down like any unit, so its scores are for comparing teams, not what you'll get.` : undefined}
        extra={mode === "gp" ? gpLaunchBox("generator") : undefined}
        presets={presets} saved={savedTeams} recent={recent} box={box} boxName={boxName} onEditBox={() => { setView("boxes"); window.scrollTo(0, 0); }}
        onTiers={() => setTiers("atk")}
        onInvest={(m) => checkInvest(m)}
        onUse={(t, title) => loadTeam({ title, authors: ["Team generator"], team: { ...t, maxCc: atk.maxCc, leader: atk.leader } }, "atk")}
        onSave={(t, title, vs) => {
          const entry: SavedTeam = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title, authors: ["Team generator"], team: teamOnly({ ...t, maxCc: atk.maxCc }), savedAt: Date.now(), ...(vs ? { vs: teamOnly(vs), vsTitle: vs.meta?.title } : {}) };
          setSavedTeams((l) => [entry, ...l].slice(0, SAVED_TEAMS_MAX));
          setNotice(`Saved “${title}” to Saved teams.`);
        }}
      />
      </Suspense>
      </div>
      )}

      {investSeen && (
      <div className="run-panel" role="tabpanel" id="run-panel-invest" aria-labelledby="run-tab-invest" hidden={view === "boxes" || panel !== "invest"}>
      <Suspense fallback={<p className="muted">Loading the Investment Test…</p>}>
      <InvestTab
        db={db}
        matchup={investFrom && investFrom.mode === mode ? investFrom : { atk, def, rules: modeRules, modeOpts: modeOpts(), seed, title: "the teams above", mode }}
        loaded={!!investFrom && investFrom.mode === mode}
        onUseAbove={() => setInvestFrom(undefined)}
        onUseTeam={(t, side) => {
          // a matchup loaded from somewhere else comes along whole, so the result still fits the teams above
          if (investFrom && investFrom.mode === mode) { setTeam(side === "atk" ? "def" : "atk", side === "atk" ? investFrom.def : investFrom.atk); setInvestFrom(undefined); }
          setTeam(side, t);
          setNotice(`${SIDE_NAMES[side]} now ${side === "atk" ? "stand" : "stands"} in the best order found.`);
        }}
        unavailable={mode === "gp" ? "The Investment Test isn't available in Grand Party yet: switch to Rumble or Assault." : undefined}
      />
      </Suspense>
      </div>
      )}

      {picked && (
        <div className="pick-bar" role="status">
          <span>Moving <b>{pickedName ?? "a unit"}</b>: tap a team position{picked.from === "atk" || picked.from === "def" ? " (another unit there swaps)" : ""}.</span>
          <button className="small-btn" onClick={() => setPicked(undefined)}>Cancel</button>
        </div>
      )}

      <footer className="site-foot small">
        <nav className="site-foot-bar" aria-label="About the site">
          <b className="site-foot-name">OPTC Rumble Sim</b>
          <button className="link" onClick={() => setWiki("changelog")} title={`Built ${foot.built}`}>Version {__APP_VERSION__}: what's new</button>
          <a href="https://github.com/jack-berry4/OPTC-Rumble-Sim/issues" target="_blank" rel="noreferrer">Report a bug or a wrong mechanic</a>
          <a href="https://forms.gle/E6Jy2qPQkJuv1TPR8" target="_blank" rel="noreferrer">Feedback form</a>
        </nav>
        <div className="site-foot-cols">
          <section>
            <h4>Credits</h4>
            <p>Unit data from <a href="https://2shankz.github.io/optc-db.github.io/" target="_blank" rel="noreferrer">OPTC-DB</a> (GPL-3.0).</p>
            <p>
              Example teams from{" "}
              <a href="https://docs.google.com/spreadsheets/d/1IvYZjjs9SAMF9L_Wj9ql-5hqg5tgcOVNYvfFZSKWroI" target="_blank" rel="noreferrer">Nydato's Rumble Sheet</a>.
            </p>
            <p className="site-shoutout">
              Shoutout to 2Shankz,{" "}
              <a href="https://www.youtube.com/@OmaeOPTC" target="_blank" rel="noreferrer">OmaeOPTC</a>
              {" "}and Ark Maxim Alliance.
            </p>
          </section>
          <section>
            <h4>Your data</h4>
            <p>Your teams, boxes and settings stay in this browser.</p>
            <p>Screenshots and videos are read on your own device and never uploaded.</p>
            <button className="danger-btn site-reset" onClick={askResetData} title="Delete everything this site keeps in this browser (saved teams, boxes, generated teams, rule sets, settings) and reload">Reset website data</button>
          </section>
          {foot.dates.length > 0 && (
            <section>
              <h4>Data as of</h4>
              <dl className="site-foot-dates">
                {foot.dates.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
            </section>
          )}
        </div>
        <p className="site-foot-legal">
          OPTC Rumble Sim is a fan-made tool, not affiliated with or endorsed by Bandai Namco Entertainment. ONE PIECE ©
          Eiichiro Oda / Shueisha, Toei Animation; game art from ONE PIECE Treasure Cruise © Bandai Namco Entertainment.
        </p>
      </footer>
    </main>
    </DefaultBuild.Provider>
    </div>
  );
}

/**
 * The run panels under the teams: one battle (with the replay), the win rate, the team generator. A running win rate or
 * search shows on its tab (it keeps going whichever panel is shown).
 */
function RunTabs(props: {
  panel: RunPanel; onPanel: (p: RunPanel) => void; assault: boolean; genRunning: boolean;
  battle?: string; winRate?: { running: boolean; text: string };
}) {
  const tabs: [RunPanel, string, string, React.ReactNode][] = [
    ["battle", "Battle Simulator", props.assault ? "Run one battle and watch it, or many for the score" : "Run one battle and watch it, or many for the win rate",
      props.winRate ? <span className={`tab-badge ${props.winRate.running ? "running" : ""}`}>{props.winRate.text}</span> : props.battle && <span className="tab-badge">{props.battle}</span>],
    ["gen", "Team Generator", "The team generator: find good teams from your box or every unit", props.genRunning && <span className="tab-badge running dot-narrow" aria-label="running">running</span>],
    ["invest", "Investment Test", "Which units of a team are worth building further (LLB, Rumble key, gold key, the rest)", null],
  ];
  const keys = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t[0] === props.panel);
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = tabs[(i + d + tabs.length) % tabs.length]![0];
    props.onPanel(next);
    document.getElementById(`run-tab-${next}`)?.focus();
  };
  return (
    <div className="run-tabs tabs" role="tablist" aria-label="Run" onKeyDown={keys}>
      {tabs.map(([id, label, help, badge]) => (
        <button
          key={id} id={`run-tab-${id}`} role="tab" aria-selected={props.panel === id} aria-controls={`run-panel-${id}`} tabIndex={props.panel === id ? 0 : -1}
          className={props.panel === id ? "on" : undefined} title={help} onClick={() => props.onPanel(id)}
        >
          <span className="tab-label">{label}</span>{badge}
        </button>
      ))}
    </div>
  );
}

/** A game mode's settings card above its teams, folded until opened (remembered per mode in this browser). */
function ModeCard(props: { id: string; title: string; sub: string; children: React.ReactNode }) {
  // folded by default (user, 2026-11-22); "-2": earlier open states start over
  const [open, setOpen] = usePersistedFlag(`rumble-sim-mode-card-${props.id}-open-2`, false);
  return (
    <details className="card mode-card fold" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><h3>{props.title}</h3>{!open && <span className="muted small"> — {props.sub}</span>}</summary>
      {props.children}
    </details>
  );
}

/** Live win rate: attackers (left) vs defenders (right), the 95% band, and the rate's trace over the battles run. */
function WinBar({ summary, history, total, running }: { summary: WinRateSummary; history: { n: number; p: number }[]; total: number; running: boolean }) {
  const p = summary.winRate * 100;
  const lo = Math.max(0, p - summary.margin * 100);
  const hi = Math.min(100, p + summary.margin * 100);
  // time-outs: losses (the defenders win on time), drawn hatched at the defenders' end [user 2026-11-18]
  const to = summary.battles ? (summary.timeouts / summary.battles) * 100 : 0;
  const W = 600, H = 60;
  const pts = history.map((h) => `${((h.n / total) * W).toFixed(1)},${(H - h.p * H).toFixed(1)}`).join(" ");
  return (
    <div className={`winbar-wrap ${running ? "running" : ""}`}>
      <div className="winbar-labels">
        <span className="atk-text">Attackers {p.toFixed(1)}%</span>
        <span className="def-text">
          {to > 0 && <span className="winbar-to-label" title="Battles that ran out of time: losses for the attackers">{to.toFixed(1)}% time-outs · </span>}
          {(100 - p).toFixed(1)}% Defenders
        </span>
      </div>
      <div className="winbar" title={`Attacker win rate ${p.toFixed(1)}% (95%: ${lo.toFixed(1)}-${hi.toFixed(1)}%) after ${summary.battles.toLocaleString()} battles; defenders ${(100 - p - to).toFixed(1)}% by KO, ${to.toFixed(1)}% on time (hatched)`}>
        <div className="winbar-atk" style={{ width: `${p}%` }} />
        {to > 0 && <div className="winbar-timeout" style={{ width: `${to}%` }} />}
        <div className="winbar-band" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
        <div className="winbar-mid" />
        <div className="winbar-mark" style={{ left: `${p}%` }} />
      </div>
      {history.length > 1 && (
        <svg className="wintrace" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Attacker win rate over the battles run">
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="wintrace-mid" />
          <polyline points={pts} className="wintrace-line" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {history.length > 1 && (
        <div className="winbar-axis muted"><span>0</span><span>Attacker win rate by battles run (middle line = 50%)</span><span>{total.toLocaleString()}</span></div>
      )}
    </div>
  );
}

/**
 * One of the win rate's seed lists (wins / losses / time-outs): a small scrolling box of seeds; click one to run that
 * battle, Copy puts them all on the clipboard ("1, 5, 12"). Each is a seed for the One battle box.
 */
function SeedList(props: { label: string; kind: "win" | "loss" | "timeout"; seeds: number[]; total: number; onPick: (s: number) => void; help?: string }) {
  const [copied, setCopied] = useState(false);
  const capped = props.seeds.length < props.total;
  const copy = () => {
    navigator.clipboard?.writeText(props.seeds.join(", ")).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, () => {});
  };
  return (
    <div className={`stat seed-box seed-${props.kind}`} title={`Seeds of the battles ${props.help ?? "won"}${capped ? ` (the lowest ${props.seeds.length.toLocaleString()} of ${props.total.toLocaleString()})` : ""}. Click one to run it as One battle.`}>
      <div className="stat-label seed-head">
        <span>{props.label} <span className="seed-count">{props.total.toLocaleString()}</span></span>
        <button className="small-btn" disabled={!props.seeds.length} onClick={copy} title="Copy these seeds (comma-separated)">{copied ? "Copied" : "Copy"}</button>
      </div>
      <div className="seed-scroll">
        {props.seeds.length ? props.seeds.map((s) => <button key={s} className="seed-chip" onClick={() => props.onPick(s)}>{s}</button>) : <span className="muted">none</span>}
        {capped && <span className="muted"> …</span>}
      </div>
    </div>
  );
}

/** The win rate's steadiness: the range against their team with changed builds, colored by how far it falls. */
function StableStat({ base, stable }: { base: number; stable: { n: number; fits: (number | undefined)[] } }) {
  const done = stable.fits.filter((f): f is number => f != null);
  const t = done.length ? stabilityText(stabilityOf(base, done, stable.n), false, true) : undefined;
  return (
    <div className="stat" title={t?.title ?? "Played after the other battles."}>
      <div className="stat-label">With changed enemy builds</div>
      <div className={`stat-value${t ? ` gen-stable-chip fall-${t.level}` : " muted"}`}>{t?.short ?? "…"}</div>
      <div className="stat-sub">{done.length < stable.fits.length ? `${done.length} of ${stable.fits.length} sets done` : `${stable.fits.length} sets of ${stable.n.toLocaleString()} battles`}</div>
    </div>
  );
}

function Stat(props: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{props.label}</div>
      <div className="stat-value">{props.value}</div>
      {props.sub && <div className="stat-sub">{props.sub}</div>}
    </div>
  );
}

function UnitTable({ result }: { result: SimResult }) {
  return (
    <div className="table-wrap">
      <table className="units">
        <thead>
          <tr>
            <th>Unit</th><th className="num">HP left</th><th className="num">Damage dealt</th><th className="num">Taken</th>
            <th className="num">Healed</th><th className="num">Actions</th><th className="num">Specials</th><th className="num">KOs</th>
          </tr>
        </thead>
        <tbody>
          {result.units.map((u) => (
            <tr key={u.uid} className={`row-${u.side} ${u.alive ? "" : "dead"}`}>
              <td>{u.side === "atk" ? "A" : "D"}{u.slot} {u.name}</td>
              <td className="num">{u.hp.toLocaleString()} / {u.maxHp.toLocaleString()}</td>
              <td className="num">{u.damageDealt.toLocaleString()}</td>
              <td className="num">{u.damageTaken.toLocaleString()}</td>
              <td className="num">{u.healingDone.toLocaleString()}</td>
              <td className="num">{u.actions}</td>
              <td className="num">{u.specials}</td>
              <td className="num">{u.kos}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Data as of: units (OPTC-DB) Nov 23, 2026 · game data Nov 19 · ..." from the build (vite.config.ts). */
/** The footer's dates: when each data source was last synced, and when the site was built. */
function footInfo(): { dates: [string, string][]; built: string } {
  const day = (d?: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
  const d = __DATA_DATES__;
  const dates = ([["Units (OPTC-DB)", d.units], ["Game data", d.game], ["Nydato's sheet", d.sheet], ["Base teams", d.meta]] as [string, string | undefined][])
    .filter(([, v]) => v).map(([k, v]): [string, string] => [k, day(v)]);
  return { dates, built: day(__BUILD_DATE__) };
}
const foot = footInfo();

function Unsupported({ data }: { data: Record<string, number> }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return null;
  return (
    <details className="unsupported">
      <summary>{entries.length} effect kinds not simulated yet (skipped)</summary>
      <ul>{entries.map(([k, v]) => <li key={k}><code>{k}</code> ×{v}</li>)}</ul>
    </details>
  );
}
