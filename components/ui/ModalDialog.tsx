"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import clsx from "clsx";

export default function ModalDialog({
  title,
  subtitle,
  onClose,
  busy = false,
  closeLabel,
  maxWidthClass = "max-w-md",
  testId,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  busy?: boolean;
  closeLabel?: string;
  maxWidthClass?: string;
  testId?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        data-testid={testId}
        className={clsx(
          "card w-full max-h-[90dvh] overflow-y-auto border border-border bg-surface shadow-popover",
          maxWidthClass
        )}
      >
        <div className="flex items-start justify-between gap-4 pb-3 mb-4 border-b border-border">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-navy">{title}</h2>
            {subtitle && <p className="text-xs text-text-secondary mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel ?? `Close ${title}`}
            className="rounded-lg p-1.5 text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
