"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export interface ToastItem {
  id: string;
  tone: "success" | "error" | "info";
  message: string;
}

interface ToastHostProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastHost({ toasts, onDismiss }: ToastHostProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-[360px] flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === "success"
            ? CheckCircle2
            : toast.tone === "error"
            ? AlertCircle
            : Info;
        const toneClass =
          toast.tone === "success"
            ? "border-gain/30 bg-elevated text-foreground"
            : toast.tone === "error"
            ? "border-loss/35 bg-elevated text-foreground"
            : "border-border-strong bg-elevated text-foreground";
        const iconClass =
          toast.tone === "success"
            ? "text-gain"
            : toast.tone === "error"
            ? "text-loss"
            : "text-accent";

        return (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={`panel-enter pointer-events-auto flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[12.5px] shadow-xl ${toneClass}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconClass}`} strokeWidth={1.8} />
            <span className="flex-1 leading-[1.45]">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss message"
              className="mt-0.5 rounded-[5px] p-0.5 text-muted hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
