/** Pure helpers behind the shared input controls (src/ui/controls). */

export const clampInt = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(v)));

/**
 * What a typed number box means. "" and anything that isn't a number give `undefined` (the caller keeps the old
 * value, or the blank meaning "max" when the box allows it); otherwise the number clamped into the range.
 */
export function parseDraft(text: string, min: number, max: number): number | undefined {
  const t = text.trim().replace(",", ".");
  if (t === "" || t === "-" || t === "+") return undefined;
  const n = Number(t);
  if (!Number.isFinite(n)) return undefined;
  return clampInt(n, min, max);
}

/** The value after pressing - (dir -1) or + (dir 1): one step, clamped. A blank value steps from `from`. */
export function stepValue(value: number | undefined, dir: 1 | -1, step: number, min: number, max: number, from = max): number {
  const base = value ?? from;
  return clampInt(base + dir * step, min, max);
}

/** The next value in an ordered list (the cotton candy monument steps), staying at the ends. */
export function stepInList(list: readonly number[], value: number, dir: 1 | -1): number {
  if (!list.length) return value;
  if (dir > 0) return list.find((x) => x > value) ?? list[list.length - 1]!;
  for (let j = list.length - 1; j >= 0; j--) if (list[j]! < value) return list[j]!;
  return list[0]!;
}

/** Which option a key press in a segmented picker moves to (arrow keys, Home / End), skipping disabled ones. */
export function moveInOptions(disabled: readonly boolean[], from: number, key: string): number | undefined {
  const n = disabled.length;
  if (!n) return undefined;
  const dir = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (dir) {
    for (let k = 1; k <= n; k++) {
      const j = from + dir * k;
      if (j < 0 || j >= n) return undefined; // no wrapping: the ends stay put
      if (!disabled[j]) return j;
    }
    return undefined;
  }
  if (key === "Home") { const j = disabled.findIndex((d) => !d); return j < 0 ? undefined : j; }
  if (key === "End") { for (let j = n - 1; j >= 0; j--) if (!disabled[j]) return j; }
  return undefined;
}

/** The whole numbers lo..hi, for a segmented picker's options. */
export const range = (lo: number, hi: number): number[] => Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i);

/** A skill level box shows as tap buttons up to this many levels, as a number box with - / + above it. */
export const SEGMENT_MAX = 6;
export const useSegments = (count: number): boolean => count >= 2 && count <= SEGMENT_MAX;

/** The one level every item has, or undefined when they differ (for an "all" picker). */
export function commonValue(values: readonly number[]): number | undefined {
  return values.length && values.every((v) => v === values[0]) ? values[0] : undefined;
}
