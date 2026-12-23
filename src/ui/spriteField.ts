/**
 * The animated-units mode (work in progress; user 2026-12-22: left out of Version 1.1.0). Its code (src/anim/,
 * src/ui/FieldBattleCanvas.tsx) and baked files (public/anim/) aren't in the public repo (scripts/publish-public.sh),
 * so they're found here by a glob that comes back empty without them, and loaded only when the mode is on. A production
 * build shows the mode only with VITE_ANIM_UNITS=1 (src/features.ts).
 */
import { lazy, type ComponentType } from "react";
import { FEATURES } from "../features";

type Player = { animIndex(): Promise<Set<number>>; loadUnitAnim(serverId: number): Promise<unknown> };
const loadPlayer = import.meta.glob("../anim/ssdPlayer.ts")["../anim/ssdPlayer.ts"];
const loadCanvas = import.meta.glob("./FieldBattleCanvas.tsx")["./FieldBattleCanvas.tsx"];

/** The mode can be offered: switched on and its code is here. */
export const spritesAvailable = FEATURES.animatedUnits && !!loadPlayer && !!loadCanvas;

let player: Promise<Player> | undefined;
const getPlayer = () => (player ??= loadPlayer!().then((m) => m as Player));

/** Server ids that have baked animations (none when the mode isn't available). */
export const animIndex = (): Promise<Set<number>> =>
  spritesAvailable ? getPlayer().then((m) => m.animIndex()).catch(() => new Set<number>()) : Promise.resolve(new Set<number>());

/** Loads (and caches) one unit's animation. */
export const loadUnitAnim = (serverId: number): Promise<unknown> => getPlayer().then((m) => m.loadUnitAnim(serverId));

/** The sprite layer, loaded on first use (its props: src/ui/FieldBattleCanvas.tsx). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const FieldBattleCanvas: ComponentType<any> = spritesAvailable
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ? lazy(() => loadCanvas!().then((m) => ({ default: (m as { FieldBattleCanvas: ComponentType<any> }).FieldBattleCanvas })))
  : () => null;
