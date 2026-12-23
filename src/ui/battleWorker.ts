/**
 * The single battle ("Run battle") in its own worker (src/battle.worker.ts), so the page stays responsive while it
 * plays. One worker, made on first use and kept; battles run one after another in the order asked. Where a worker
 * can't start (or dies), the battle runs on the page as before: same engine, same result.
 */
import type { UnitRecord } from "../data/schema";
import type { TeamConfig } from "../engine/types";
import type { Frame, SimOptions, SimResult } from "../sim/types";
import type { EngineId } from "../sim/engine";
import type { BattleRequest, BattleResponse } from "../battle.worker";

let worker: Worker | undefined;
let broken = false;
let nextId = 1;
const jobs = new Map<number, { frames: Frame[]; done: (r: SimResult) => void; fail: (e: Error) => void }>();

function failAll(why: string) {
  broken = true;
  worker?.terminate();
  worker = undefined;
  for (const j of jobs.values()) j.fail(new Error(why));
  jobs.clear();
}

function theWorker(): Worker | undefined {
  if (broken || typeof Worker === "undefined") return undefined;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../battle.worker.ts", import.meta.url), { type: "module" });
  } catch {
    broken = true;
    return undefined;
  }
  worker.onmessage = (ev: MessageEvent<BattleResponse>) => {
    const m = ev.data, j = jobs.get(m.id);
    if (!j) return;
    if ("frames" in m) { for (const f of m.frames) j.frames.push(f); return; }
    jobs.delete(m.id);
    if ("error" in m) j.fail(new Error(m.error));
    else j.done({ ...m.result, frames: j.frames });
  };
  worker.onerror = () => failAll("the battle worker stopped");
  return worker;
}

/**
 * One battle with replay frames. `units`: the records of both teams' units (with their detail loaded). Falls back to
 * the page (`onPage`) when there's no worker; a battle the worker reports an error for is an error either way.
 */
export async function runBattleOffPage(
  a: { atk: TeamConfig; def: TeamConfig; opts: SimOptions; units: UnitRecord[]; engine?: EngineId },
  onPage: () => Promise<SimResult>,
): Promise<SimResult> {
  const w = theWorker();
  if (!w) return onPage();
  const id = nextId++;
  const result = new Promise<SimResult>((done, fail) => jobs.set(id, { frames: [], done, fail }));
  try {
    w.postMessage({ id, ...a } satisfies BattleRequest);
  } catch {
    // something in the request can't be copied to a worker: the page plays it
    jobs.delete(id);
    return onPage();
  }
  try {
    return await result;
  } catch (e) {
    if (broken) return onPage(); // the worker itself died (not the battle): play it here
    throw e;
  }
}
