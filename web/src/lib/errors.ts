import { toast } from "sonner";
import { create } from "zustand";

interface ErrorState {
  title: string;
  message: string | null;
  show: (title: string, message: string) => void;
  close: () => void;
}

export const useErrorDialog = create<ErrorState>((set) => ({
  title: "",
  message: null,
  show: (title, message) => set({ title, message }),
  close: () => set({ message: null }),
}));

export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  try {
    return JSON.stringify(e) ?? String(e);
  } catch {
    return String(e);
  }
}

export function reportError(e: unknown, title = "Une erreur est survenue"): void {
  const message = errorMessage(e);
  toast.error(title, {
    description: message.length > 120 ? `${message.slice(0, 120)}…` : message,
    action: {
      label: "Détails",
      onClick: () => useErrorDialog.getState().show(title, message),
    },
  });
}
