/**
 * The one pool of simulator workers the whole page shares (2026-12-01): the win rate (src/ui/winRun.ts) and the team
 * generator (src/ui/genRun.ts) both measure battles here, so running both at once never uses more workers than the
 * device's budget; each gets a fair share (the next free worker goes to the run with the fewest jobs going).
 *
 * - Budget (`workerBudget`): one worker per CPU core, minus one for the page, at most 8; at most 2 on phones and
 *   tablets, and fewer with little memory (`navigator.deviceMemory`, Chromium only).
 * - Workers start when needed and stop after a while with nothing to do (each one holds the simulator code).
 * - Phones / tablets: no new job starts while the page is hidden (the jobs going finish; it goes on when you come
 *   back). Desktops keep going in the background. No new job starts while the page is being left (`pagehide`).
 */
import type { WorkerRequest, WorkerResponse } from "../sim.worker";
import { engineChoice } from "./engineChoice";
import type { WinRateSummary } from "../sim/simulate";

export interface DeviceInfo {
  /** Logical CPU cores (navigator.hardwareConcurrency). */
  cores?: number;
  /** Device memory in GB (navigator.deviceMemory: Chromium only, rounded, at most 8). */
  memory?: number;
  /** A phone or tablet (touch first). */
  mobile: boolean;
}

export const WORKERS_MAX = 8;

/** How many simulator workers this device runs at most. */
export function workerBudget(d: DeviceInfo): number {
  let n = Math.min(WORKERS_MAX, (d.cores || 4) - 1);
  if (d.mobile) n = Math.min(n, 2);
  if (d.memory !== undefined) {
    if (d.memory <= 2) n = Math.min(n, 1);
    else if (d.memory <= 4) n = Math.min(n, 2);
  }
  return Math.max(1, n);
}

/** This device (in the browser). */
export function deviceInfo(): DeviceInfo {
  if (typeof navigator === "undefined") return { mobile: false };
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches;
  const mobile = nav.userAgentData?.mobile ?? (coarse || /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent));
  return { cores: nav.hardwareConcurrency, memory: nav.deviceMemory, mobile };
}

/** The part of a Worker the pool uses (tests pass a fake). */
export interface WorkerLike {
  onmessage: ((ev: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  postMessage(m: WorkerRequest): void;
  terminate(): void;
}

export type SimRequest = Omit<WorkerRequest, "id">;
/** A worker's latest partial result while a job runs (`done` battles so far). */
export type OnProgress = (summary: WinRateSummary, done: number) => void;

/** One run's jobs on the pool (a win rate, a generator search). */
export interface Lane {
  run(req: SimRequest, onProgress?: OnProgress): Promise<WinRateSummary>;
  /** Drops its waiting jobs and stops its running ones (their workers are replaced); their promises reject. */
  stop(): void;
}

interface Job { lane: LaneImpl; req: SimRequest; onProgress?: OnProgress; resolve: (s: WinRateSummary) => void; reject: (e: Error) => void; id?: number; slot?: Slot }
interface Slot { w: WorkerLike; job?: Job }
interface LaneImpl { name: string; queue: Job[]; active: Set<Job>; closed: boolean }

/** Stopped jobs reject with this message. */
export const STOPPED = "stopped";
/** Idle workers stop after this long. */
const IDLE_MS = 30_000;

export class SimPool {
  private slots: Slot[] = [];
  private lanes: LaneImpl[] = [];
  private nextId = 1;
  private turn = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private holds = new Set<string>();
  private listeners = new Set<() => void>();

  size: number;
  private make: () => WorkerLike;

  constructor(size: number, make: () => WorkerLike) {
    this.size = size;
    this.make = make;
  }

  /** A new lane (one per run). */
  lane(name: string): Lane {
    const l: LaneImpl = { name, queue: [], active: new Set(), closed: false };
    this.lanes.push(l);
    return {
      run: (req, onProgress) => new Promise((resolve, reject) => {
        if (l.closed) return reject(new Error(STOPPED));
        l.queue.push({ lane: l, req, onProgress, resolve, reject });
        this.pump();
      }),
      stop: () => this.stopLane(l),
    };
  }

  /** Workers running now / started. */
  get busy() { return this.slots.filter((s) => s.job).length; }
  get started() { return this.slots.length; }
  /** Why no new job starts (page hidden on a phone, page being left), if anything. */
  get held() { return this.holds.size > 0; }
  subscribe(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed() { for (const l of this.listeners) l(); }

  /** Holds new jobs back for a reason (released with `release`); running jobs finish. */
  hold(why: string) { this.holds.add(why); this.changed(); }
  release(why: string) { if (this.holds.delete(why)) { this.changed(); this.pump(); } }

  private stopLane(l: LaneImpl) {
    l.closed = true;
    for (const j of l.queue) j.reject(new Error(STOPPED));
    l.queue = [];
    for (const j of l.active) {
      // a job can't be stopped inside its worker: the worker goes (a new one starts when needed)
      const s = j.slot!;
      s.w.terminate();
      this.slots = this.slots.filter((x) => x !== s);
      j.reject(new Error(STOPPED));
    }
    l.active.clear();
    this.lanes = this.lanes.filter((x) => x !== l);
    this.changed();
    this.pump();
  }

  /** The lane whose turn it is: waiting jobs, fewest running (ties: in turn). */
  private nextLane(): LaneImpl | undefined {
    let best: LaneImpl | undefined;
    const n = this.lanes.length;
    for (let k = 0; k < n; k++) {
      const l = this.lanes[(this.turn + k) % n]!;
      if (l.queue.length && (!best || l.active.size < best.active.size)) best = l;
    }
    return best;
  }

  private freeSlot(): Slot | undefined {
    const idle = this.slots.find((s) => !s.job);
    if (idle) return idle;
    if (this.slots.length >= this.size) return undefined;
    const s: Slot = { w: this.make() };
    s.w.onmessage = (ev) => this.message(s, ev.data);
    s.w.onerror = (ev) => this.crashed(s, ev?.message || "The simulator worker stopped (out of memory?)");
    this.slots.push(s);
    return s;
  }

  pump() {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = undefined; }
    while (!this.held) {
      const l = this.nextLane();
      if (!l) break;
      const s = this.freeSlot();
      if (!s) break;
      const j = l.queue.shift()!;
      j.id = this.nextId++;
      j.slot = s;
      s.job = j;
      l.active.add(j);
      this.turn = (this.lanes.indexOf(l) + 1) % Math.max(1, this.lanes.length);
      s.w.postMessage({ ...j.req, engine: j.req.engine ?? engineChoice(), id: j.id, progress: !!j.onProgress });
    }
    if (!this.busy && this.slots.length) this.idleTimer = setTimeout(() => this.reap(), IDLE_MS);
    this.changed();
  }

  private message(s: Slot, m: WorkerResponse) {
    const j = s.job;
    if (!j || m.id !== j.id) return;
    if (m.type === "progress") { j.onProgress?.(m.summary, m.done); return; }
    s.job = undefined;
    j.lane.active.delete(j);
    if (m.type === "error") j.reject(new Error(m.message)); else j.resolve(m.summary);
    this.pump();
  }

  private crashed(s: Slot, why: string) {
    s.w.terminate();
    this.slots = this.slots.filter((x) => x !== s);
    const j = s.job;
    if (j) { j.lane.active.delete(j); j.reject(new Error(why)); }
    this.pump();
  }

  /** Stops the idle workers. */
  reap() {
    for (const s of this.slots) if (!s.job) s.w.terminate();
    this.slots = this.slots.filter((s) => s.job);
    this.changed();
  }
}

let shared: SimPool | undefined;
/** The page's pool (made on first use). */
export function simPool(): SimPool {
  if (shared) return shared;
  const dev = deviceInfo();
  const pool = new SimPool(workerBudget(dev), () => new Worker(new URL("../sim.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike);
  if (typeof document !== "undefined") {
    if (dev.mobile) {
      const vis = () => (document.hidden ? pool.hold("hidden") : pool.release("hidden"));
      document.addEventListener("visibilitychange", vis);
      vis();
    }
    // leaving the page (or going into the back / forward cache): nothing new starts; coming back goes on
    window.addEventListener("pagehide", () => pool.hold("pagehide"));
    window.addEventListener("pageshow", () => pool.release("pagehide"));
  }
  shared = pool;
  return pool;
}
