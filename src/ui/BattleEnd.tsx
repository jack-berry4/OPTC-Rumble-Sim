import type { UnitInfo } from "./Tracker";
import { SvgThumb } from "./UnitThumb";
import { assaultMultiplier, assaultScore, defeatBonus, scoreParts, type AssaultOutcome, type AssaultSettings } from "../engine/assault";
import "./battleEnd.css";

/**
 * The end of a battle, from your (attacking) side, in screen units (the HUD's 1000 x 740 frame), with the game's own
 * art (public/game-ui/: the result logos, the parchment scroll of its "match decided" banner with the English client's
 * MATCH SET!! logo on it: until 2026-11-25 "BATTLE OVER!!" was written there, the art then being the Japanese client's).
 * The game's glow behind WIN!! is left out: it read as a stray cloud (user).
 *
 * - Pauses on: the battle clock stops for END_DUR while the field dims, the scroll unrolls with MATCH SET!!, then
 *   WIN!! or LOSE... drops in, then a result card slides up: both teams' portraits (KO'd units in
 *   greyscale), units left and damage dealt.
 * - Pauses off: WIN!! / LOSE... pops in over a lightly dimmed field with the reason and time under it.
 * Both stay up once the battle has ended. Assault Rumble has no WIN / LOSE: its score instead (AssaultEnd, below).
 */
export const END_DUR = 3.4;
const UI = "game-ui/";
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);

export interface EndUnit {
  uid: string; side: "atk" | "def"; alive: boolean; damageDealt: number;
  /** Assault Rumble's end (a UnitSummary has them): the boss's HP left, damage taken, when it broke / was KO'd. */
  hp?: number; maxHp?: number; damageTaken?: number; zeroAt?: number; koAt?: number; mainBoss?: boolean;
}

/** Assault Rumble: the battle's score parts and the score settings (the same ones the Battle panel's score uses). */
export interface EndAssault { outcome: AssaultOutcome; settings: AssaultSettings }

export function BattleEndOverlay(props: {
  win: boolean; reason: "wipe" | "timeout"; time: number; units: EndUnit[]; info: Map<string, UnitInfo>;
  width: number; height: number;
  /** Seconds into the ending (pauses on); undefined = the short ending (pauses off). */
  el?: number;
  /** Assault Rumble: no WIN / LOSE there, the score instead (user 2026-12-01). */
  assault?: EndAssault;
}) {
  if (props.assault) return <AssaultEnd {...props} assault={props.assault} />;
  const { win, width: W, height: H } = props;
  const full = props.el !== undefined;
  const el = props.el ?? 99;
  const why = props.reason === "wipe" ? (win ? "All enemies defeated" : "Your team was defeated") : "Time out";
  const sub = `${why} · ${props.time.toFixed(1)}s`;

  // logo: WIN!! 324 x 122 / LOSE... 356 x 108, drawn 1.35x
  const logo = win ? { href: "pirates_arena_result_txt_win.png", w: 324, h: 122 } : { href: "pirates_arena_result_logo_lose.png", w: 356, h: 108 };
  const k = 1.35, lw = logo.w * k, lh = logo.h * k;

  if (!full) {
    const cy = H * 0.42;
    return (
      <g className="battle-end" pointerEvents="none">
        <rect width={W} height={H} className="battle-end-veil light" />
        <g transform={`translate(${W / 2},${cy})`}>
          <g className="battle-end-pop">
            <image href={`${UI}${logo.href}`} x={-lw / 2} y={-lh / 2} width={lw} height={lh} />
          </g>
          <text y={lh / 2 + 46} className="battle-end-sub">{sub}</text>
        </g>
      </g>
    );
  }

  // 0 - 1.3 s: the scroll with MATCH SET!! (pirates_arena_battle_end.ssd: the logo 0.97 x the scroll's scale, 27 art px
  // above its middle)
  const scrollIn = easeOut(clamp01(el / 0.35));
  const scrollOut = clamp01((el - 1.15) / 0.2);
  // 1.3 s on: the logo drops in, then moves up for the result card at 2.2 s
  const logoP = clamp01((el - 1.3) / 0.25);
  const up = easeOut(clamp01((el - 2.2) / 0.4));
  const logoScale = logoP < 1 ? 1.7 - 0.7 * easeOut(logoP) : 1;
  const logoY = H * 0.4 - up * (H * 0.4 - 150);
  const cardP = easeOut(clamp01((el - 2.3) / 0.45));
  const sw = 522 * 1.3, sh = 145 * 1.3;
  return (
    <g className="battle-end" pointerEvents="none">
      <rect width={W} height={H} className="battle-end-veil" opacity={clamp01(el / 0.4)} />
      {scrollOut < 1 && (
        <g transform={`translate(${W / 2},${H * 0.42}) scale(${scrollIn},1)`} opacity={1 - scrollOut}>
          <image href={`${UI}pirates_arena_battle_end_scroll.png`} x={-sw / 2} y={-sh / 2} width={sw} height={sh} />
          <image href={`${UI}pirates_arena_battle_end_logo.png`} x={(-686 * 0.97 * 1.3) / 2} y={-27 * 1.3 - (176 * 0.97 * 1.3) / 2} width={686 * 0.97 * 1.3} height={176 * 0.97 * 1.3} />
        </g>
      )}
      {logoP > 0 && (
        <g transform={`translate(${W / 2},${logoY}) scale(${logoScale})`} opacity={logoP}>
          <image href={`${UI}${logo.href}`} x={-lw / 2} y={-lh / 2} width={lw} height={lh} />
        </g>
      )}
      {cardP > 0 && <ResultCard units={props.units} info={props.info} sub={sub} x={W / 2} y={H - 40 - (1 - cardP) * 60} opacity={cardP} />}
    </g>
  );
}

/** Two rows, your team over the opponent: portraits (KO'd in greyscale), units left and damage dealt. */
function ResultCard(props: { units: EndUnit[]; info: Map<string, UnitInfo>; sub: string; x: number; y: number; opacity: number }) {
  const cw = 640, rowH = 92, ch = 2 * rowH + 56;
  const sz = 64;
  const row = (side: "atk" | "def", y: number) => {
    const list = props.units.filter((u) => u.side === side);
    const left = list.filter((u) => u.alive).length;
    const dmg = list.reduce((s, u) => s + u.damageDealt, 0);
    return (
      <g transform={`translate(0,${y})`}>
        <text x={18} y={22} className={`battle-end-team battle-end-team-${side}`}>{side === "atk" ? "YOUR TEAM" : "OPPONENT"}</text>
        <text x={cw - 18} y={22} className="battle-end-stat" textAnchor="end">{`${left} left · ${Math.round(dmg).toLocaleString("en-US")} damage`}</text>
        {list.map((u, n) => {
          const i = props.info.get(u.uid);
          if (!i) return null;
          const x = 18 + n * (sz + 8);
          return (
            <g key={u.uid} className={u.alive ? undefined : "bench-ko"}>
              <SvgThumb id={i.unitId} size={sz} x={x} y={30} />
              <rect x={x} y={30} width={sz} height={sz} rx={6} className={`thumb-frame thumb-frame-${side}`} />
            </g>
          );
        })}
      </g>
    );
  };
  return (
    <g transform={`translate(${props.x - cw / 2},${props.y - ch})`} opacity={props.opacity}>
      <rect width={cw} height={ch} className="battle-end-card" />
      {row("atk", 10)}
      {row("def", 10 + rowH)}
      <text x={cw / 2} y={ch - 16} className="battle-end-sub small">{props.sub}</text>
    </g>
  );
}

const fmt = (v: number) => Math.round(v).toLocaleString("en-US");
/** A multiplier as the Battle panel's score shows it (x2.50). */
const fmtMult = (m: number) => `×${m.toFixed(2)}`;
/** A score part's label for a chip: up to its first bracket ("Assault Lv 10 (max)" -> "Assault Lv 10"), cut to fit. */
const chipLabel = (l: string) => {
  const s = l.split(" (")[0]!.trim();
  return s.length > 22 ? `${s.slice(0, 21).trimEnd()}…` : s;
};

/**
 * The score in the game's Assault result digits (public/game-ui/assault_rumble_result_score_*), centered on cx, its
 * top at y. Spacing as the in-battle Damage Score (GameHud DamageScore, measured at 1.30 x the art), scaled to `s`.
 */
function ScoreDigits(props: { value: number; s: number; cx: number; y: number }) {
  const { s } = props;
  const k = s / 1.3;
  const text = Math.max(0, Math.floor(props.value)).toLocaleString("en-US");
  const glyphs: { href: string; x: number; y: number; w: number; h: number }[] = [];
  let x = 0, prev = 0;
  for (const ch of text) {
    if (ch === ",") {
      const c = 0.55 * k;
      glyphs.push({ href: "comma", x: prev + 44 * k - 2 * c, y: props.y + 48 * s + 4 * k - 50 * c, w: 26 * c, h: 51 * c });
      x += 12 * k;
      continue;
    }
    glyphs.push({ href: `num_${ch}`, x, y: props.y, w: 42 * s, h: 51 * s });
    prev = x;
    x += 41 * k;
  }
  const shift = props.cx - (prev + 40 * s) / 2;
  return (
    <g aria-label={`Score ${text}`}>
      {glyphs.map((g, i) => <image key={i} href={`${UI}assault_rumble_result_score_${g.href}.png`} x={g.x + shift} y={g.y} width={g.w} height={g.h} />)}
    </g>
  );
}

/**
 * Assault Rumble's end: the game has no win or lose there, only the score (user 2026-12-01). Same timing as the
 * Rumble ending: the scroll with MATCH SET!!, then the score counts up where WIN!! / LOSE... would drop in, then a card
 * with how it was made: your team (HP left = the life score), the bosses (when each broke, HP left, damage taken = the
 * damage score), (damage + life) and each multiplier with what it comes from, and the total. Worked out with the
 * engine's own score functions and the Battle panel's settings, so it is the same number as the score shown above the
 * replay. Pauses off: the score over a lightly dimmed field with the sum under it.
 */
function AssaultEnd(props: {
  reason: "wipe" | "timeout"; time: number; units: EndUnit[]; info: Map<string, UnitInfo>;
  width: number; height: number; el?: number; assault: EndAssault;
}) {
  const { width: W, height: H } = props;
  const { outcome: o, settings } = props.assault;
  const score = assaultScore(o, settings);
  const full = props.el !== undefined;
  const el = props.el ?? 99;
  const why = props.reason === "wipe" ? "Your team was defeated" : "Time up";
  const sub = `${why} · ${props.time.toFixed(1)}s`;

  if (!full) {
    const cy = H * 0.4;
    return (
      <g className="battle-end" pointerEvents="none">
        <rect width={W} height={H} className="battle-end-veil light" />
        <g className="battle-end-pop">
          <text x={W / 2} y={cy - 52} className="ar-end-title">ASSAULT SCORE</text>
          <ScoreDigits value={score} s={1.5} cx={W / 2} y={cy - 38} />
        </g>
        <text x={W / 2} y={cy + 80} className="battle-end-sub">
          {`(${fmt(o.damage)} + ${fmt(o.life)}) ×${+assaultMultiplier(o, settings).toFixed(4)}`}
        </text>
        <text x={W / 2} y={cy + 112} className="battle-end-sub small ar-end-on-field">{sub}</text>
      </g>
    );
  }

  // 0 - 1.3 s: the scroll with MATCH SET!! (as BattleEndOverlay)
  const scrollIn = easeOut(clamp01(el / 0.35));
  const scrollOut = clamp01((el - 1.15) / 0.2);
  // 1.3 s on: the score drops in and counts up, then moves up for the card at 2.2 s
  const logoP = clamp01((el - 1.3) / 0.25);
  const count = easeOut(clamp01((el - 1.3) / 0.8));
  const up = easeOut(clamp01((el - 2.2) / 0.4));
  const logoScale = logoP < 1 ? 1.7 - 0.7 * easeOut(logoP) : 1;
  const cardH = AR_CARD_H, cardBottom = H - 14;
  const logoY = H * 0.4 - up * (H * 0.4 - (cardBottom - cardH - 62));
  const cardP = easeOut(clamp01((el - 2.3) / 0.45));
  const sw = 522 * 1.3, sh = 145 * 1.3;
  return (
    <g className="battle-end" pointerEvents="none">
      <rect width={W} height={H} className="battle-end-veil" opacity={clamp01(el / 0.4)} />
      {scrollOut < 1 && (
        <g transform={`translate(${W / 2},${H * 0.42}) scale(${scrollIn},1)`} opacity={1 - scrollOut}>
          <image href={`${UI}pirates_arena_battle_end_scroll.png`} x={-sw / 2} y={-sh / 2} width={sw} height={sh} />
          <image href={`${UI}pirates_arena_battle_end_logo.png`} x={(-686 * 0.97 * 1.3) / 2} y={-27 * 1.3 - (176 * 0.97 * 1.3) / 2} width={686 * 0.97 * 1.3} height={176 * 0.97 * 1.3} />
        </g>
      )}
      {logoP > 0 && (
        <g transform={`translate(${W / 2},${logoY}) scale(${logoScale})`} opacity={logoP}>
          <text y={-46} className="ar-end-title">ASSAULT SCORE</text>
          <ScoreDigits value={score * count} s={1.5} cx={0} y={-36} />
        </g>
      )}
      {cardP > 0 && (
        <AssaultCard units={props.units} info={props.info} assault={props.assault} score={score} sub={sub}
          x={W / 2} y={cardBottom - (1 - cardP) * 60} opacity={cardP} />
      )}
    </g>
  );
}

const AR_CARD_W = 940, AR_ROW_H = 86, AR_CARD_H = 2 * AR_ROW_H + 212;

/** The Assault result card: both teams, then (damage + life) x each multiplier = the score. */
function AssaultCard(props: {
  units: EndUnit[]; info: Map<string, UnitInfo>; assault: EndAssault; score: number; sub: string;
  x: number; y: number; opacity: number;
}) {
  const { outcome: o, settings } = props.assault;
  const cw = AR_CARD_W, ch = AR_CARD_H, pad = 18, sz = 60;
  const mine = props.units.filter((u) => u.side === "atk");
  const bosses = props.units.filter((u) => u.side === "def");
  const broke = (b: EndUnit) => b.zeroAt ?? (!b.alive ? b.koAt : undefined);
  const broken = bosses.filter((b) => broke(b) !== undefined || !b.alive);
  // defeated: when the last boss broke
  const defeatedAt = o.defeated ? Math.max(...bosses.map((b) => broke(b) ?? 0)) : undefined;
  const bossStat = o.defeated
    ? `Defeated${defeatedAt ? ` at ${defeatedAt.toFixed(1)}s` : ""}`
    : `${broken.length} of ${bosses.length} broken`;

  // the multipliers, as the Battle panel's score lists them; the defeat bonus missed shows greyed out
  const parts = scoreParts(o, settings).map((p) => ({
    value: fmtMult(p.mult),
    label: chipLabel(p.label),
    note: /^Defeat/.test(p.label) ? (o.firstBreakAt !== undefined ? `1st break ${o.firstBreakAt.toFixed(1)}s` : undefined) : undefined,
    off: false,
  }));
  const hasDefeat = settings.custom ? settings.modifiers.some((x) => x.enabled && x.when === "defeat") : true;
  if (!o.defeated && hasDefeat) {
    parts.splice(1, 0, {
      value: "×1.00", label: "Not defeated", off: true,
      note: o.firstBreakAt !== undefined ? `${fmtMult(defeatBonus(o.firstBreakAt))} if all had broken` : "no defeat bonus",
    });
  }
  const mult = assaultMultiplier(o, settings);

  const teamRow = (side: "atk" | "def", y: number) => {
    const list = side === "atk" ? mine : bosses;
    const left = list.filter((u) => u.alive).length;
    return (
      <g transform={`translate(0,${y})`}>
        <text x={pad} y={20} className={`battle-end-team battle-end-team-${side}`}>{side === "atk" ? "YOUR TEAM" : "BOSS TEAM"}</text>
        <text x={cw - pad} y={20} className="battle-end-stat" textAnchor="end">
          {side === "atk" ? `${left} left · life score ${fmt(o.life)}` : `${bossStat} · damage score ${fmt(o.damage)}`}
        </text>
        {list.map((u, n) => {
          const i = props.info.get(u.uid);
          if (!i) return null;
          // your units side by side; each boss with its own numbers to the right of the portrait
          const x = side === "atk" ? pad + n * (sz + 8) : pad + n * Math.min(226, (cw - 2 * pad) / Math.max(1, list.length));
          const b = broke(u);
          return (
            <g key={u.uid} className={side === "atk" && !u.alive ? "bench-ko" : undefined}>
              <SvgThumb id={i.unitId} size={sz} x={x} y={28} />
              <rect x={x} y={28} width={sz} height={sz} rx={6} className={`thumb-frame thumb-frame-${side}`} />
              {side === "def" && (
                <g className="ar-end-boss">
                  <text x={x + sz + 8} y={44} className={b !== undefined ? "ar-end-break" : undefined}>
                    {b !== undefined ? (u.zeroAt !== undefined ? `Break ${b.toFixed(1)}s` : `KO ${b.toFixed(1)}s`) : `${fmt(u.hp ?? 0)} HP left`}
                  </text>
                  <text x={x + sz + 8} y={64} className="ar-end-dim">{`${fmt(u.damageTaken ?? 0)} dmg`}</text>
                  {u.maxHp ? <text x={x + sz + 8} y={84} className="ar-end-dim">{`of ${fmt(u.maxHp)} HP`}</text> : null}
                </g>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  // the sum: damage + life
  const sumY = 2 * AR_ROW_H + 26;
  // the multiplier chips, all one width, centered
  const chipsY = sumY + 30, chipH = 66, gap = 10;
  const chipW = Math.min(190, (cw - 2 * pad - gap * (parts.length - 1)) / Math.max(1, parts.length));
  const chipsX = (cw - (chipW * parts.length + gap * (parts.length - 1))) / 2;
  const totalY = chipsY + chipH + 34;
  return (
    <g transform={`translate(${props.x - cw / 2},${props.y - ch})`} opacity={props.opacity}>
      <rect width={cw} height={ch} className="battle-end-card ar-end-card" />
      {teamRow("atk", 8)}
      {teamRow("def", 8 + AR_ROW_H)}
      <line x1={pad} x2={cw - pad} y1={sumY - 22} y2={sumY - 22} className="ar-end-rule" />
      <text x={cw / 2} y={sumY} className="ar-end-sum">
        <tspan className="ar-end-key">DAMAGE </tspan>{fmt(o.damage)}
        <tspan className="ar-end-op"> + </tspan>
        <tspan className="ar-end-key">LIFE </tspan>{fmt(o.life)}
        <tspan className="ar-end-op"> = </tspan>{fmt(o.damage + o.life)}
      </text>
      {parts.map((p, n) => {
        const x = chipsX + n * (chipW + gap);
        return (
          <g key={n} transform={`translate(${x},${chipsY})`} className={p.off ? "ar-end-chip off" : "ar-end-chip"}>
            <rect width={chipW} height={chipH} rx={8} />
            <text x={chipW / 2} y={26} className="ar-end-mult">{p.value}</text>
            <text x={chipW / 2} y={44} className="ar-end-chip-label">{p.label}</text>
            {p.note && <text x={chipW / 2} y={59} className="ar-end-chip-note">{p.note}</text>}
          </g>
        );
      })}
      <text x={cw / 2} y={totalY} className="ar-end-sum">
        {fmt(o.damage + o.life)}<tspan className="ar-end-op"> ×{+mult.toFixed(4)} = </tspan>
        <tspan className="ar-end-total">{fmt(props.score)}</tspan>
      </text>
      <text x={cw / 2} y={ch - 12} className="battle-end-sub small">{props.sub}</text>
    </g>
  );
}
