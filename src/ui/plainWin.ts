/** A win rate in plain words, under the number (user 2026-12-30): what it means, and whether to look for a better team. */
export function plainWin(rate: number, margin: number): { text: string; better: boolean } {
  const p = Math.max(0, Math.min(1, rate)), ten = Math.round(p * 10);
  const better = p < 0.6;
  // too close to call: the range crosses half
  if (margin < 0.5 && Math.abs(p - 0.5) < margin) return { text: "About even: with this many battles it could be either side of half.", better: true };
  if (p >= 0.97) return { text: "Your team wins almost every battle.", better };
  if (p <= 0.03) return { text: "Your team loses almost every battle.", better };
  return { text: `Your team wins about ${ten === 0 ? "1 battle in 20" : ten === 10 ? "19 battles in 20" : `${ten} ${ten === 1 ? "battle" : "battles"} in 10`}.`, better };
}
