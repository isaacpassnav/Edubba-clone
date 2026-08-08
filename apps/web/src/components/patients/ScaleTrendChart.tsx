"use client";

/**
 * ScaleTrendChart — gráfica de líneas interactiva (SVG puro) para la evolución
 * de escalas clínicas en el tiempo. Sin dependencias de charting.
 *
 * Características:
 *   - Eje X temporal real (parsea ISO completo de measured_at) con etiquetas de fecha.
 *   - Eje Y fijo (no scrollea) con la escala de puntaje; grilla horizontal.
 *   - Una serie/color por escala (PHQ-9, GAD-7, …); leyenda clicable para mostrar/ocultar.
 *   - Filtros de rango temporal (1M / 3M / 6M / 1A / Todo).
 *   - Scroll horizontal cuando hay muchas mediciones; usa todo el ancho disponible.
 *   - Tooltip al pasar el mouse (o tocar) sobre cada punto: fecha, escala, puntaje, severidad.
 *
 * Accesibilidad: role="img" + aria-label resumen, y tabla sr-only con todos los datos.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { ScaleMeasurementSummary } from "@medex/types";

// ── Constantes de layout ────────────────────────────────────────────────────
const PLOT_H = 280;
const PAD_TOP = 18;
const PAD_BOTTOM = 46; // espacio para etiquetas del eje X
const PAD_LEFT = 14;
const PAD_RIGHT = 18;
const Y_AXIS_W = 38; // ancho de la columna fija del eje Y
const MIN_SPACING = 60; // px mínimos entre fechas (define cuándo aparece scroll)
const PLOT_INNER_H = PLOT_H - PAD_TOP - PAD_BOTTOM;
const Y_TICKS = 5;

/** Paleta de colores por serie (resuelta a hex para fidelidad en SVG). */
const SERIES_COLORS = ["#6366f1", "#f59e0b", "#22c55e", "#ef4444", "#3b82f6"] as const;

/** Rangos temporales de filtro (días; null = todo). */
const RANGES: ReadonlyArray<{ key: string; label: string; days: number | null }> = [
  { key: "30", label: "1M", days: 30 },
  { key: "90", label: "3M", days: 90 },
  { key: "180", label: "6M", days: 180 },
  { key: "365", label: "1A", days: 365 },
  { key: "all", label: "Todo", days: null },
];

// ── Tipos internos ──────────────────────────────────────────────────────────
interface ChartPoint {
  ms: number;
  score: number;
  m: ScaleMeasurementSummary;
}
interface ChartSeries {
  scaleId: string;
  scaleName: string;
  color: string;
  points: ChartPoint[];
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Interpola un valor de un rango a otro (con guarda de rango cero). */
function lerp(v: number, inA: number, inB: number, outA: number, outB: number): number {
  if (inB === inA) return (outA + outB) / 2;
  return outA + ((v - inA) / (inB - inA)) * (outB - outA);
}

/** Fecha corta para el eje X (ej. "15 abr"). */
function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString("es-PE", { day: "numeric", month: "short" });
}

/** Fecha larga para tooltip/tabla (ej. "15 de abril de 2026"). */
function longDate(ms: number): string {
  return new Date(ms).toLocaleDateString("es-PE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Agrupa mediciones por escala en series ordenadas por fecha ASC. */
function buildSeries(items: ScaleMeasurementSummary[]): ChartSeries[] {
  const map = new Map<string, ChartSeries>();
  for (const m of items) {
    let s = map.get(m.scale_id);
    if (!s) {
      s = {
        scaleId: m.scale_id,
        scaleName: m.scale_name ?? m.scale_id.toUpperCase(),
        color: SERIES_COLORS[map.size % SERIES_COLORS.length]!,
        points: [],
      };
      map.set(m.scale_id, s);
    }
    s.points.push({ ms: new Date(m.measured_at).getTime(), score: m.score, m });
  }
  for (const s of map.values()) s.points.sort((a, b) => a.ms - b.ms);
  return [...map.values()];
}

// ── Props ───────────────────────────────────────────────────────────────────
interface ScaleTrendChartProps {
  measurements: ScaleMeasurementSummary[];
  label?: string;
}

/**
 * Gráfica interactiva de evolución de escalas clínicas.
 *
 * @param props mediciones (activas) y label opcional
 * @returns la gráfica con filtros, leyenda, tooltip y tabla accesible
 */
export function ScaleTrendChart({
  measurements,
  label = "Evolución de escalas clínicas",
}: ScaleTrendChartProps): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(640);
  const [range, setRange] = useState<string>("all");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<{ si: number; pi: number } | null>(null);

  // Mide el ancho visible del área scrolleable (para usar todo el espacio).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setViewW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Filtra por rango temporal.
  const filtered = useMemo(() => {
    const cfg = RANGES.find((r) => r.key === range);
    if (!cfg || cfg.days === null) return measurements;
    const cutoff = Date.now() - cfg.days * 86_400_000;
    return measurements.filter((m) => new Date(m.measured_at).getTime() >= cutoff);
  }, [measurements, range]);

  const allSeries = useMemo(() => buildSeries(filtered), [filtered]);
  const series = allSeries.filter((s) => !hidden.has(s.scaleId));

  // Estado vacío total.
  if (measurements.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface-elevated py-12 text-center">
        <p className="text-sm text-text-muted">Aún no hay mediciones registradas.</p>
      </div>
    );
  }

  // Rango de datos (de las series visibles; si todas ocultas, usa las filtradas).
  const basis = series.length > 0 ? series : allSeries;
  const pts = basis.flatMap((s) => s.points);
  const minMs = pts.length ? Math.min(...pts.map((p) => p.ms)) : Date.now();
  const maxMs = pts.length ? Math.max(...pts.map((p) => p.ms)) : Date.now();
  const maxScore = Math.max(1, ...pts.map((p) => p.score));

  // Nº de fechas distintas → ancho del lienzo (define el scroll).
  const distinctDates = new Set(pts.map((p) => p.ms)).size;
  const neededW = PAD_LEFT + PAD_RIGHT + Math.max(1, distinctDates - 1) * MIN_SPACING;
  const chartW = Math.max(viewW, neededW);

  const toX = (ms: number): number => lerp(ms, minMs, maxMs, PAD_LEFT, chartW - PAD_RIGHT);
  const toY = (score: number): number => PAD_TOP + lerp(score, 0, maxScore, PLOT_INNER_H, 0);

  // Ticks del eje Y.
  const yTicks = Array.from({ length: Y_TICKS }, (_, i) =>
    Math.round(lerp(i, 0, Y_TICKS - 1, 0, maxScore)),
  );

  // Ticks del eje X: ~1 cada ~90px, distribuidos sobre las fechas distintas.
  const sortedMs = [...new Set(pts.map((p) => p.ms))].sort((a, b) => a - b);
  const maxXTicks = Math.max(2, Math.floor((chartW - PAD_LEFT - PAD_RIGHT) / 90));
  const xStep = Math.max(1, Math.ceil(sortedMs.length / maxXTicks));
  const xTicks = sortedMs.filter((_, i) => i % xStep === 0 || i === sortedMs.length - 1);

  // Resumen para aria-label.
  const first = allSeries[0];
  let aria = label;
  if (first && first.points.length >= 2) {
    const a = first.points[0]!;
    const b = first.points[first.points.length - 1]!;
    const dir = b.score < a.score ? "descendente (mejoría)" : b.score > a.score ? "ascendente" : "estable";
    aria = `${label}. ${first.scaleName}: de ${a.score} a ${b.score}, tendencia ${dir}.`;
  }

  const hoverPoint =
    hover && series[hover.si]?.points[hover.pi]
      ? { s: series[hover.si]!, p: series[hover.si]!.points[hover.pi]! }
      : null;

  return (
    <div className="flex flex-col gap-3">
      {/* Controles: filtros de rango + leyenda */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Filtros temporales */}
        <div role="group" aria-label="Rango temporal" className="inline-flex rounded-lg border border-border bg-surface-elevated p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => setRange(r.key)}
              className={[
                "min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                range === r.key
                  ? "bg-primary text-background"
                  : "text-text-muted hover:text-text",
              ].join(" ")}
            >
              {r.label}
            </button>
          ))}
        </div>

        {/* Leyenda clicable (mostrar/ocultar series) */}
        {allSeries.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {allSeries.map((s) => {
              const off = hidden.has(s.scaleId);
              return (
                <button
                  key={s.scaleId}
                  type="button"
                  aria-pressed={!off}
                  onClick={() =>
                    setHidden((prev) => {
                      const next = new Set(prev);
                      if (next.has(s.scaleId)) next.delete(s.scaleId);
                      else next.add(s.scaleId);
                      return next;
                    })
                  }
                  className={[
                    "inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    off ? "border-border text-text-muted opacity-50" : "border-border text-text",
                  ].join(" ")}
                  title={off ? `Mostrar ${s.scaleName}` : `Ocultar ${s.scaleName}`}
                >
                  <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                  {s.scaleName}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Gráfica: eje Y fijo + área de plot scrolleable */}
      <div className="flex rounded-xl border border-border bg-surface">
        {/* Eje Y fijo (no scrollea) */}
        <svg width={Y_AXIS_W} height={PLOT_H} aria-hidden className="shrink-0">
          {yTicks.map((t) => {
            const y = toY(t);
            return (
              <text key={t} x={Y_AXIS_W - 6} y={y + 3} textAnchor="end" fontSize={10} className="fill-text-muted">
                {t}
              </text>
            );
          })}
        </svg>

        {/* Área de plot con scroll horizontal */}
        <div ref={scrollRef} className="relative flex-1 overflow-x-auto">
          <svg
            role="img"
            aria-label={aria}
            width={chartW}
            height={PLOT_H}
            className="block"
            onMouseLeave={() => setHover(null)}
          >
            {/* Grilla horizontal */}
            {yTicks.map((t) => {
              const y = toY(t);
              return (
                <line key={t} x1={0} y1={y} x2={chartW} y2={y} className="stroke-text-muted" strokeOpacity={0.1} strokeWidth={1} />
              );
            })}

            {/* Etiquetas del eje X */}
            {xTicks.map((ms) => (
              <g key={ms}>
                <line x1={toX(ms)} y1={PAD_TOP} x2={toX(ms)} y2={PLOT_H - PAD_BOTTOM} className="stroke-text-muted" strokeOpacity={0.06} strokeWidth={1} />
                <text x={toX(ms)} y={PLOT_H - PAD_BOTTOM + 18} textAnchor="middle" fontSize={10} className="fill-text-muted">
                  {shortDate(ms)}
                </text>
              </g>
            ))}

            {/* Línea base del eje X */}
            <line x1={0} y1={PLOT_H - PAD_BOTTOM} x2={chartW} y2={PLOT_H - PAD_BOTTOM} className="stroke-text-muted" strokeOpacity={0.2} strokeWidth={1} />

            {/* Series */}
            {series.map((s, si) => {
              const coords = s.points.map((p) => ({ x: toX(p.ms), y: toY(p.score), p }));
              const d = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
              return (
                <g key={s.scaleId}>
                  {coords.length > 1 && (
                    <path d={d} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                  )}
                  {coords.map((c, pi) => {
                    const active = hover?.si === si && hover?.pi === pi;
                    return (
                      <circle
                        key={pi}
                        cx={c.x}
                        cy={c.y}
                        r={active ? 6 : 4}
                        fill={s.color}
                        stroke="var(--color-surface, #fff)"
                        strokeWidth={2}
                        className="cursor-pointer transition-[r]"
                        onMouseEnter={() => setHover({ si, pi })}
                        onClick={() => setHover({ si, pi })}
                      >
                        <title>{`${s.scaleName} · ${c.p.score}${c.p.m.max_score !== null ? `/${c.p.m.max_score}` : ""} · ${longDate(c.p.ms)}`}</title>
                      </circle>
                    );
                  })}
                </g>
              );
            })}

            {/* Tooltip del punto activo */}
            {hoverPoint && (() => {
              const x = toX(hoverPoint.p.ms);
              const y = toY(hoverPoint.p.score);
              const m = hoverPoint.p.m;
              const line1 = `${hoverPoint.s.scaleName}: ${m.score}${m.max_score !== null ? `/${m.max_score}` : ""}`;
              const line2 = shortDate(hoverPoint.p.ms) + (m.severity ? ` · ${m.severity}` : "");
              const boxW = Math.max(line1.length, line2.length) * 6.2 + 16;
              const boxX = Math.min(Math.max(x - boxW / 2, 2), chartW - boxW - 2);
              const boxY = Math.max(y - 52, 2);
              return (
                <g aria-hidden pointerEvents="none">
                  <rect x={boxX} y={boxY} width={boxW} height={40} rx={6} className="fill-surface-elevated stroke-border" strokeWidth={1} />
                  <text x={boxX + 8} y={boxY + 16} fontSize={11} fontWeight={600} className="fill-text">{line1}</text>
                  <text x={boxX + 8} y={boxY + 31} fontSize={10} className="fill-text-muted">{line2}</text>
                </g>
              );
            })()}
          </svg>
        </div>
      </div>

      {/* Nota de uso + estado de filtro vacío */}
      {series.length > 0 && pts.length > 0 ? (
        <p className="text-center text-[11px] text-text-muted">
          Pasa el cursor (o toca) un punto para ver el detalle.
          {chartW > viewW ? " Desliza horizontalmente para ver todo el periodo." : ""}
        </p>
      ) : (
        <p className="text-center text-xs text-text-muted">
          No hay mediciones en este rango. Prueba con “Todo”.
        </p>
      )}

      {/* Tabla accesible sr-only con todos los datos */}
      <table className="sr-only">
        <caption>Datos de evolución de escalas clínicas</caption>
        <thead>
          <tr>
            <th scope="col">Escala</th>
            <th scope="col">Fecha</th>
            <th scope="col">Puntaje</th>
            <th scope="col">Severidad</th>
          </tr>
        </thead>
        <tbody>
          {measurements.map((m) => (
            <tr key={m.id}>
              <td>{m.scale_name ?? m.scale_id}</td>
              <td><time dateTime={m.measured_at}>{longDate(new Date(m.measured_at).getTime())}</time></td>
              <td>{m.score}{m.max_score !== null ? ` de ${m.max_score}` : ""}</td>
              <td>{m.severity ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
