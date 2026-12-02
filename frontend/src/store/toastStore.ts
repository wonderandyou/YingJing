import { create } from "zustand";
import { toErrorMessage } from "@/api/errors";
import type { ToastItem, ToastKind } from "@/types";

type ToastState = {
  toasts: ToastItem[];
  push: (input: Omit<ToastItem, "id">) => void;
  success: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
  warning: (title: string, message?: string) => void;
  error: (title: string, error?: unknown) => void;
  dismiss: (id: string) => void;
};

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (input) => {
    const exists = get().toasts.some((item) => item.title === input.title && item.message === input.message);
    if (exists) return;
    const id = `toast_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    set({ toasts: [...get().toasts, { ...input, id }] });
    window.setTimeout(() => get().dismiss(id), input.kind === "error" ? 10000 : 3800);
  },
  success: (title, message = "") => get().push({ kind: "success", title, message }),
  info: (title, message = "") => get().push({ kind: "info", title, message }),
  warning: (title, message = "") => get().push({ kind: "warning", title, message }),
  error: (title, error) => {
    const parsed = error === undefined ? { message: "", raw: "" } : toErrorMessage(error);
    get().push({ kind: "error" satisfies ToastKind, title, message: parsed.message, raw: parsed.raw });
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((item) => item.id !== id) }),
}));
