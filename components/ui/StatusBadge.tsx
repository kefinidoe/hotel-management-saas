import type { ReactNode } from "react";
import clsx from "clsx";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral" | "accent";

const TONE_STYLE: Record<StatusTone, string> = {
  success: "bg-success-bg text-success border-success/20",
  warning: "bg-warning-bg text-warning border-warning/20",
  danger: "bg-danger-bg text-danger border-danger/20",
  info: "bg-info-bg text-info border-info/20",
  neutral: "bg-surface-secondary text-text-secondary border-border",
  accent: "bg-accent-50 text-accent-700 border-accent-200",
};

function ToneGlyph({ tone }: { tone: StatusTone }) {
  const shared = {
    width: 12,
    height: 12,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "shrink-0",
  };
  if (tone === "success") {
    return (
      <svg {...shared}>
        <circle cx="8" cy="8" r="6" />
        <path d="M5.5 8.2 7.2 9.9 10.7 6.3" />
      </svg>
    );
  }
  if (tone === "warning" || tone === "accent") {
    return (
      <svg {...shared}>
        <path d="M8 2.4 14 13H2L8 2.4Z" />
        <path d="M8 6.4V9.3" />
        <circle cx="8" cy="11.2" r="0.4" fill="currentColor" />
      </svg>
    );
  }
  if (tone === "danger") {
    return (
      <svg {...shared}>
        <circle cx="8" cy="8" r="6" />
        <path d="M10 6 6 10M6 6l4 4" />
      </svg>
    );
  }
  if (tone === "info") {
    return (
      <svg {...shared}>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 7.4V11" />
        <circle cx="8" cy="5.2" r="0.4" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...shared}>
      <circle cx="8" cy="8" r="3.5" />
    </svg>
  );
}

export default function StatusBadge({
  tone = "neutral",
  showIcon = true,
  className,
  children,
}: {
  tone?: StatusTone;
  showIcon?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONE_STYLE[tone],
        className
      )}
    >
      {showIcon && <ToneGlyph tone={tone} />}
      <span>{children}</span>
    </span>
  );
}
