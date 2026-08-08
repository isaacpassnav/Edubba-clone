"use client";

/**
 * Ruta `/escalas/[id]` — cuestionario interactivo de una escala clínica.
 *
 * Características principales:
 *   - Cada ítem se renderiza como `radiogroup` accesible (aria-labelledby al
 *     enunciado), navegable completamente por teclado.
 *   - Botón "Ver resultado" habilitado solo cuando todos los ítems tienen respuesta.
 *   - Muestra total + banda de severidad (coloreada por token severity-*) +
 *     disclaimer legal.
 *   - CRÍTICO DE SEGURIDAD: si la escala tiene `alertItemIds` y la respuesta al
 *     ítem de alerta es ≥ 1, muestra SIEMPRE el aviso de crisis (independiente
 *     del puntaje total).
 *   - PRIVACIDAD: NO se persisten respuestas ni resultados. Sin localStorage.
 *     Todo el estado vive solo en memoria del componente durante la sesión.
 */

import { useCallback, useId, useMemo, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, PhoneCall } from "lucide-react";
import { getScale } from "@/lib/scales/registry";
import { scoreScale } from "@/lib/scales/score";
import type { ScaleItem, ScaleOption } from "@/lib/scales/types";

/** Token de color por severity, mapea al design system "Clinical Minimal". */
const SEVERITY_STYLES: Record<
  "none" | "mild" | "moderate" | "severe" | "contraindicated",
  { bg: string; border: string; text: string; badge: string }
> = {
  none: {
    bg: "bg-severity-none/10",
    border: "border-severity-none/40",
    text: "text-severity-none",
    badge: "bg-severity-none/15 text-severity-none",
  },
  mild: {
    bg: "bg-severity-mild/10",
    border: "border-severity-mild/40",
    text: "text-severity-mild",
    badge: "bg-severity-mild/15 text-severity-mild",
  },
  moderate: {
    bg: "bg-severity-moderate/10",
    border: "border-severity-moderate/40",
    text: "text-severity-moderate",
    badge: "bg-severity-moderate/15 text-severity-moderate",
  },
  severe: {
    bg: "bg-severity-severe/10",
    border: "border-severity-severe/40",
    text: "text-severity-severe",
    badge: "bg-severity-severe/15 text-severity-severe",
  },
  contraindicated: {
    bg: "bg-severity-contraindicated/10",
    border: "border-severity-contraindicated/40",
    text: "text-severity-contraindicated",
    badge: "bg-severity-contraindicated/15 text-severity-contraindicated",
  },
};

/** Props de la página de detalle de escala. */
interface ScaleDetailPageProps {
  params: { id: string };
}

/** Props del componente de un ítem de escala. */
interface ScaleItemCardProps {
  item: ScaleItem;
  options: ScaleOption[];
  selectedValue: number | undefined;
  itemIndex: number;
  onChange: (itemId: string, value: number) => void;
}

/**
 * Componente de un ítem de escala como radiogroup accesible.
 *
 * El enunciado se asocia al grupo mediante `aria-labelledby`. Cada opción tiene
 * al menos `min-h-[44px]` para cumplir con los objetivos de toque accesible.
 *
 * @param props datos del ítem, opciones y callback de selección
 * @returns el ítem como fieldset/radiogroup
 */
function ScaleItemCard({
  item,
  options,
  selectedValue,
  itemIndex,
  onChange,
}: ScaleItemCardProps): JSX.Element {
  const labelId = useId();

  return (
    // Se usa <div role="radiogroup"> en lugar de <fieldset>/<legend> porque el
    // <legend> tiene un posicionado especial del navegador (se monta sobre el
    // borde superior, ignorando el padding) que sacaba el enunciado del
    // contenedor. La accesibilidad la garantiza aria-labelledby.
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="rounded-2xl border border-border bg-surface p-4 sm:p-5"
    >
      {/* Enunciado del ítem */}
      <p id={labelId} className="mb-3 flex gap-2 text-sm font-medium text-text">
        <span
          aria-hidden="true"
          className="font-display text-xs font-semibold text-text-muted"
        >
          {itemIndex + 1}.
        </span>
        <span>{item.text}</span>
      </p>

      {/* Opciones de respuesta */}
      <div className="space-y-2">
        {options.map((option) => {
          const optionId = `${labelId}-opt-${option.value}`;
          const isSelected = selectedValue === option.value;

          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                isSelected
                  ? "border-primary/60 bg-primary/10 text-text"
                  : "border-border bg-surface-elevated text-text-muted hover:border-primary/30 hover:text-text"
              }`}
            >
              <input
                id={optionId}
                type="radio"
                name={`item-${item.id}`}
                value={option.value}
                checked={isSelected}
                onChange={() => onChange(item.id, option.value)}
                className="h-4 w-4 shrink-0 accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`${option.label} (${option.value} puntos)`}
              />
              <span className="flex-1">{option.label}</span>
              <span
                aria-hidden="true"
                className="shrink-0 font-mono text-xs text-text-muted"
              >
                {option.value}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Página de cuestionario de una escala clínica.
 *
 * PRIVACIDAD: ninguna respuesta ni resultado se escribe fuera de la memoria
 * de este componente. Sin fetch, sin localStorage, sin cookies.
 *
 * @param props parámetros de ruta con el id de la escala
 * @returns la página del cuestionario, o 404 si el id no existe
 */
export default function ScaleDetailPage({
  params,
}: ScaleDetailPageProps): JSX.Element {
  const scale = getScale(params.id);

  if (!scale) {
    notFound();
  }

  // Respuestas del usuario: Record<itemId, valorSeleccionado>
  // Solo vive en memoria — sin persistencia.
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [showResult, setShowResult] = useState(false);

  /** Registra la respuesta de un ítem en el estado local (sin persistir). */
  const handleAnswer = useCallback((itemId: string, value: number): void => {
    setAnswers((prev) => ({ ...prev, [itemId]: value }));
    // Si se cambia una respuesta tras ver el resultado, ocultarlo para que
    // el usuario vea explícitamente el nuevo resultado.
    setShowResult(false);
  }, []);

  // Scoring en vivo (no se guarda).
  const scoreResult = useMemo(
    () => scoreScale(scale, answers),
    [scale, answers],
  );

  // Detecta si algún ítem de alerta tiene respuesta ≥ 1.
  const hasCrisisAlert = useMemo<boolean>(() => {
    if (!scale.alertItemIds || scale.alertItemIds.length === 0) return false;
    return scale.alertItemIds.some((id) => (answers[id] ?? 0) >= 1);
  }, [scale.alertItemIds, answers]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      {/* Navegación de regreso al listado */}
      <Link
        href="/escalas"
        className="inline-flex items-center gap-1.5 rounded-lg py-1 pr-2 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="Volver al listado de escalas"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Volver a Escalas
      </Link>

      {/* Encabezado de la escala */}
      <header className="mt-4 space-y-2">
        <span className="inline-block rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
          Salud Mental
        </span>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          {scale.name}
        </h1>
        <p className="text-sm text-text-muted">{scale.fullName}</p>
        <p className="text-sm text-text-muted">{scale.description}</p>
      </header>

      {/* Aviso de crisis — SIEMPRE visible si ítem de alerta ≥ 1 */}
      {hasCrisisAlert && (
        <div
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
          className="mt-6 flex items-start gap-3 rounded-2xl border border-severity-contraindicated/50 bg-severity-contraindicated/10 px-4 py-4"
        >
          <PhoneCall
            aria-hidden="true"
            className="mt-0.5 h-5 w-5 shrink-0 text-severity-contraindicated"
          />
          <div>
            <p className="font-display text-sm font-semibold text-severity-contraindicated">
              Aviso de seguridad
            </p>
            <p className="mt-1 text-sm text-text">
              Si tú o alguien corre peligro, llamá a la{" "}
              <strong>Línea 113 del MINSA</strong> (opción salud mental) o a{" "}
              <strong>emergencias</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Stem — instrucción introductoria */}
      <div className="mt-6 rounded-2xl border border-border bg-surface-elevated px-4 py-4">
        <p className="text-sm font-medium text-text" aria-live="polite">
          {scale.stem}
        </p>
      </div>

      {/* Ítems del cuestionario */}
      <form
        onSubmit={(e) => e.preventDefault()}
        aria-label={`Cuestionario ${scale.name}`}
        className="mt-6 space-y-4"
      >
        {scale.items.map((item, index) => {
          const options = item.options ?? scale.defaultOptions;
          return (
            <ScaleItemCard
              key={item.id}
              item={item}
              options={options}
              selectedValue={answers[item.id]}
              itemIndex={index}
              onChange={handleAnswer}
            />
          );
        })}

        {/* Botón Ver resultado */}
        <div className="flex items-center justify-end gap-3 pt-2">
          {!scoreResult.complete && (
            <p className="text-xs text-text-muted" role="status" aria-live="polite">
              {scale.items.length - Object.keys(answers).length}{" "}
              {scale.items.length - Object.keys(answers).length === 1
                ? "ítem sin responder"
                : "ítems sin responder"}
            </p>
          )}
          <button
            type="button"
            disabled={!scoreResult.complete}
            onClick={() => setShowResult(true)}
            aria-disabled={!scoreResult.complete}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
            Ver resultado
          </button>
        </div>
      </form>

      {/* Panel de resultado — visible solo tras pulsar el botón */}
      {showResult && scoreResult.complete && (
        <section
          role="status"
          aria-live="polite"
          aria-label="Resultado del cuestionario"
          aria-atomic="true"
          className="mt-8 space-y-4"
        >
          {/* Encabezado del resultado */}
          <h2 className="font-display text-lg font-semibold text-text">
            Resultado
          </h2>

          {/* Puntaje + banda */}
          <div
            className={`rounded-2xl border p-6 ${
              scoreResult.band
                ? `${SEVERITY_STYLES[scoreResult.band.severity].bg} ${SEVERITY_STYLES[scoreResult.band.severity].border}`
                : "border-border bg-surface"
            }`}
          >
            <div className="flex items-baseline gap-3">
              <span className="font-display text-4xl font-bold text-text">
                {scoreResult.total}
              </span>
              <span className="text-base text-text-muted">
                / {scale.bands[scale.bands.length - 1]?.max ?? "?"}
              </span>
              {scoreResult.band && (
                <span
                  className={`ml-auto rounded-lg px-3 py-1 text-sm font-semibold ${SEVERITY_STYLES[scoreResult.band.severity].badge}`}
                  aria-label={`Categoría: ${scoreResult.band.label}`}
                >
                  {scoreResult.band.label}
                </span>
              )}
            </div>

            {/* Consejo clínico de la banda */}
            {scoreResult.band?.advice && (
              <p className="mt-3 text-sm text-text">
                {scoreResult.band.advice}
              </p>
            )}
          </div>

          {/* Tabla de bandas de referencia */}
          <details className="rounded-2xl border border-border bg-surface">
            <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              Ver escala de interpretación
            </summary>
            <div className="divide-y divide-border border-t border-border">
              {scale.bands.map((band) => {
                const styles = SEVERITY_STYLES[band.severity];
                const isActive =
                  scoreResult.total >= band.min &&
                  scoreResult.total <= band.max;
                return (
                  <div
                    key={`${band.min}-${band.max}`}
                    className={`flex items-center justify-between gap-4 px-4 py-3 text-sm ${
                      isActive ? "bg-surface-elevated" : ""
                    }`}
                    aria-current={isActive ? "true" : undefined}
                  >
                    <span className="text-text-muted">
                      {band.min}–{band.max}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${styles.badge}`}
                    >
                      {band.label}
                    </span>
                    {isActive && (
                      <span className="sr-only">(tu resultado)</span>
                    )}
                  </div>
                );
              })}
            </div>
          </details>

          {/* Aviso de crisis repetido al pie del resultado (si aplica) */}
          {hasCrisisAlert && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border border-severity-contraindicated/50 bg-severity-contraindicated/10 px-4 py-4"
            >
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-severity-contraindicated"
              />
              <p className="text-sm text-text">
                Si tú o alguien corre peligro, llamá a la{" "}
                <strong>Línea 113 del MINSA</strong> (opción salud mental) o a{" "}
                <strong>emergencias</strong>.
              </p>
            </div>
          )}

          {/* Disclaimer */}
          <p className="text-xs text-text-muted">{scale.disclaimer}</p>
        </section>
      )}

      {/* Fuente */}
      <section
        aria-label="Fuente"
        className="mt-8 rounded-2xl border border-border bg-surface p-4"
      >
        <h2 className="text-xs font-medium uppercase tracking-wide text-text-muted">
          Fuente
        </h2>
        <p className="mt-1 text-sm text-text-muted">{scale.source}</p>
        <p className="mt-1 text-xs text-text-muted">
          Licencia: {scale.license.replace("_", " ")}
        </p>
      </section>

      {/* Disclaimer al pie */}
      <p className="mt-6 border-t border-border pt-4 text-xs text-text-muted">
        {scale.disclaimer}
      </p>
    </main>
  );
}
