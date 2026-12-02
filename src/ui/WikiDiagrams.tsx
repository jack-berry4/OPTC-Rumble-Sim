/**
 * The wiki's small drawings, named in the pages as `::diagram <name>`. Plain SVG in the site's colors (CSS variables),
 * sized to read at phone width.
 */
import { GRID_ORIGIN, GRID_U, GRID_W, FIELD_CENTER } from "../engine/grid";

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

export const DIAGRAMS: Record<string, () => JSX.Element> = { formation: Formation, beat: Beat, defcurve: DefCurve };
