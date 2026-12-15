"use client";
import { fmtCOP } from "@/lib/utils";
import { bulletPct } from "@/lib/chart-math";

export { fmtCOPShort } from "@/lib/chart-math";

export function KpiCard({
  label,
  value,
  sub,
  icon,
  accent,
  loading,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ReactNode;
  accent?: "blue" | "amber" | "green" | "red";
  loading?: boolean;
}) {
  const tinta =
    accent === "amber"
      ? "bg-warning-bg text-warning"
      : accent === "green"
        ? "bg-positive-bg text-positive"
        : accent === "red"
          ? "bg-negative-bg text-negative"
          : "bg-surface-alt text-forest";
  if (loading) {
    return (
      <div className="card card-pad space-y-2">
        <div className="skeleton h-3 w-24" />
        <div className="skeleton h-7 w-32 max-w-full" />
        <div className="skeleton h-3 w-20" />
      </div>
    );
  }
  return (
    <div className="card card-pad">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tinta}`} aria-hidden>{icon}</span>
        <p className="metric-label">{label}</p>
      </div>
      <p className="metric-value">{value}</p>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export function Bullet({
  label,
  value,
  target,
  format,
}: {
  label: string;
  value: number;
  target: number;
  format?: (v: number) => string;
}) {
  const f = format ?? fmtCOP;
  const pct = bulletPct(value, target);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="font-mono-num text-sm text-muted">
          {f(value)} / {f(target)} · {pct}%
        </span>
      </div>
      <div
        className="relative h-2.5 overflow-hidden rounded-full bg-surface-alt"
        role="img"
        aria-label={`${label}: ${f(value)} de ${f(target)}, ${pct} por ciento`}
      >
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
