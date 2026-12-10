import type { ReactNode } from "react";
import clsx from "clsx";

export default function KpiCard({
  label,
  value,
  subtext,
  icon,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  icon?: ReactNode;
  tone?: "default" | "success" | "warning" | "danger" | "info" | "navy";
  className?: string;
}) {
  const valueToneClass =
    tone === "success"
      ? "text-success"
      : tone === "warning"
      ? "text-warning"
      : tone === "danger"
      ? "text-danger"
      : tone === "info"
      ? "text-info"
      : "text-navy";

  const iconToneClass =
    tone === "success"
      ? "bg-success-bg text-success"
      : tone === "warning"
      ? "bg-warning-bg text-warning"
      : tone === "danger"
      ? "bg-danger-bg text-danger"
      : tone === "info"
      ? "bg-info-bg text-info"
      : "bg-primary-50 text-primary-700";

  return (
    <div className={clsx("card flex flex-col justify-between gap-3", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
          {label}
        </p>
        {icon && (
          <span
            aria-hidden="true"
            className={clsx(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control",
              iconToneClass
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div>
        <p className={clsx("kpi-value", valueToneClass)}>{value}</p>
        {subtext && <p className="mt-1 text-xs text-text-secondary">{subtext}</p>}
      </div>
    </div>
  );
}
