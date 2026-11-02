export type CustomOpener = "addChannel" | "addGroup" | "import";

type Listener = (kind: CustomOpener, sourceId: number) => void;

const listeners = new Set<Listener>();

/** Subscribes to add/import requests (used by DialogHost); returns an unsubscribe function. */
export function onCustomDialog(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(kind: CustomOpener, sourceId: number) {
  listeners.forEach((l) => l(kind, sourceId));
}

export const openAddChannel = (sourceId: number) => emit("addChannel", sourceId);
export const openAddGroup = (sourceId: number) => emit("addGroup", sourceId);
export const openImport = (sourceId: number) => emit("import", sourceId);
