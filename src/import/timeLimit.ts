/**
 * Time limits for the import's waits (user 2026-12-06: screenshot reading sometimes hung, like box videos did before
 * src/import/read.ts `videoEvent`): a step the browser or the text reader never answers ends instead of freezing.
 */

export const TIMED_OUT = Symbol("timed out");

/** `p`, or TIMED_OUT after `ms`. A late result or error of `p` is dropped. */
export function within<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  p.catch(() => undefined); // a late failure after the limit isn't an unhandled error
  return new Promise((res, rej) => {
    const timer = setTimeout(() => res(TIMED_OUT), ms);
    p.then((v) => { clearTimeout(timer); res(v); }, (e) => { clearTimeout(timer); rej(e); });
  });
}

/** `p`, or an error with `message` after `ms`. */
export async function withinOr<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  const r = await within(p, ms);
  if (r === TIMED_OUT) throw new Error(message);
  return r;
}
