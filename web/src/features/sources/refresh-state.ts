import { create } from "zustand";

/** True while a source refresh (single or all) is running, so refresh buttons can lock each other. */
export const useRefreshState = create<{ running: number; start: () => void; end: () => void }>((set) => ({
  running: 0,
  start: () => set((s) => ({ running: s.running + 1 })),
  end: () => set((s) => ({ running: Math.max(0, s.running - 1) })),
}));
