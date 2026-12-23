/**
 * Units announced but not in OPTC-DB yet (src/data/custom/*.json with `preview`, docs/PREVIEW_UNITS.md) that have a
 * portrait in public/preview/<id>.png. The real OPTC-DB thumbnail is still tried first, so the portrait drops out by
 * itself once OPTC-DB has the art.
 */
export const PREVIEW_PORTRAITS = new Set<number>([4698, 4701, 4702, 4703]);
