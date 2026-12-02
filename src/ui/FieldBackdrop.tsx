import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cellPos, inField, type Cell, type Vec } from "../engine/grid";
import type { Side } from "../engine/types";
import { fetchJson } from "../data/fetchData";
import { distinctPoses, poseAt, spriteAt, type Layer, type Layout, type Placed } from "./fieldAnim";

/**
 * The replay field's background: the game's own battle map rebuilt from the game's art, plus a marker on every tile
 * a unit can stand on.
 *
 * - Pirate Rumble (and Grand Party): the market plaza. `scripts/build_field_art.py` builds it from the game's own
 *   layout file and atlases in "Background Images/" into `public/game-art/plaza/` (`layout.json`): the map's cells in
 *   the game's draw order, the crowd groups and torches swapping poses / flames on the game's 0.4 s loop.
 * - Assault Rumble: the lava field every season uses (user, 2026-11-25). `scripts/build_assault_art.py` builds it into
 *   `public/game-art/assault/`: the game's far and near layers as images, their lava strips flowing as in the game.
 *
 * Without them the field stays plain.
 *
 * Coordinates are game pixels at battle start (the grid's frame, see engine/grid.ts). Tile positions are where a
 * unit's HP bar sits; its feet are GROUND_DY lower.
 */

/** Feet below the HP bar at battle-start zoom (MEASURED, run 1: 140 for Buggy's crew, 181 for the taller Pacifistas). */
export const GROUND_DY = 145;

/** Start tiles (i, j) by slot 1-5, docs/SIMULATOR_HANDOFF.md section 3. */
const START: Record<Side, Cell[]> = {
  atk: [{ i: 1, j: -1 }, { i: 2, j: -1 }, { i: 3, j: -1 }, { i: 2, j: 0 }, { i: 0, j: 0 }],
  def: [{ i: 3, j: -1 }, { i: 2, j: -1 }, { i: 1, j: -1 }, { i: 0, j: 0 }, { i: 2, j: 0 }],
};

const ART = "game-art/";
/** The game's battle maps: Pirate Rumble's market plaza (also used for Grand Party) and Assault Rumble's lava field. */
export type FieldMap = "plaza" | "assault";
const LAYOUTS: Record<FieldMap, string> = { plaza: "layout.json", assault: "assault/layout.json" };
const layoutPromises = new Map<FieldMap, Promise<Layout | null>>();
function loadLayout(map: FieldMap): Promise<Layout | null> {
  let p = layoutPromises.get(map);
  if (!p) {
    p = fetchJson<Layout>(ART + LAYOUTS[map]).catch(() => null);
    layoutPromises.set(map, p);
  }
  return p;
}

function tiles(side: Side): { c: Cell; p: Vec; slot: number }[] {
  const out: { c: Cell; p: Vec; slot: number }[] = [];
  for (let i = -12; i <= 16; i++) {
    for (let j = -10; j <= 10; j++) {
      const p = cellPos(side, { i, j });
      if (!inField(p)) continue;
      const slot = START[side].findIndex((s) => s.i === i && s.j === j) + 1;
      out.push({ c: { i, j }, p: { x: p.x, y: p.y + GROUND_DY }, slot });
    }
  }
  return out;
}
const TILES = { atk: tiles("atk"), def: tiles("def") };

/** Additive blending (the lights, the sparkles): the browser's own "plus-lighter", "screen" is the near enough fallback. */
const ADD_BLEND = typeof CSS !== "undefined" && CSS.supports?.("mix-blend-mode", "plus-lighter") ? "plus-lighter" : "screen";

/** The art's layers, back to front. Built once per layout: the clock below moves them by changing attributes, it never re-renders them. */
function Art({ layout, animate, at }: { layout: Layout; animate: boolean; at?: number }) {
  const root = useRef<SVGGElement>(null);
  // Every layer is one child of the group (poses: a group of images, one per picture). The animators find their
  // elements here; `t` is seconds on the animation clock.
  useLayoutEffect(() => {
    const g = root.current;
    if (!g) return;
    const fps = layout.fps ?? 45;
    const tick: ((t: number) => void)[] = [];
    (layout.layers ?? []).forEach((l, n) => {
      const el = g.querySelector(`[data-l="${n}"]`);
      if (!el) return;
      if ("frames" in l) {
        const { seq } = distinctPoses(l.frames);
        const kids = Array.from(el.children);
        let shown = -2;
        tick.push((t) => {
          const i = seq[poseAt(seq.length, l.frameS, l.phase, t)]!;
          if (i === shown) return;
          kids[shown]?.setAttribute("display", "none");
          kids[i]?.removeAttribute("display");
          shown = i;
        });
      } else if (l.sprite) {
        let last = "";
        tick.push((t) => {
          const st = spriteAt(l.runs, Math.floor(t * fps) % l.loop);
          const key = st ? `${st.a.toFixed(3)}|${st.s.toFixed(3)}` : "";
          if (key === last) return;
          last = key;
          if (!st) return void el.setAttribute("display", "none");
          el.removeAttribute("display");
          el.setAttribute("opacity", st.a.toFixed(3));
          if (l.pivot) el.setAttribute("transform", `translate(${l.pivot[0]} ${l.pivot[1]}) scale(${st.s.toFixed(3)}) translate(${-l.pivot[0]} ${-l.pivot[1]})`);
        });
      } else if (l.scroll) {
        const { dx, dy, period } = l.scroll;
        tick.push((t) => {
          const f = (t / period) % 1;
          el.setAttribute("transform", `translate(${(dx * f).toFixed(2)} ${(dy * f).toFixed(2)})`);
        });
      }
    });
    (layout.sprites ?? []).forEach((s, n) => {
      const kids = Array.from(g.querySelector(`[data-s="${n}"]`)?.children ?? []);
      const { seq } = distinctPoses(s.frames);
      let shown = -2;
      tick.push((t) => {
        const i = seq[poseAt(seq.length, s.frameS, s.phase, t)]!;
        if (i === shown) return;
        kids[shown]?.setAttribute("display", "none");
        kids[i]?.removeAttribute("display");
        shown = i;
      });
    });
    const draw = (t: number) => tick.forEach((f) => f(t));
    draw(at ?? 0); // before the first paint: the rest pose (or the clock's given time)
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (at !== undefined || !animate || reduced || !tick.length) return;
    let raf = 0;
    let last = -1;
    let seen = true;
    const t0 = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const t = (now - t0) / 1000;
      if (!seen || t - last < 1 / 60 - 0.003) return; // not while off screen; no faster than 60 a second on 90 / 120 Hz screens
      last = t;
      draw(t);
    };
    raf = requestAnimationFrame(loop);
    const watch = typeof IntersectionObserver === "function" && g.ownerSVGElement ? new IntersectionObserver((e) => { seen = e[e.length - 1]!.isIntersecting; }) : null;
    watch?.observe(g.ownerSVGElement!);
    return () => {
      cancelAnimationFrame(raf);
      watch?.disconnect();
    };
  }, [layout, animate, at]);

  const img = (p: Placed, key?: string | number, extra?: object) => <image key={key} href={ART + p.href} x={p.x} y={p.y} width={p.w} height={p.h} {...extra} />;
  return (
    <g ref={root}>
      {layout.image && img(layout.image)}
      {layout.layers?.map((l: Layer, n) => {
        if ("frames" in l) {
          const { uniq } = distinctPoses(l.frames);
          return <g key={n} data-l={n}>{uniq.map((p, k) => img(p, k, { display: "none" }))}</g>;
        }
        if (l.sprite) return img(l, n, { "data-l": n, display: "none", ...(l.add ? { style: { mixBlendMode: ADD_BLEND } } : {}) });
        return img(l, n, { "data-l": n });
      })}
      {layout.sprites.map((s, n) => (
        <g key={`s${n}`} data-s={n}>{distinctPoses(s.frames).uniq.map((p, k) => img(p, k, { display: "none" }))}</g>
      ))}
    </g>
  );
}

export const FieldBackdrop = memo(function FieldBackdrop(props: {
  showTiles: boolean; animate: boolean;
  /** Tile markers' opacity, 0-1. */
  tileOpacity?: number;
  /** false: no map art, just the plain field color. */
  showArt?: boolean;
  /** Which battle map (default: Pirate Rumble's). */
  map?: FieldMap;
  /** Freeze the animation at this many seconds (for stills and tests; otherwise it runs on its own clock). */
  at?: number;
}) {
  const showArt = props.showArt ?? true;
  const map = props.map ?? "plaza";
  const [layout, setLayout] = useState<Layout | null>(null);
  useEffect(() => {
    let live = true;
    setLayout(null);
    void loadLayout(map).then((l) => live && setLayout(l));
    return () => {
      live = false;
    };
  }, [map]);

  return (
    <g className="backdrop" aria-hidden="true">
      {layout && showArt && <Art layout={layout} animate={props.animate} at={props.at} />}
      {props.showTiles && (props.tileOpacity ?? 1) > 0 && <g opacity={props.tileOpacity ?? 1}>{(["atk", "def"] as const).map((side) => (
        <g key={side} className={`bd-tiles bd-tiles-${side}`}>
          {TILES[side].map((t) => (
            <ellipse key={`${t.c.i},${t.c.j}`} cx={t.p.x} cy={t.p.y} rx={t.slot ? 22 : 14} ry={t.slot ? 9 : 6}
              className={t.slot ? "bd-tile bd-start" : "bd-tile"}>
              <title>{`${side === "atk" ? "Your" : "Enemy"} tile (${t.c.i}, ${t.c.j})${t.slot ? ` — slot ${t.slot} start` : ""}`}</title>
            </ellipse>
          ))}
        </g>
      ))}</g>}
    </g>
  );
});
