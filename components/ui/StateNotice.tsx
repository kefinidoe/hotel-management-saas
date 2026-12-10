import type { ReactNode } from "react";
import clsx from "clsx";

export type NoticeTone = "info" | "warning" | "danger" | "success";

const NOTICE_STYLES: Record<NoticeTone, string> = {
  info: "bg-info-bg/55 border-info/25 text-info",
  warning: "bg-warning-bg/70 border-warning/30 text-warning",
  danger: "bg-danger-bg/70 border-danger/30 text-danger",
  success: "bg-success-bg/70 border-success/30 text-success",
};

function NoticeGlyph({ tone }: { tone: NoticeTone }) {
  const shared = {
    width: 16,
    height: 16,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "mt-0.5 shrink-0",
  };
  if (tone === "success") {
    return (
      <svg {...shared}>
        <circle cx="8" cy="8" r="6" />
        <path d="M5.5 8.2 7.2 9.9 10.7 6.3" />
      </svg>
    );
  }
  if (tone === "warning" || tone === "danger") {
    return (
      <svg {...shared}>
        <path d="M8 2.4 14 13H2L8 2.4Z" />
        <path d="M8 6.4V9.3" />
        <circle cx="8" cy="11.2" r="0.4" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...shared}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.4V11" />
      <circle cx="8" cy="5.2" r="0.4" fill="currentColor" />
    </svg>
  );
}

export default function StateNotice({
  tone = "info",
  title,
  role,
  className,
  children,
}: {
  tone?: NoticeTone;
  title?: string;
  role?: "alert" | "status";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={role ?? (tone === "danger" || tone === "warning" ? "alert" : "status")}
      className={clsx(
        "flex items-start gap-2.5 rounded-control border px-3.5 py-2.5 text-xs leading-relaxed",
        NOTICE_STYLES[tone],
        className
      )}
    >
      <NoticeGlyph tone={tone} />
      <div className="min-w-0 flex-1 text-text-primary">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
