/**
 * The import's reading step: screenshots and box videos -> what's on them (screen kind; each unit place with its
 * best matches, a crop for the review and the numbers read off it; GP leader and hidden teams; the unit of a
 * Character Details page). Everything runs in the browser; nothing is uploaded. docs/IMPORT_PLAN.md.
 */
import { isSupportOnly } from "../data/supportOnly";
import type { UnitDb } from "../data/unitDb";
import type { KeyState, Seen } from "./infer";
import { keyState, voteKey } from "./keyIcon";
import { matchByName } from "./names";
import { FEATURES } from "../features";
import { loadPortraits, type PortraitIndex } from "./portraits";
import { withinOr } from "./timeLimit";
import {
  boxPlaces, classify, classifyByLayout, EMPTY, GP_KINDS, places, readPlaces, SCREEN_NAMES, SURE, TEAM_KINDS, theirs,
  toGameCanvas, type Place, type ScreenKind, type TileRead,
} from "./screens";
import { BoxTracker, realCopies } from "./boxTrack";
import { findScreen, frameAs, videoFrame, type FrameInfo, type Found } from "./frame";
import { lbBadge, lbBadgeLook, leaderScore, readEditPanel, readPage, readTile, type PageUnit } from "./tileRead";

export interface ReadTile extends TileRead {
  /** The portrait as found, for the review (data URL). */
  crop: string;
  /** The numbers read off the tile (and the panel under it on team edit). */
  seen?: Seen;
  /** Team edit: the cost under the tile (checks the unit). */
  cost?: number;
  /** GP: the leader pin is on this place. */
  leader?: boolean;
  /** GP Opponent Info: a hidden ("?") place. */
  hidden?: boolean;
  /** No unit here (an empty place: its frame matches some portrait a little). */
  empty?: boolean;
}

export interface ReadShot {
  name: string;
  /** The game frame (kept to read it again as another screen). */
  canvas?: HTMLCanvasElement;
  /** A screenshot that wasn't recognized: its frame looked for again as the screen the user picks (frame.ts frameAs). */
  refind?: (kind: ScreenKind) => HTMLCanvasElement | undefined;
  kind: ScreenKind | "unknown";
  /** How sure the screen kind is (title banner or layout match). */
  kindScore: number;
  tiles: ReadTile[];
  /** A small picture of the whole screen, for the review. */
  preview: string;
  /** Character Details pages: what the page says about which unit it is. */
  page?: PageUnit;
  /** Groups (teams) that are hidden (GP Opponent Info). */
  hiddenGroups?: string[];
  /** A short word on what went wrong, for a screenshot that read badly or not at all (shotNote). */
  note?: string;
}

/**
 * A box tile's Limit Break badge as one of three states (user, 2026-11-30): none ("empty"), white max ("max": the usual
 * max, no Limit Break key) or gold max ("keyMax": everything with the key). Any number badge counts as its color's max:
 * a box unit is never left at a count in between (the old reading gave a gold "partial" the node just past the key
 * lock, 31 of 40).
 */
export const boxLb = (lb: NonNullable<Seen["lb"]>): "empty" | "max" | "keyMax" =>
  lb === "empty" ? "empty" : lb === "keyMax" || lb === "keyPartial" ? "keyMax" : "max";

/**
 * Let the page draw (progress) between steps. A message, not a timer: browsers slow timers in a tab that isn't in
 * front to one a second, which made a box read crawl while the user looked at another tab.
 */
function yieldToPage(): Promise<void> {
  return new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
}

/**
 * Wait for one of a video's events, at most `ms`: "ok", "error" (the video failed: a read error, or a picked file that
 * is still downloading from Google Photos / iCloud) or "timeout" (the browser never answered, as when a phone takes the
 * decoder away). Without a limit one lost event froze a box video's reading at a random percent (reported 2026-12-02).
 */
function videoEvent(v: HTMLVideoElement, ok: "seeked" | "loadeddata", ms: number): Promise<"ok" | "error" | "timeout"> {
  if (v.error) return Promise.resolve("error");
  return new Promise((res) => {
    const done = (r: "ok" | "error" | "timeout") => { clearTimeout(timer); v.removeEventListener(ok, onOk); v.removeEventListener("error", onErr); res(r); };
    const onOk = () => done("ok"), onErr = () => done("error");
    const timer = setTimeout(() => done("timeout"), ms);
    v.addEventListener(ok, onOk); v.addEventListener("error", onErr);
  });
}

const VIDEO_FAILED = "The video stopped reading partway. If it's in Google Photos or iCloud, let it download to the device first (open it once), then try again.";

function cropUrl(c: HTMLCanvasElement, t: { x: number; y: number; size: number }, px = 64): string {
  const o = document.createElement("canvas");
  o.width = px; o.height = px;
  o.getContext("2d")!.drawImage(c, t.x, t.y, t.size, t.size, 0, 0, px, px);
  return o.toDataURL("image/jpeg", 0.8);
}
function previewUrl(c: HTMLCanvasElement): string {
  const o = document.createElement("canvas");
  o.width = 160; o.height = 240;
  o.getContext("2d")!.drawImage(c, 0, 0, 160, 240);
  return o.toDataURL("image/jpeg", 0.7);
}

/** Opening one screenshot: a picked photo still downloading from Google Photos / iCloud can stall for good. */
const DECODE_MS = 20_000;
const DECODE_STALLED = "it didn't open (if it's in Google Photos or iCloud, let it download to the device first: open it once)";

function decodeImage(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number }> {
  return withinOr(decodeNow(file), DECODE_MS, DECODE_STALLED);
}

async function decodeNow(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number }> {
  if ("createImageBitmap" in window) {
    const b = await createImageBitmap(file);
    return { src: b, w: b.width, h: b.height };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Which screen a frame is: its title banner, else the team layout that fits its portraits. */
export function screenOf(idx: PortraitIndex, c: HTMLCanvasElement): { kind: ScreenKind | "unknown"; score: number } {
  return released(screenFound(idx, c));
}
/**
 * Reading GP screenshots isn't released yet (src/features.ts): its screens are still recognized (so they aren't mistaken
 * for another screen) but read as "not a screen this can read".
 */
function released<T extends { kind: ScreenKind | "unknown"; score: number }>(found: T): T {
  return !FEATURES.gpImport && found.kind !== "unknown" && GP_KINDS.includes(found.kind) ? { ...found, kind: "unknown" } : found;
}

function screenFound(idx: PortraitIndex, c: HTMLCanvasElement): { kind: ScreenKind | "unknown"; score: number } {
  const cl = classify(c);
  if (cl.score >= 0.7) return cl;
  const lay = classifyByLayout(idx, c);
  if (lay) return lay;
  return cl.score >= 0.55 ? cl : { kind: "unknown", score: cl.score };
}

/**
 * The unit an empty place is read as most often (Bellamy the Hyena, 431: his thumbnail is mostly the frame's brown).
 * Empty places are far more common than him, so he is taken as an empty place (user 2026-12-09).
 */
export const EMPTY_LOOKALIKE = 431;

/** Box screens: tiles under the Auto Power Up button (bottom left, when shown) are skipped. */
const POWER_UP = { x0: 0, y0: 735, x1: 205, y1: 812 };
function powerUpShown(c: HTMLCanvasElement): boolean {
  const d = c.getContext("2d", { willReadFrequently: true })!.getImageData(20, 752, 160, 36).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i]! > 150 && d[i]! - d[i + 2]! > 80 && d[i + 1]! < 120) red++;
  return red / (d.length / 4) > 0.35;
}
const underPowerUp = (p: Place) => p.x < POWER_UP.x1 && p.y + p.size > POWER_UP.y0;
/**
 * Box screens: the unit count label ("2649/2650", bottom right, shown while the list is still or at its ends) covers
 * the bottom row's last two tiles; they are skipped too (user 2026-12-01). It is a plain dark brown box (#38301f; its
 * left part has no text), measured on the box video: x 382-634, y 764-806 in the 640 x 960 frame.
 */
const COUNT_LABEL = { x0: 380, y0: 762 };
function countShown(c: HTMLCanvasElement): boolean {
  const d = c.getContext("2d", { willReadFrequently: true })!.getImageData(390, 770, 60, 26).data;
  let on = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - 0x38) < 14 && Math.abs(d[i + 1]! - 0x30) < 14 && Math.abs(d[i + 2]! - 0x1f) < 14) on++;
  return on / (d.length / 4) > 0.6;
}
const underCount = (p: Place) => p.x + p.size > COUNT_LABEL.x0 && p.y + p.size > COUNT_LABEL.y0;

/**
 * A team screen's rows sit a little higher or lower from one screenshot to another (GP Opponent Info rows measured at
 * y 414 / 574 / 734 on a 2026-11-23 sample, 400 / 560 / 720 on the user's 2026-12-01 ones; and a frame found a few px
 * off): the rows are moved to where the portraits match best, tried every 4 px within 24 px (a few places per team, a
 * quick match), then to the nearest px.
 */
function rowsShifted(idx: PortraitIndex, c: HTMLCanvasElement, ps: Place[]): Place[] {
  const probe = ps.filter((p) => p.index === 0 || p.index === 3 || p.index === 6);
  const at = (dy: number) => readPlaces(idx, c, probe.map((p) => ({ ...p, y: p.y + dy })), true).reduce((a, t) => a + t.match.score, 0) / probe.length;
  let best = 0, bestS = at(0);
  for (let dy = -24; dy <= 24; dy += 4) { if (!dy) continue; const sc = at(dy); if (sc > bestS) { best = dy; bestS = sc; } }
  for (const dy of [best - 2, best - 1, best + 1, best + 2]) { const sc = at(dy); if (sc > bestS + 0.002) { best = dy; bestS = sc; } }
  return best ? ps.map((p) => ({ ...p, y: p.y + best })) : ps;
}

const pct = (x: number) => `${Math.round(Math.max(0, x) * 100)}%`;

/**
 * What went wrong with a screenshot, in a line (user 2026-12-09: say what it was taken for, whether anything matched,
 * which part failed; short and friendly). Nothing when it read fine.
 */
export function shotNote(shot: Pick<ReadShot, "kind" | "tiles">, found: Pick<Found, "info">): string | undefined {
  const i: FrameInfo = found.info;
  const hints: string[] = [];
  if (Math.min(i.w, i.h) < 400) hints.push(`it's small (${i.w} × ${i.h}): the original screenshot reads better`);
  else if (i.cropped) hints.push("it looks cut off: the whole screenshot reads best");
  if (shot.kind === "unknown") {
    const near = i.nearest && i.nearest.score >= 0.35 ? ` The closest was ${SCREEN_NAMES[i.nearest.kind]} (${pct(i.nearest.score)} alike).` : "";
    return `Couldn't tell which screen this is.${near}${hints.length ? ` Tip: ${hints.join("; ")}.` : ""} If it's one this can read, pick it above.`;
  }
  if (shot.kind === "details" || shot.kind === "rumbleDetails") return undefined;
  const units = shot.tiles.filter((t) => !t.empty);
  const how = i.via === "units" ? " (told by its unit places: its title wasn't recognized)" : "";
  if (!units.length) return `Taken for ${SCREEN_NAMES[shot.kind]}${how}, but no units matched.${hints.length ? ` Tip: ${hints.join("; ")}.` : " If it's another screen, pick it above."}`;
  const weak = units.filter((t) => t.match.score < 0.8).length;
  if (weak > units.length / 2) return `Taken for ${SCREEN_NAMES[shot.kind]}${how}; most units matched only weakly.${hints.length ? ` Tip: ${hints.join("; ")}.` : ""}`;
  return undefined;
}

/** Read one game frame as a given screen (or its detected one), numbers included. */
/**
 * `align`: move the rows to where the portraits fit (GP screens always): for a frame found by searching (src/import/frame.ts) or
 * a screen picked by the user. A frame found where it always was is read exactly as before (the readings were tuned on it).
 */
export async function readCanvas(idx: PortraitIndex, db: UnitDb | undefined, c: HTMLCanvasElement, name: string, force?: ScreenKind, found?: { kind: ScreenKind | "unknown"; score: number }, align = !!force): Promise<ReadShot> {
  const sc = force ? { kind: force, score: 1 } : found ? released(found) : screenOf(idx, c);
  const kind = sc.kind;
  const shot: ReadShot = { name, kind, kindScore: sc.score, tiles: [], preview: previewUrl(c), canvas: c };
  if (kind === "unknown") return shot;
  if (kind === "rumbleDetails" || kind === "details") {
    const page = await readPage(c, kind);
    shot.page = page.unit;
    let tile: ReadTile;
    if (kind === "details") {
      const [p] = places("details");
      const t = readPlaces(idx, c, [p!])[0]!;
      // the page's "No." is the unit's id: better than the small portrait when it's a known unit
      const no = page.unit.no;
      const byNo = no != null && db?.byId.has(no) ? no : undefined;
      tile = { ...t, crop: cropUrl(c, t.match), seen: page.seen, match: byNo != null ? { ...t.match, id: byNo, score: 1, alternatives: [{ id: t.match.id, score: t.match.score }, ...t.match.alternatives].filter((a) => a.id !== byNo) } : t.match };
    } else {
      const alts = db ? matchByName(db.all, page.unit) : [];
      const best = alts[0] ?? { id: 0, score: 0 };
      // the unit's art (left), as the review's picture
      const art = { x: 20, y: 160, size: 300 };
      tile = { x: art.x, y: art.y, size: art.size, group: "unit", index: 0, crop: cropUrl(c, art), seen: page.seen, match: { id: best.id, score: best.score, alternatives: alts.slice(1), ...art } };
    }
    shot.tiles = [tile];
    return shot;
  }
  let ps = kind === "box" ? boxPlaces(c, idx) : places(kind);
  if (GP_KINDS.includes(kind) || (align && TEAM_KINDS.includes(kind))) ps = rowsShifted(idx, c, ps);
  if (kind === "box" && powerUpShown(c)) ps = ps.filter((p) => !underPowerUp(p));
  if (kind === "box" && countShown(c)) ps = ps.filter((p) => !underCount(p));
  const tiles: ReadTile[] = readPlaces(idx, c, ps).map((t) => ({ ...t, crop: cropUrl(c, t.match) }));
  // an empty place's frame matches Bellamy (431) more than anything: taken as empty (user 2026-12-09)
  for (const t of tiles) if (t.match.id === EMPTY_LOOKALIKE) t.empty = true;
  // supporters (a box screenshot shows them) can't be on a Rumble team: left out (src/data/supportOnly.ts)
  for (const t of tiles) if (isSupportOnly(db?.byId.get(t.match.id))) t.empty = true;
  // Empty and hidden places all look alike: the same "unit" matched weakly at two or more places is a placeholder
  // (a team never has the same unit twice)
  const weak = new Map<number, number>();
  for (const t of tiles) if (t.match.score < 0.75) weak.set(t.match.id, (weak.get(t.match.id) ?? 0) + 1);
  for (const t of tiles) if (t.match.score < EMPTY || (t.match.score < 0.75 && (weak.get(t.match.id) ?? 0) >= 2)) t.empty = true;
  // GP: the leader pin, and hidden teams ("?" places)
  if (kind === "gpTeam" || kind === "gpOpponent") {
    const scores = tiles.map((t) => leaderScore(c, t));
    const k = scores.indexOf(Math.max(...scores));
    if (scores[k]! >= 1) tiles[k]!.leader = true;
    const hidden: string[] = [];
    for (const g of new Set(tiles.map((t) => t.group))) {
      const gt = tiles.filter((t) => t.group === g);
      if (kind === "gpOpponent" && gt.filter((t) => t.empty).length >= 6) { hidden.push(g); gt.forEach((t) => { t.hidden = true; t.empty = true; }); }
    }
    if (hidden.length) shot.hiddenGroups = hidden;
  }
  // Assault bosses show no level: only a good match counts
  for (const t of tiles) if (kind === "vsAssault" && t.group === "opponent" && t.match.score < 0.75) t.empty = true;
  for (const t of tiles) {
    if (t.empty) continue;
    const mine = !theirs(kind, t.group);
    t.seen = await readTile(c, t, { kind, mine });
    if (kind === "attackEdit") {
      const panel = await readEditPanel(c, t);
      t.seen = { ...t.seen, ...panel.seen, rumble: { ...t.seen.rumble, ...panel.seen.rumble } };
      if (panel.cost != null) t.cost = panel.cost;
    }
    // a unit tile always shows its level (bosses excepted): a weak match without one is an empty place
    const boss = kind === "vsAssault" && t.group === "opponent";
    // (GP teams are full: a fair match there is a unit even when its level didn't read, user's 2026-12-01 GP Team)
    if (!boss && t.match.score < (GP_KINDS.includes(kind) ? 0.7 : 0.8) && t.seen.level == null) t.empty = true;
    // the frame's edge of an empty place can read as a level ("max", "1"; 2026-12-09 checks of cropped and blurry
    // screenshots): on a team, a very weak match is empty anyway, and so is a weak one at level 1 (Rumble teams don't
    // bring level-1 units; a box does have them, so not there)
    if (!boss && TEAM_KINDS.includes(kind) && (t.match.score < 0.62 || (t.match.score < SURE && t.seen.level === 1))) t.empty = true;
  }
  shot.tiles = tiles;
  return shot;
}

/**
 * Read screenshots. One that doesn't open is skipped (`onSkip` says which and why) and the rest are read; the text
 * reader stopping (src/import/ocr.ts) ends it all with an error.
 */
export async function readImages(files: File[], db: UnitDb | undefined, onProgress?: (done: number, total: number) => void, onSkip?: (name: string, why: string) => void): Promise<ReadShot[]> {
  const idx = await loadPortraits();
  const out: ReadShot[] = [];
  for (const [i, f] of files.entries()) {
    let img: Awaited<ReturnType<typeof decodeImage>>;
    try { img = await decodeImage(f); } catch (e) {
      onSkip?.(f.name, e instanceof Error && e.message === DECODE_STALLED ? e.message : "it can't be opened as a picture");
      onProgress?.(i + 1, files.length);
      continue;
    }
    const { src, w, h } = img;
    // a cut-out is searched for slowly: only among the screens that can be read (GP isn't released yet)
    const found = findScreen(idx, src, w, h, FEATURES.gpImport ? TEAM_KINDS : TEAM_KINDS.filter((k) => !GP_KINDS.includes(k)));
    const shot = await readCanvas(idx, db, found.canvas, f.name, undefined, found, !found.info.asBefore);
    shot.note = shotNote(shot, found);
    if (shot.kind === "unknown") shot.refind = (kind) => frameAs(idx, src, w, h, kind);
    out.push(shot);
    onProgress?.(i + 1, files.length);
    await yieldToPage(); // let the page draw the progress
  }
  return out;
}

/**
 * Read a screen recording of the box scrolling by: frames every `step` seconds, each read as a box screen; every unit
 * (every copy of it: boxTrack.ts) is kept once, from the frame where it matched best, and its numbers are read from that frame afterwards. A unit
 * can be a stricter match than on a still (0.8): frames can be mid-scroll.
 */
export async function readVideo(file: File, opts: { db?: UnitDb; step?: number; onProgress?: (text: string) => void; signal?: { stopped: boolean } } = {}): Promise<ReadShot> {
  const idx = await loadPortraits();
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    const loaded = await videoEvent(v, "loadeddata", 30_000);
    if (loaded === "error") throw new Error("This video can't be read by the browser.");
    if (loaded === "timeout") throw new Error("The video didn't open. If it's in Google Photos or iCloud, let it download to the device first (open it once), then try again.");
    if (!Number.isFinite(v.duration) || v.duration <= 0) throw new Error("This video's length can't be read. Try saving it again from the screen recorder.");
    // a tile stays on screen ~2 s even at a quick scroll (the user's 80 s box video: ~280 px/s): every 0.2 s sees it
    // ~10 times, and the sharpest look is kept
    const step = opts.step ?? 0.2;
    const total = Math.max(1, Math.floor(v.duration / step));
    /** Per unit: its best place and a copy of that tile (with a margin) for reading the numbers later. */
    const best = new Map<string, { t: ReadTile; tile: HTMLCanvasElement; segment: number; frames: number }>();
    /** Copies of one unit are told apart by where each sits in the scrolled box (boxTrack.ts). */
    const tracker = new BoxTracker();
    /**
     * Per unit: the Limit Break badge's color on every frame it was seen (a favorite star fades in and out over the
     * badge, user 2026-11-24), and a copy of the tile where each color was clearest, for reading MAX / the number.
     * `bare`: frames where most tiles showed their badge (the star fades on every tile at once) but this one showed
     * none; `from` / `to`: when it was on screen. Either a few bare frames or more than a whole star cycle on screen
     * without a badge: a unit with no Limit Break badge (empty).
     */
    const badges = new Map<string, { white: number; gold: number; star: number; bare: number; from: number; to: number; clearest: Partial<Record<"white" | "gold", { v: number; tile: HTMLCanvasElement }>> }>();
    /**
     * Per unit: the Rumble key icon read on every frame it was seen, with its column (a box can hold two copies of a
     * unit, at different places with different keys: only the readings in the kept copy's column vote).
     */
    const keys = new Map<string, { x: number; key: KeyState }[]>();
    /** The favorite star's fade cycle (~2.75 s star, ~1.25 s badge; measured 2026-11-24) with a margin. */
    const STAR_CYCLE = 4.5;
    const copyTile = (c: HTMLCanvasElement, m: { x: number; y: number; size: number }) => {
      const tile = document.createElement("canvas");
      tile.width = m.size; tile.height = m.size;
      tile.getContext("2d")!.drawImage(c, m.x, m.y, m.size, m.size, 0, 0, m.size, m.size);
      return tile;
    };
    let preview = "";
    let frame: ReturnType<typeof videoFrame> | undefined;
    /** Frames skipped in a row because the browser didn't answer: a unit is seen ~10 times, so a few lost frames are fine. */
    let lost = 0;
    for (let k = 0; k <= total; k++) {
      if (opts.signal?.stopped) break;
      const at = Math.min(v.duration - 0.01, k * step);
      // one try, then once more (the second seek nudged so the browser can't take it as the same one), then skip it
      let seek = "timeout" as "ok" | "error" | "timeout";
      for (let attempt = 0; attempt < 2 && seek === "timeout"; attempt++) {
        v.currentTime = attempt ? Math.max(0, at - 0.03) : at;
        seek = await videoEvent(v, "seeked", 8_000);
      }
      if (seek === "error") throw new Error(VIDEO_FAILED);
      if (seek === "timeout") {
        if (++lost >= 5) throw new Error(VIDEO_FAILED);
        continue;
      }
      lost = 0;
      // the recording's bars, measured once (status / navigation bars stay put)
      frame ??= videoFrame(v, v.videoWidth, v.videoHeight);
      const c = toGameCanvas(v, v.videoWidth, v.videoHeight, frame);
      if (!preview) preview = previewUrl(c);
      const counted = countShown(c);
      const ps = boxPlaces(c, idx).filter((p) => !underPowerUp(p) && !(counted && underCount(p)));
      const tiles = readPlaces(idx, c, ps, true).filter((t) => t.match.score >= 0.6 && t.match.id !== EMPTY_LOOKALIKE);
      const looks = tiles.map((t) => lbBadgeLook(c, { ...t.match, group: "box", index: 0 }));
      // badges show on this frame (the stars are faded out): a tile with none here has none. Most tiles must show one:
      // a unit that isn't a favorite shows its badge all the time, while the others' stars are still up
      const shown = looks.filter((l) => l && l.color !== "star").length, starred = looks.filter((l) => l?.color === "star").length;
      const badgeFrame = shown >= 2 && shown > starred;
      const iids = tracker.next(tiles.map((t) => ({ id: t.match.id, col: t.index, y: t.match.y })));
      for (const [j, t] of tiles.entries()) {
        const iid = iids[j]!;
        const old = best.get(iid);
        if (!old || t.match.score > old.t.match.score) best.set(iid, { t: { ...t, crop: cropUrl(c, t.match) }, tile: copyTile(c, t.match), segment: tracker.segment, frames: (old?.frames ?? 0) + 1 });
        else old.frames++;
        const kl = keys.get(iid) ?? [];
        kl.push({ x: t.match.x, key: keyState(c, t.match) });
        keys.set(iid, kl);
        const look = looks[j];
        const b = badges.get(iid) ?? { white: 0, gold: 0, star: 0, bare: 0, from: v.currentTime, to: v.currentTime, clearest: {} };
        b.to = v.currentTime;
        if (badgeFrame && (!look || look.color === "star")) b.bare++;
        if (look) {
          b[look.color]++;
          if (look.color !== "star") {
            // clearest: the darkest disc (the star furthest out of the way)
            const v = look.dark;
            if (!b.clearest[look.color] || v > b.clearest[look.color]!.v) b.clearest[look.color] = { v, tile: copyTile(c, t.match) };
          }
        }
        badges.set(iid, b);
      }
      opts.onProgress?.(`Reading the video… ${Math.round(((k + 1) / (total + 1)) * 100)}% · ${best.size} units found`);
      await yieldToPage();
    }
    // every copy seen is its own box entry (user, 2026-11-30); a tile misread mid-scroll isn't a copy
    const kept = realCopies([...best.entries()].map(([key, x]) => ({ key, x, segment: x.segment, id: x.t.match.id, score: x.t.match.score, frames: x.frames })));
    const list = kept.map((k) => ({ ...k.x, key: k.key })).sort((a, b) => b.t.match.id - a.t.match.id || (a.key < b.key ? -1 : 1));
    const tiles: ReadTile[] = [];
    for (const [i, { t, tile, key: iid }] of list.filter((x) => !isSupportOnly(opts.db?.byId.get(x.t.match.id))).entries()) {
      if (opts.signal?.stopped) break;
      const seen = await readTile(tile, { x: 0, y: 0, size: tile.width, group: "box", index: i }, { kind: "box", mine: true, fast: true });
      // the badge from all the frames: a gold badge never looks white, so white seen twice wins (a fading star can
      // tint white letters gold); else gold seen twice; else a single sighting
      delete seen.lb; delete seen.lbNumber;
      // the key icon from all the frames (the kept frame's own reading on a tie)
      const key = voteKey((keys.get(iid) ?? []).map((r) => r.key));
      if (key) seen.key = key;
      const b = badges.get(iid);
      const color = !b ? undefined : b.white >= 2 ? "white" : b.gold >= 2 ? "gold" : b.white ? "white" : b.gold ? "gold" : undefined;
      const clear = color && b!.clearest[color];
      if (clear) {
        const lb = await lbBadge(clear.tile, { x: 0, y: 0, size: clear.tile.width, group: "box", index: i }, color);
        // three states only (user, 2026-11-30): the exact number is unreliable, so any badge that isn't a MAX is
        // taken as the usual max (white) or the max with the Limit Break key (gold), never a count in between
        if (lb) seen.lb = boxLb(lb.lb);
      } else if (b && (b.bare >= 3 || b.to - b.from >= STAR_CYCLE)) seen.lb = "empty";
      tiles.push({ ...t, group: "box", index: i, seen });
      if (i % 5 === 4 || i === list.length - 1) { opts.onProgress?.(`Reading levels and cotton candy… ${i + 1}/${list.length}`); await yieldToPage(); }
    }
    return { name: file.name, kind: "box", kindScore: 1, tiles, preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export { SCREEN_NAMES };
