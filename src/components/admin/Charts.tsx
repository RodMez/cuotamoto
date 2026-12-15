"use client";
import { useId } from "react";
import { fmtCOP } from "@/lib/utils";
import { barWidthPct, donutGeom, DONUT_R, points, topMax } from "@/lib/chart-math";

export function Spark({ values, stroke = "var(--primary)" }: { values: number[]; stroke?: string }) {
  const w = 120;
  const h = 36;
  const pts = points(values, w, h);
  const area = pts ? `6,${h - 6} ${pts} ${w - 6},${h - 6}` : "";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-9 w-[120px]" role="img" aria-label={`Tendencia: ${values.join(", ")}`}>
      {area && <polygon points={area} fill={stroke} opacity={0.18} />}
      {pts && <polyline points={pts} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export function AreaTrend({
  data,
  title,
}: {
  data: { fecha: string; deuda: number; recaudo: number }[];
  title: string;
}) {
  const w = 560;
  const h = 180;
  const gradient = useId();
  const vals = data.map((d) => d.recaudo);
  const pts = points(vals, w, h, 12);
  const area = pts ? `12,${h - 12} ${pts} ${w - 12},${h - 12}` : "";
  const max = Math.max(...vals, 0);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg">{title}</h2>
        {data.length > 0 && <p className="font-mono-num text-sm text-muted">Máximo {fmtCOP(max)}</p>}
      </div>
      {data.length < 2 ? (
        <p className="rounded-lg border border-dashed border-line bg-canvas px-3 py-6 text-center text-sm text-muted">
          Aún no hay suficientes días para graficar. Genera días o registra pagos.
        </p>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full" role="img" aria-label={`${title}. Valores: ${vals.join(", ")}`}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.25" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.03" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={12} x2={w - 12} y1={h * f} y2={h * f} stroke="var(--border)" strokeDasharray="4 4" />
          ))}
          {area && <polygon points={area} fill={`url(#${gradient})`} />}
          {pts && (
            <polyline points={pts} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          )}
          {(() => {
            if (!pts) return null;
            const arr = pts.split(" ");
            return arr.map((p, i) => {
              const [x, y] = p.split(",").map(Number);
              const d = data[i];
              return (
                <g key={d.fecha}>
                  <circle cx={x} cy={y} r={8} fill="transparent">
                    <title>
                      {d.fecha}: {fmtCOP(d.recaudo)}
                    </title>
                  </circle>
                  <circle cx={x} cy={y} r={2.5} fill="var(--primary)" />
                </g>
              );
            });
          })()}
        </svg>
      )}
      <table className="sr-only">
        <caption>{title} en tabla</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.fecha}>
              <th>{d.fecha}</th>
              <td>{d.recaudo}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.length > 1 && <div className="flex justify-between gap-2 border-t border-line pt-2 text-sm text-muted">
        <time dateTime={data[0].fecha}>{data[0].fecha.slice(5)}</time>
        <time dateTime={data[data.length - 1].fecha}>{data[data.length - 1].fecha.slice(5)}</time>
      </div>}
    </div>
  );
}

export function TopBars({
  items,
  title,
}: {
  items: { label: string; sub?: string; value: number }[];
  title: string;
}) {
  const max = topMax(items.map((i) => i.value));
  return (
    <div className="space-y-2">
      <h2 className="text-lg">{title}</h2>
      {items.length === 0 && <p className="text-sm text-positive">Todo al día.</p>}
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.label} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-semibold">
                {it.label} {it.sub && <span className="font-normal text-muted">· {it.sub}</span>}
              </span>
              <span className="shrink-0 font-mono-num font-semibold text-warning">{fmtCOP(it.value)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-alt" role="img" aria-label={`${it.label}: ${fmtCOP(it.value)}`}>
              <div
                className="h-full rounded-full bg-amber-brand"
                style={{ width: `${barWidthPct(it.value, max)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Donut({ ok, pend, title }: { ok: number; pend: number; title: string }) {
  const { total, pPend, C, off } = donutGeom(ok, pend);
  const R = DONUT_R;
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 84 84" className="h-20 w-20 shrink-0" role="img" aria-label={`${title}: ${pend} pendientes de ${total}, ${pPend} por ciento`}>
        <circle cx={42} cy={42} r={R} fill="none" stroke="var(--surface-alt)" strokeWidth={10} />
        <circle
          cx={42}
          cy={42}
          r={R}
          fill="none"
          stroke={pend > 0 ? "var(--amber)" : "var(--primary)"}
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={off}
          transform="rotate(-90 42 42)"
        />
        <text x={42} y={46} textAnchor="middle" fill="var(--ink)" fontSize={16} fontWeight={700}>
          {pPend}%
        </text>
      </svg>
      <div className="text-sm">
        <h2 className="text-base">{title}</h2>
        <p className="text-muted">
          <span className="font-mono-num font-bold text-warning">{pend}</span> pendientes ·{" "}
          <span className="font-mono-num font-bold text-positive">{ok}</span> al día
        </p>
        <p className="text-sm text-muted">{total} contratos activos</p>
      </div>
    </div>
  );
}
