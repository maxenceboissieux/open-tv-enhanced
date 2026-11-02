import { create } from "zustand";

interface PlaybackState {
  playing: Set<number>;
  start: (id: number) => void;
  stop: (id: number) => void;
  isPlaying: (id: number) => boolean;
}

export const usePlaybackStore = create<PlaybackState>((set, get) => ({
  playing: new Set(),
  start: (id) => set((s) => ({ playing: new Set(s.playing).add(id) })),
  stop: (id) =>
    set((s) => {
      const playing = new Set(s.playing);
      playing.delete(id);
      return { playing };
    }),
  isPlaying: (id) => get().playing.has(id),
}));
