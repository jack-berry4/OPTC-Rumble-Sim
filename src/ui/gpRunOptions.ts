/** The full Grand Party run's options (src/ui/GpParty.tsx), apart so the page has them without loading the panel. */
export interface GpRunOptions { runs: number; orders: "fixed" | "swap" | "all"; noSpecial: boolean }
export const DEFAULT_GP_RUN: GpRunOptions = { runs: 300, orders: "swap", noSpecial: true };
/** Battles per GP run for these options (the time estimate). */
export const battlesPerRun = (o: GpRunOptions) => (o.orders === "all" ? 15 : o.orders === "swap" ? 5 : 3) + (o.noSpecial ? 3 : 0);
