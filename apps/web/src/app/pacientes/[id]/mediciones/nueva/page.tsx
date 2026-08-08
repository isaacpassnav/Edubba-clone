"use client";

/**
 * Ruta `/pacientes/[id]/mediciones/nueva` — formulario de registro de medicion de escala.
 *
 * Permite al clínico registrar el puntaje de una escala clínica (PHQ-9, GAD-7, etc.)
 * para un paciente en una fecha concreta:
 *   - Selector de escala (de SCALES del registry): muestra nombre, value=id;
 *     al elegir, autocompleta scale_name y max_score.
 *   - Campo score (number, entero ≥0; si conoce el max, valida score ≤ max y lo muestra).
 *   - Fecha de medición (date, default hoy).
 *   - Severidad (texto opcional; derivado del registry si es fácil).
 *   - Nota libre opcional (cifrada en backend).
 *
 * Al éxito → vuelve a la ficha del paciente (sección seguimiento).
 * Maneja errores 400/404/503.
 *
 * Accesibilidad:
 *   - Todos los controles con etiquetas explícitas y min-h-[44px].
 *   - role="alert" en errores con aria-live="assertive".
 *   - Textos de ayuda vinculados con aria-describedby.
 */

import { useId, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Loader2,
} from "lucide-react";
import { createMeasurement, PatientApiError } from "@/lib/patients-api";
import { SCALES, getScale } from "@/lib/scales/registry";
import type { CreateScaleMeasurementInput } from "@medex/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Fecha de hoy en formato YYYY-MM-DD. */
function todayIso(): string {
  return new Date().toISOString().split("T")[0] ?? "";
}

/**
 * Calcula el puntaje máximo de una escala sumando los valores máximos de cada ítem.
 * Devuelve null si la escala no está en el registro.
 *
 * @param scaleId identificador de la escala (ej. "phq9")
 * @returns puntaje máximo posible o null
 */
function deriveMaxScore(scaleId: string): number | null {
  const scale = getScale(scaleId);
  if (scale === undefined) return null;
  let max = 0;
  for (const item of scale.items) {
    // Cada ítem usa las opciones propias o las por defecto de la escala.
    const opts = item.options ?? scale.defaultOptions;
    const itemMax = Math.max(...opts.map((o) => o.value));
    max += itemMax;
  }
  return max;
}

/**
 * Deriva la etiqueta de severidad para un puntaje dado y una escala.
 * Devuelve null si la escala no está registrada o el puntaje no cae en ninguna banda.
 *
 * @param scaleId identificador de la escala
 * @param score puntaje obtenido
 * @returns etiqueta de banda (ej. "Moderada") o null
 */
function deriveSeverity(scaleId: string, score: number): string | null {
  const scale = getScale(scaleId);
  if (scale === undefined) return null;
  const band = scale.bands.find((b) => score >= b.min && score <= b.max);
  return band?.label ?? null;
}

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado del envío del formulario. */
type SaveState = "idle" | "loading" | "error";

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Formulario de registro de nueva medición de escala clínica.
 *
 * @returns la página `/pacientes/[id]/mediciones/nueva`
 */
export default function NuevaMedicionPage(): JSX.Element {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;

  // Campos del formulario
  const [scaleId, setScaleId] = useState<string>("");
  const [scoreStr, setScoreStr] = useState<string>("");
  const [measuredAt, setMeasuredAt] = useState<string>(todayIso());
  const [note, setNote] = useState<string>("");

  // Derivados de la escala seleccionada
  const selectedScale = scaleId.length > 0 ? getScale(scaleId) : undefined;
  const maxScore = scaleId.length > 0 ? deriveMaxScore(scaleId) : null;
  const scoreNum = scoreStr.length > 0 ? parseInt(scoreStr, 10) : NaN;
  const derivedSeverity =
    !isNaN(scoreNum) && scaleId.length > 0
      ? deriveSeverity(scaleId, scoreNum)
      : null;

  // Estado del guardado
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  // IDs para accesibilidad
  const scaleSelectId = useId();
  const scoreId = useId();
  const dateId = useId();
  const noteId = useId();

  // ---------------------------------------------------------------------------
  // Validación
  // ---------------------------------------------------------------------------

  const scoreValid =
    !isNaN(scoreNum) &&
    scoreNum >= 0 &&
    Number.isInteger(scoreNum) &&
    (maxScore === null || scoreNum <= maxScore);

  const canSubmit =
    scaleId.length > 0 && measuredAt.length > 0 && scoreValid;

  const isLoading = saveState === "loading";

  // ---------------------------------------------------------------------------
  // Envío
  // ---------------------------------------------------------------------------

  /**
   * Construye el payload y llama POST /patients/:id/measurements.
   * Al éxito redirige a la ficha del paciente.
   *
   * @param event evento de submit del formulario
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canSubmit) return;

    setSaveState("loading");
    setSaveError(null);

    const input: CreateScaleMeasurementInput = {
      scale_id: scaleId,
      scale_name: selectedScale?.name ?? null,
      score: scoreNum,
      max_score: maxScore,
      severity: derivedSeverity,
      measured_at: measuredAt,
      note: note.trim().length > 0 ? note.trim() : null,
    };

    try {
      await createMeasurement(patientId, input);
      // Al éxito volver a la ficha del paciente (sección seguimiento).
      router.push(`/pacientes/${encodeURIComponent(patientId)}`);
    } catch (err: unknown) {
      const msg =
        err instanceof PatientApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Error al guardar la medicion. Intenta de nuevo.";
      setSaveError(msg);
      setSaveState("error");
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <main
      className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Navegación hacia atrás */}
      <Link
        href={`/pacientes/${encodeURIComponent(patientId)}`}
        aria-label="Volver a la ficha del paciente"
        className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver al paciente
      </Link>

      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <Activity aria-hidden={true} className="h-6 w-6 text-primary" />
        <h1
          id={headingId}
          className="font-display text-2xl font-semibold tracking-tight text-text"
        >
          Registrar medicion
        </h1>
      </div>
      <p className="mt-1 text-sm text-text-muted">
        Registra el puntaje de una escala clinica para el seguimiento del paciente.
      </p>

      {/* Error de guardado */}
      {saveState === "error" && saveError !== null && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-6 flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
        >
          <AlertCircle
            aria-hidden={true}
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
          />
          <span>{saveError}</span>
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        aria-label="Formulario de nueva medicion de escala"
        className="mt-6 flex flex-col gap-5"
      >
        {/* ------------------------------------------------------------------ */}
        {/* Selector de escala                                                   */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={scaleSelectId} className="text-sm font-medium text-text">
            Escala clinica{" "}
            <span aria-hidden="true" className="text-severity-severe">
              *
            </span>
          </label>
          <div className="relative">
            <select
              id={scaleSelectId}
              value={scaleId}
              onChange={(e) => {
                setScaleId(e.target.value);
                // Resetea score al cambiar de escala para evitar valores fuera de rango.
                setScoreStr("");
              }}
              required
              aria-required="true"
              disabled={isLoading}
              aria-describedby={`${scaleSelectId}-hint`}
              aria-label="Selecciona la escala clinica a registrar"
              className="min-h-[44px] w-full appearance-none rounded-xl border border-border bg-surface px-4 py-2.5 pr-10 text-sm text-text focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="" disabled>
                Selecciona una escala...
              </option>
              {SCALES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.fullName.length > 40 ? `${s.fullName.slice(0, 40)}…` : s.fullName}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden={true}
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
            />
          </div>
          <p id={`${scaleSelectId}-hint`} className="text-xs text-text-muted">
            Elige la escala que aplicaste en sesion. El rango del puntaje se actualizara automaticamente.
          </p>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Score + Fecha                                                        */}
        {/* ------------------------------------------------------------------ */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Puntaje */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={scoreId} className="text-sm font-medium text-text">
              Puntaje total{" "}
              <span aria-hidden="true" className="text-severity-severe">
                *
              </span>
            </label>
            <input
              id={scoreId}
              type="number"
              inputMode="numeric"
              value={scoreStr}
              onChange={(e) => setScoreStr(e.target.value)}
              required
              aria-required="true"
              min={0}
              max={maxScore ?? undefined}
              step={1}
              disabled={isLoading}
              aria-describedby={`${scoreId}-hint`}
              placeholder={maxScore !== null ? `0 – ${maxScore}` : "0"}
              aria-label={`Puntaje total obtenido${maxScore !== null ? `, entre 0 y ${maxScore}` : ""}`}
              className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${scoreId}-hint`} className="text-xs text-text-muted">
              {maxScore !== null
                ? `Entero entre 0 y ${maxScore}.`
                : "Entero mayor o igual a 0."}
            </p>
          </div>

          {/* Fecha de medición */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={dateId} className="text-sm font-medium text-text">
              Fecha de medicion{" "}
              <span aria-hidden="true" className="text-severity-severe">
                *
              </span>
            </label>
            <input
              id={dateId}
              type="date"
              value={measuredAt}
              onChange={(e) => setMeasuredAt(e.target.value)}
              required
              aria-required="true"
              max={todayIso()}
              disabled={isLoading}
              aria-label="Fecha en que se aplico la escala al paciente"
              className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Severidad derivada (solo informativo)                                */}
        {/* ------------------------------------------------------------------ */}
        {derivedSeverity !== null && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm"
          >
            <span className="text-text-muted">Interpretacion automatica:</span>
            <span className="font-medium text-text">{derivedSeverity}</span>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* Nota libre opcional                                                  */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={noteId} className="text-sm font-medium text-text">
            Nota clinica{" "}
            <span className="font-normal text-text-muted">(opcional)</span>
          </label>
          <textarea
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            disabled={isLoading}
            aria-describedby={`${noteId}-hint`}
            placeholder="Observaciones, contexto de la sesion, factores relevantes..."
            className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
          <p id={`${noteId}-hint`} className="text-xs text-text-muted">
            Texto libre cifrado (AES-256). Solo tu puedes leerlo.
          </p>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Validacion inline                                                    */}
        {/* ------------------------------------------------------------------ */}
        {!scoreValid && scoreStr.length > 0 && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs text-severity-severe"
          >
            {isNaN(scoreNum) || !Number.isInteger(scoreNum)
              ? "El puntaje debe ser un numero entero."
              : scoreNum < 0
                ? "El puntaje no puede ser negativo."
                : maxScore !== null && scoreNum > maxScore
                  ? `El puntaje maxino para ${selectedScale?.name ?? "esta escala"} es ${maxScore}.`
                  : "Puntaje invalido."}
          </p>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* Acciones                                                             */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link
            href={`/pacientes/${encodeURIComponent(patientId)}`}
            aria-label="Cancelar y volver a la ficha del paciente"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-surface px-5 py-2.5 text-sm font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={!canSubmit || isLoading}
            aria-busy={isLoading}
            aria-disabled={!canSubmit}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading && (
              <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
            )}
            {isLoading ? "Guardando..." : "Guardar medicion"}
          </button>
        </div>
      </form>

      {/* Disclaimer al pie */}
      <p className="mt-8 border-t border-border pt-4 text-xs text-text-muted">
        Datos de seguimiento cifrados y privados (secreto profesional).
      </p>
    </main>
  );
}
