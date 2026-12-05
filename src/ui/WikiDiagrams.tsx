/**
 * The wiki's small drawings, named in the pages as `::diagram <name>`. Plain SVG in the site's colors (CSS variables),
 * sized to read at phone width.
 */
import { GRID_ORIGIN, GRID_U, GRID_W, FIELD_CENTER, RADIAL_TILES } from "../engine/grid";

const START = {
  atk: [[1, -1], [2, -1], [3, -1], [2, 0], [0, 0]],
  def: [[3, -1], [2, -1], [1, -1], [0, 0], [2, 0]],
} as const;

/** A tile's center in game px (src/engine/grid.ts): the enemy's grid is yours turned half a circle. */
function tile(side: "atk" | "def", i: number, j: number) {
  const x = GRID_ORIGIN.x + i * GRID_U.x + j * GRID_W.x;
  const y = GRID_ORIGIN.y + i * GRID_U.y + j * GRID_W.y;
  return side === "atk" ? { x, y } : { x: 2 * FIELD_CENTER.x - x, y: 2 * FIELD_CENTER.y - y };
}

/** Starting tiles of both teams. */
function Formation() {
  // game px 100..980 x 540..790, scaled to a 360-wide drawing
  const x0 = 110, y0 = 545, k = 360 / 860;
  const P = (p: { x: number; y: number }) => ({ x: (p.x - x0) * k, y: (p.y - y0) * k + 18 });
  return (
    <svg viewBox="0 0 360 128" role="img" aria-label="Starting tiles: your slots 1 to 5 on the left, the opponent's mirrored on the right">
      <line x1={180} x2={180} y1={22} y2={108} className="wd-grid" strokeDasharray="3 3" />
      {(["atk", "def"] as const).map((side) => START[side].map(([i, j], s) => {
        const p = P(tile(side, i, j));
        return (
          <g key={side + s}>
            <circle cx={p.x} cy={p.y} r={10} className={side === "atk" ? "wd-atk" : "wd-def"} />
            <text x={p.x} y={p.y + 4} textAnchor="middle" className="wd-num">{s + 1}</text>
          </g>
        );
      }))}
      <text x={4} y={11} className="wd-label">Your team</text>
      <text x={356} y={11} textAnchor="end" className="wd-label">Opponent</text>
      <text x={180} y={124} textAnchor="middle" className="wd-small">numbers: field slots 1-5 (bench units enter on these tiles)</text>
    </svg>
  );
}

/** The beat loop: a turn every 1.526 s, the next unit locked in a beat ahead from gauge + 1 s. */
function Beat() {
  const W = 360, left = 16, span = 330, beats = [0, 1, 2, 3];
  const X = (b: number) => left + (b / 3) * span;
  return (
    <svg viewBox={`0 0 ${W} 120`} role="img" aria-label="A turn every 1.526 seconds; right after each beat the next unit is locked in from its gauge plus 1 second of growth">
      <line x1={left} x2={left + span} y1={60} y2={60} className="wd-axis" />
      {beats.map((b) => (
        <g key={b}>
          <line x1={X(b)} x2={X(b)} y1={52} y2={68} className="wd-tick" />
          <text x={X(b)} y={84} textAnchor="middle" className="wd-small">{b ? `${(b * 1.526).toFixed(3)} s` : "0 s"}</text>
          <circle cx={X(b)} cy={60} r={5} className="wd-atk" />
        </g>
      ))}
      {beats.slice(0, 3).map((b) => (
        <g key={`l${b}`}>
          <path d={`M ${X(b) + 6} 44 Q ${(X(b) + X(b + 1)) / 2} 24 ${X(b + 1) - 6} 44`} className="wd-arrow" markerEnd="url(#wd-head)" />
        </g>
      ))}
      <defs>
        <marker id="wd-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" className="wd-headfill" />
        </marker>
      </defs>
      <text x={(X(0) + X(1)) / 2} y={18} textAnchor="middle" className="wd-small">locked: gauge + 1 s</text>
      <text x={(X(1) + X(2)) / 2} y={18} textAnchor="middle" className="wd-small">first free one goes</text>
      <text x={left} y={108} className="wd-label">a beat = one unit's turn</text>
    </svg>
  );
}

/** Damage taken vs DEF: 1 / (1 + DEF² / 50,000). */
function DefCurve() {
  const l = 34, t = 10, w = 310, h = 110, max = 1000;
  const X = (d: number) => l + (d / max) * w;
  const Y = (f: number) => t + (1 - f) * h;
  const f = (d: number) => 1 / (1 + (d * d) / 50000);
  const pts = Array.from({ length: 101 }, (_, n) => `${X(n * 10).toFixed(1)},${Y(f(n * 10)).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 360 150" role="img" aria-label="Damage taken falls from 100% at 0 DEF to 56% at 200, 17% at 500 and under 5% at 1,000">
      <line x1={l} x2={l + w} y1={t + h} y2={t + h} className="wd-axis" />
      <line x1={l} x2={l} y1={t} y2={t + h} className="wd-axis" />
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line x1={l} x2={l + w} y1={Y(v)} y2={Y(v)} className="wd-grid" />
          <text x={l - 4} y={Y(v) + 4} textAnchor="end" className="wd-small">{v * 100}%</text>
        </g>
      ))}
      {[0, 250, 500, 750, 1000].map((d) => (
        <text key={d} x={X(d)} y={t + h + 14} textAnchor="middle" className="wd-small">{d.toLocaleString("en-US")}</text>
      ))}
      <polyline points={pts} className="wd-line" />
      {[200, 500].map((d) => (
        <g key={d}>
          <circle cx={X(d)} cy={Y(f(d))} r={3} className="wd-atk" />
          <text x={X(d) + 6} y={Y(f(d)) - 5} className="wd-small">{Math.round(f(d) * 100)}%</text>
        </g>
      ))}
      <text x={l + w} y={t + h + 28} textAnchor="end" className="wd-label">DEF</text>
      <text x={l + 4} y={t + 2} className="wd-label" dominantBaseline="hanging">damage taken</text>
    </svg>
  );
}

/** The radial special ranges, drawn around the special's target at the same scale as a tile. */
function Ranges() {
  const cx = 180, cy = 112, k = 30; // 1 tile = 30 drawing px
  const rings = [
    { n: "small", r: RADIAL_TILES.small, cls: "wd-ring wd-ring1" },
    { n: "medium", r: RADIAL_TILES.medium, cls: "wd-ring wd-ring2" },
    { n: "large", r: RADIAL_TILES.large, cls: "wd-ring wd-ring3" },
  ];
  return (
    <svg viewBox="0 0 360 232" role="img" aria-label="Radial special ranges around the target: small 1.2 tiles, medium 2.3 tiles, large 3.6 tiles">
      {[...rings].reverse().map((g) => <circle key={g.n} cx={cx} cy={cy} r={g.r * k} className={g.cls} />)}
      {rings.map((g, n) => (
        <g key={g.n}>
          <line x1={cx} y1={cy} x2={cx + g.r * k * 0.7071} y2={cy - g.r * k * 0.7071} className="wd-tick" strokeDasharray="2 2" />
          <text x={cx + g.r * k * 0.7071 + 3} y={cy - g.r * k * 0.7071 + (n ? 0 : 10)} className="wd-small">{g.n} {g.r}</text>
        </g>
      ))}
      <circle cx={cx} cy={cy} r={9} className="wd-def" />
      <text x={cx} y={cy + 4} textAnchor="middle" className="wd-num">T</text>
      <line x1={8} x2={8 + k} y1={222} y2={222} className="wd-axis" />
      <text x={8 + k + 6} y={225} className="wd-small">= 1 tile</text>
      <text x={8} y={12} className="wd-label">T = the special's target</text>
      <text x={352} y={225} textAnchor="end" className="wd-small">radius in tiles</text>
    </svg>
  );
}

/** Knock-back: where the target can land. Schematic. */
function Knockback() {
  return (
    <svg viewBox="0 0 360 140" role="img" aria-label="A knocked-back unit lands either one tile straight back, about 5 times in 13, or two rows back, about 8 times in 13">
      <defs>
        <marker id="wd-head2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" className="wd-headfill" />
        </marker>
      </defs>
      <circle cx={40} cy={50} r={11} className="wd-atk" />
      <text x={40} y={54} textAnchor="middle" className="wd-num">A</text>
      <circle cx={140} cy={50} r={11} className="wd-def" />
      <text x={140} y={54} textAnchor="middle" className="wd-num">T</text>
      <line x1={53} y1={50} x2={125} y2={50} className="wd-arrow" markerEnd="url(#wd-head2)" />
      <text x={90} y={42} textAnchor="middle" className="wd-small">hit</text>
      <circle cx={240} cy={50} r={11} className="wd-ghost" />
      <path d="M 154 50 L 224 50" className="wd-arrow" markerEnd="url(#wd-head2)" />
      <text x={240} y={80} textAnchor="middle" className="wd-label">1 tile back</text>
      <text x={240} y={93} textAnchor="middle" className="wd-small">about 5 in 13</text>
      <circle cx={320} cy={112} r={11} className="wd-ghost" />
      <path d="M 150 60 Q 230 128 304 112" className="wd-arrow" markerEnd="url(#wd-head2)" />
      <text x={228} y={134} textAnchor="middle" className="wd-label">or 2 rows back</text>
      <text x={320} y={92} textAnchor="middle" className="wd-small">about 8 in 13</text>
      <text x={8} y={100} className="wd-small">A = attacker, T = target</text>
      <text x={8} y={113} className="wd-small">dashed = where T can land</text>
    </svg>
  );
}

/** How the list for the next beat skips a unit that can't act. Example numbers. */
function Queue() {
  const rows = [
    { slot: "Unit B", v: 172, tag: "under attack: skipped", cls: "wd-def", dim: true },
    { slot: "Unit D", v: 150, tag: "goes next beat", cls: "wd-atk", dim: false },
    { slot: "Unit A", v: 118, tag: "after that", cls: "wd-atk", dim: false },
    { slot: "Unit C", v: 90, tag: "", cls: "wd-atk", dim: false },
  ];
  const l = 54, k = 1.2;
  return (
    <svg viewBox="0 0 360 142" role="img" aria-label="Units sorted by gauge plus 1 second; the first one that can act goes, a unit under attack is skipped and keeps its gauge">
      <text x={l} y={11} className="wd-label">gauge + 1 s of growth (example)</text>
      {rows.map((r, n) => {
        const y = 22 + n * 28;
        return (
          <g key={r.slot} opacity={r.dim ? 0.55 : 1}>
            <text x={4} y={y + 14} className="wd-small">{r.slot}</text>
            <rect x={l} y={y} width={r.v * k} height={20} className={r.cls} />
            <text x={l + 5} y={y + 14} className="wd-num">{r.v}</text>
            <text x={l + r.v * k + 6} y={y + 14} className="wd-small">{r.tag}</text>
          </g>
        );
      })}
    </svg>
  );
}

export const DIAGRAMS: Record<string, () => JSX.Element> = { formation: Formation, beat: Beat, defcurve: DefCurve, ranges: Ranges, knockback: Knockback, queue: Queue };
