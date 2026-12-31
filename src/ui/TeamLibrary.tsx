import { useEffect, useMemo, useState } from "react";
import type { UnitDb } from "../data/unitDb";
import {
  AUTHOR_PLACEHOLDER, AUTHORS_TEXT_MAX, cleanTitle, decodeTeam, encodeTeam, splitAuthors, teamLegality, TITLE_MAX, type SavedTeam, type TeamShare,
} from "../engine/teamCode";
import type { TeamConfig } from "../engine/types";
import { genFitText, removeGenerated, setAutoAddGenerated, stabilityText, useAutoAddGenerated, useGeneratedTeams, type GeneratedTeam } from "./genTeams";
import { UnitThumb } from "./UnitThumb";

export type Side = "atk" | "def";
export const SIDE_NAMES: Record<Side, string> = { atk: "Your team", def: "Opponent" };

/** Legal / Illegal pill; hover lists why. */
export function LegalBadge(props: { db: UnitDb; team: TeamConfig }) {
  const { legal, reasons } = teamLegality(props.db, props.team);
  // the game's own teams can be over the cost limit: that's how it fields them, nothing for the player to fix
  if (props.team.game) return <span className="legal-badge game" title="One of the game's own teams: it doesn't have to follow the cost limit or the one-per-character rule">Game's team</span>;
  return (
    <span className={`legal-badge ${legal ? "ok" : "bad"}`} title={legal ? "Fully legal: could be used in the game as is" : `Not legal: ${reasons.join("; ")}`}>
      {legal ? "✓ Legal" : "✕ Illegal"}
    </span>
  );
}

/** The 8 positions as small portraits (bench after a gap). */
export function TeamPreview(props: { team: TeamConfig; size?: number }) {
  const size = props.size ?? 26;
  return (
    <span className="team-preview">
      {Array.from({ length: 8 }, (_, i) => {
        const m = props.team.members[i];
        return (
          <span key={i} className={`tp-slot ${i === 5 ? "bench-start" : ""} ${m?.illegal ? "illegal" : ""}`} style={{ width: size, height: size }}>
            {m && <UnitThumb id={m.unitId} size={size} />}
          </span>
        );
      })}
    </span>
  );
}

/** A button that asks for a second click ("Replace 5 units?") before doing something that overwrites. */
export function ConfirmButton(props: { label: string; confirm?: string; className?: string; title?: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <button
      className={`${props.className ?? ""} ${armed ? "armed" : ""}`}
      title={props.title}
      onClick={() => {
        if (props.confirm && !armed) return setArmed(true);
        setArmed(false);
        props.onConfirm();
      }}
    >
      {armed ? props.confirm : props.label}
    </button>
  );
}

const filled = (t: TeamConfig) => t.members.filter(Boolean).length;
const loadConfirm = (current: TeamConfig) => (filled(current) ? `Replace ${filled(current)} unit${filled(current) === 1 ? "" : "s"}?` : undefined);
const loadTitle = (side: Side, current: TeamConfig) =>
  filled(current)
    ? `Load into ${SIDE_NAMES[side]}. This replaces its ${filled(current)} units; they move to Recent units. Click twice to confirm.`
    : `Load into ${SIDE_NAMES[side]}`;

const other = (s: Side): Side => (s === "atk" ? "def" : "atk");

/**
 * Load buttons in the Save / Load dialog: a big one for the side the dialog was opened from, and a small one out of
 * the way for the other side. Both ask for a second click when they'd replace units.
 */
function LoadButtons(props: { side: Side; teams: Record<Side, TeamConfig>; onLoad: (side: Side) => void }) {
  const { side, teams } = props;
  return (
    <span className="load-buttons">
      <ConfirmButton
        className="primary load-main"
        label={`Load → ${SIDE_NAMES[side]}`}
        confirm={loadConfirm(teams[side])}
        title={loadTitle(side, teams[side])}
        onConfirm={() => props.onLoad(side)}
      />
      <ConfirmButton
        className="small-btn load-other"
        label={`or → ${SIDE_NAMES[other(side)]}`}
        confirm={loadConfirm(teams[other(side)])}
        title={loadTitle(other(side), teams[other(side)])}
        onConfirm={() => props.onLoad(other(side))}
      />
    </span>
  );
}

/** One saved team: preview, legality, and load / copy code / delete. */
export function SavedTeamRow(props: {
  db: UnitDb;
  entry: SavedTeam;
  teams: Record<Side, TeamConfig>;
  compact?: boolean;
  /** In the dialog: the side it was opened from (gets the big Load button). */
  side?: Side;
  onLoad: (entry: TeamShare, side: Side) => void;
  /** Left out for the built-in lists (they can't be deleted). */
  onDelete?: (id: string) => void;
}) {
  const { entry } = props;
  // the opponent it was tested against (generated and saved-from-the-generator teams)
  const gen = "gen" in entry ? (entry as GeneratedTeam).gen : undefined;
  const vs = entry.vs ?? gen?.vs;
  const vsTitle = entry.vsTitle ?? gen?.opponent;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(encodeTeam(entry));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the code is also shown in the Save dialog */
    }
  };
  return (
    <li className={`saved-row ${props.compact ? "compact" : ""}`}>
      <div className="saved-top">
        <span className="saved-title" title={entry.title || "Untitled team"}>{entry.title || <i className="muted">Untitled team</i>}</span>
        <LegalBadge db={props.db} team={entry.team} />
      </div>
      {"gen" in entry ? <GenMeta entry={entry as GeneratedTeam} /> : (
        <div className="saved-meta muted small" title={`Saved ${new Date(entry.savedAt).toLocaleString()}`}>
          {entry.authors.length ? `by ${entry.authors.join(", ")}` : "no author"} · {new Date(entry.savedAt).toLocaleDateString()}
        </div>
      )}
      <TeamPreview team={entry.team} size={props.compact ? 22 : 28} />
      {vs && (
        <div className="saved-vs">
          <span className="muted small" title="The opponent this team was generated against: its result is against this team, with these builds">Tested against{vsTitle ? ` ${vsTitle}` : ""}:</span>
          <TeamPreview team={vs} size={props.compact ? 18 : 22} />
          <ConfirmButton className="small-btn" label="Load that opponent" confirm={loadConfirm(props.teams.def)} title={loadTitle("def", props.teams.def)}
            onConfirm={() => props.onLoad({ title: vsTitle ?? "", authors: [], team: vs }, "def")} />
        </div>
      )}
      <div className="saved-actions">
        {props.side ? (
          <LoadButtons side={props.side} teams={props.teams} onLoad={(side) => props.onLoad(entry, side)} />
        ) : (["atk", "def"] as const).map((side) => (
          <ConfirmButton
            key={side}
            className="small-btn"
            label={side === "atk" ? "→ Your team" : "→ Opponent"}
            confirm={loadConfirm(props.teams[side])}
            title={loadTitle(side, props.teams[side])}
            onConfirm={() => props.onLoad(entry, side)}
          />
        ))}
        <button className="small-btn" title="Copy this team's code" onClick={copy}>{copied ? "Copied" : "Code"}</button>
        {props.onDelete && <ConfirmButton className="small-btn danger" label="✕" confirm="Delete?" title="Delete from history (click twice)" onConfirm={() => props.onDelete!(entry.id)} />}
      </div>
    </li>
  );
}

const MODE_NAMES: Record<string, string> = { rumble: "Pirate Rumble", gp: "Grand Party", assault: "Assault Rumble" };

/** A generated team's line: its result, what it was found with, when; and its stability check. */
function GenMeta(props: { entry: GeneratedTeam }) {
  const g = props.entry.gen;
  const st = g.stability ? stabilityText(g.stability, g.assault) : undefined;
  const from = g.fromBox ? (g.boxName ? `from ${g.boxName}` : "from your box") : "from every unit";
  return (
    <>
      <div className="saved-meta muted small" title={`Found by the team generator ${new Date(props.entry.savedAt).toLocaleString()} (${MODE_NAMES[g.mode] ?? g.mode}, ${from}${g.ended === "stopped" ? ", stopped before the end" : ""}). Simulated against that opponent with those rules: a guide, not a promise.`}>
        {MODE_NAMES[g.mode] ?? g.mode} · {from} · {new Date(props.entry.savedAt).toLocaleDateString()}
      </div>
      <div className="saved-meta muted small">
        {genFitText(g)}
        {st && <> · <span className={`gen-stable-chip fall-${st.level}`} title={st.title}>{st.short}</span></>}
      </div>
    </>
  );
}

/** The generated teams' tab. */
const GEN_TAB = "generated";

/** A list of ready-made teams shown in its own tab (Nydato's sheet, ...). Not deletable. */
export type BuiltInList = { id: string; label: string; teams: SavedTeam[] };

/**
 * Searchable list of saved teams (used in the dialog and the side panel). With built-in lists, a row of small tabs
 * switches between "Saved" (yours) and each list.
 */
export function SavedTeamsList(props: {
  db: UnitDb;
  saved: SavedTeam[];
  builtIn?: BuiltInList[];
  teams: Record<Side, TeamConfig>;
  compact?: boolean;
  side?: Side;
  onLoad: (entry: TeamShare, side: Side) => void;
  onDelete: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("saved");
  const lists = props.builtIn ?? [];
  const built = lists.find((l) => l.id === tab);
  // the team generator's top teams (src/ui/genTeams.ts): their own tab, deletable
  const generated = useGeneratedTeams();
  const gen = tab === GEN_TAB;
  const source: SavedTeam[] = gen ? generated : built ? built.teams : props.saved;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return source;
    return source.filter((e) =>
      `${e.title} ${e.authors.join(" ")} ${e.team.members.map((m) => (m ? props.db.byId.get(m.unitId)?.name ?? "" : "")).join(" ")}`.toLowerCase().includes(s));
  }, [source, props.db, q]);
  return (
    <div className="saved-list-wrap">
      {(lists.length > 0 || generated.length > 0) && (
        <div className="saved-tabs" role="tablist">
          {[{ id: "saved", label: "Saved", n: props.saved.length }, { id: GEN_TAB, label: "Generated", n: generated.length }, ...lists.map((l) => ({ id: l.id, label: l.label, n: l.teams.length }))].map((x) => (
            <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? "on" : ""} onClick={() => setTab(x.id)}>
              {x.label} <span className="muted">{x.n}</span>
            </button>
          ))}
        </div>
      )}
      {source.length > 0 && <input className="saved-search" placeholder="Search title, author or unit…" value={q} onChange={(e) => setQ(e.target.value)} />}
      {source.length === 0 && <p className="muted small">{gen ? "No generated teams yet. The team generator adds its top team here when a run ends or is stopped (you can turn that off in Global Site Settings)." : "No saved teams yet. Use Save on a team."}</p>}
      <ul className="saved-list">
        {shown.map((e) => <SavedTeamRow key={e.id} db={props.db} teams={props.teams} compact={props.compact} side={props.side} onLoad={props.onLoad} onDelete={gen ? removeGenerated : built ? undefined : props.onDelete} entry={e} />)}
      </ul>
    </div>
  );
}

/** Save / Load dialog for one team: save to history or a code, load from history or a code. */
export function TeamsDialog(props: {
  db: UnitDb;
  side: Side;
  mode: "save" | "load";
  teams: Record<Side, TeamConfig>;
  saved: SavedTeam[];
  builtIn?: BuiltInList[];
  defaultAuthor: string;
  onMode: (m: "save" | "load") => void;
  onSave: (side: Side, share: TeamShare) => void;
  onLoad: (entry: TeamShare, side: Side) => void;
  onDelete: (id: string) => void;
  /** Load a team from a screenshot instead (opens the screenshot import). */
  onScreenshot?: () => void;
  onClose: () => void;
}) {
  const { db, side, teams } = props;
  const team = teams[side];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Save or load a team">
        <div className="modal-head">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={props.mode === "save"} className={props.mode === "save" ? "on" : ""} onClick={() => props.onMode("save")}>Save</button>
            <button role="tab" aria-selected={props.mode === "load"} className={props.mode === "load" ? "on" : ""} onClick={() => props.onMode("load")}>Load</button>
          </div>
          <span className="muted small">{SIDE_NAMES[side]}</span>
          <button className="icon" title="Close (Esc)" onClick={props.onClose}>✕</button>
        </div>
        {props.mode === "save"
          ? <SavePane db={db} team={team} side={side} defaultAuthor={props.defaultAuthor} onSave={props.onSave} />
          : <LoadPane {...props} />}
      </div>
    </div>
  );
}

function SavePane(props: { db: UnitDb; team: TeamConfig; side: Side; defaultAuthor: string; onSave: (side: Side, share: TeamShare) => void }) {
  const { team } = props;
  const [title, setTitle] = useState(team.meta?.title ?? team.name ?? "");
  // A plain text field: the team's authors if it has any, else your default author. Commas separate several names.
  const [author, setAuthor] = useState(team.meta?.authors.length ? team.meta.authors.join(", ") : props.defaultAuthor);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const authors = splitAuthors(author);
  const share: TeamShare = { title: cleanTitle(title), authors, team };
  const code = encodeTeam(share);

  return (
    <div className="pane">
      <div className="pane-row">
        <TeamPreview team={team} size={34} />
        <LegalBadge db={props.db} team={team} />
      </div>
      <label className="form-row">
        <span>Title</span>
        <input value={title} maxLength={TITLE_MAX} placeholder="Optional" onChange={(e) => setTitle(e.target.value)} />
        <small className="muted">{title.length}/{TITLE_MAX}</small>
      </label>
      <label className="form-row" title="Optional. Separate several names with commas.">
        <span>Author</span>
        <input value={author} maxLength={AUTHORS_TEXT_MAX} placeholder={AUTHOR_PLACEHOLDER} onChange={(e) => setAuthor(e.target.value)} />
      </label>
      <div className="pane-row">
        <button
          className="primary"
          onClick={() => {
            props.onSave(props.side, share);
            setSaved(true);
            setTimeout(() => setSaved(false), 1500);
          }}
        >
          {saved ? "Saved ✓" : "Save to history"}
        </button>
        <span className="muted small">Stored in this browser.</span>
      </div>
      <label className="form-row code-row">
        <span>Code</span>
        <textarea readOnly value={code} rows={3} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div className="pane-row">
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* clipboard blocked: select the text instead */
            }
          }}
        >
          {copied ? "Copied ✓" : "Copy code"}
        </button>
        <span className="muted small">Includes title and authors.</span>
      </div>
    </div>
  );
}

function LoadPane(props: {
  db: UnitDb;
  side: Side;
  teams: Record<Side, TeamConfig>;
  saved: SavedTeam[];
  builtIn?: BuiltInList[];
  onLoad: (entry: TeamShare, side: Side) => void;
  onDelete: (id: string) => void;
  onScreenshot?: () => void;
}) {
  const [code, setCode] = useState("");
  const result = useMemo((): { share?: TeamShare; error?: string } => {
    if (!code.trim()) return {};
    try {
      return { share: decodeTeam(code, props.db) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [code, props.db]);
  const parsed = result.share;
  const error = result.error;

  return (
    <div className="pane">
      <p className="warn small">Loading replaces the chosen team. Its current units move to Recent units.</p>
      <label className="form-row code-row">
        <span>Code</span>
        <textarea value={code} rows={3} placeholder="Paste a team code (RS1.…)" onChange={(e) => setCode(e.target.value)} />
      </label>
      {error && <p className="error small">{error}</p>}
      {props.onScreenshot && (
        <div className="pane-row">
          <button onClick={props.onScreenshot} title="Read a team from a screenshot of a team, the Confirm Opponent screen or a unit page">📷 Load from a screenshot</button>
        </div>
      )}
      {parsed && (
        <div className="pane-row parsed">
          <span className="saved-title">{parsed.title || "Untitled team"}</span>
          <span className="muted small">{parsed.authors.length ? `by ${parsed.authors.join(", ")}` : ""}</span>
          <TeamPreview team={parsed.team} size={28} />
          <LegalBadge db={props.db} team={parsed.team} />
          <LoadButtons side={props.side} teams={props.teams} onLoad={(side) => { props.onLoad(parsed, side); setCode(""); }} />
        </div>
      )}
      <h4>History</h4>
      <SavedTeamsList db={props.db} saved={props.saved} builtIn={props.builtIn} teams={props.teams} side={props.side} onLoad={props.onLoad} onDelete={props.onDelete} />
    </div>
  );
}


/** Global Site Settings: whether the team generator adds its top team to the Generated tab (src/ui/genTeams.ts). */
export function GenAutoAddSetting() {
  const on = useAutoAddGenerated();
  return (
    <div className="settings-row">
      <span className="settings-label">Generated teams</span>
      <label className="check-row" title="When a team generator run ends or is stopped, its top team goes to the Generated tab of your saved teams (where you can delete it). Later searches also start from these teams.">
        <input type="checkbox" checked={on} onChange={(e) => setAutoAddGenerated(e.target.checked)} />
        Add the top team of each generator run to the Generated tab
      </label>
    </div>
  );
}
