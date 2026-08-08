"use client";

/**
 * Ruta `/pacientes/[id]/mediciones/[measurementId]/editar` — formulario de edicion.
 *
 * Precarga `GET /api/patients/:id/measurements/:measurementId` y presenta el mismo
 * formulario que el de creacion, con los campos precargados. Envía PATCH solo con
 * los campos que cambiaron (patrón buildDiff).
 *
 * Al exito → redirige al detalle de la medicion editada.
 *
 * Accesibilidad:
 *   - Etiquetas explicitas en todos los inputs.
 *   - role="alert" en errores con aria-live="assertive".
 *   - Todos los controles con min-h-[44px] y focus-visible.
 */

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Edit2,
  Loader2,
} from "lucide-react";
import {
  getMeasurement,
  updateMeasurement,
  PatientApiError,
} from "@/lib/patients-api";
import { SCALES, getScale } from "@/lib/scales/registry";
import type {
  ScaleMeasurementDetail,
  UpdateScaleMeasurementInput,
} from "@medex/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Fecha de hoy en formato YYYY-MM-DD. */
function todayIso(): string {
  return new Date().toISOString().split("T")[0] ?? "";
}

/**
 * Calcula el puntaje maximo de una escala sumando los valores maximos de cada item.
 *
 * @param scaleId identificador de la escala
 * @returns puntaje maximo posible o null
 */
function deriveMaxScore(scaleId: string): number | null {
  const scale = getScale(scaleId);
  if (scale === undefined) return null;
  let max = 0;
  for (const item of scale.items) {
    const opts = item.options ?? scale.defaultOptions;
    const itemMax = Math.max(...opts.map((o) => o.value));
    max += itemMax;
  }
  return max;
}

/**
 * Deriva la etiqueta de severidad para un puntaje dado y una escala.
 *
 * @param scaleId identificador de la escala
 * @param score puntaje obtenido
 * @returns etiqueta de banda o null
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

/** Estado de carga inicial de la medicion. */
type LoadState = "loading" | "ok" | "not_found" | "unavailable" | "error";

/** Estado del envio del formulario. */
type SaveState = "idle" | "loading" | "error";

/** Campos editables del formulario de medicion. */
interface MedicionFormValues {
  scale_id: string;
  score_str: string;
  measured_at: string;
  note: string;
}

// ---------------------------------------------------------------------------
// Helper: diff minimo
// ---------------------------------------------------------------------------

/**
 * Compara los valores editados con el original y devuelve solo los campos
 * que cambiaron para minimizar el payload del PATCH.
 *
 * @param original medicion original (precargada)
 * @param edited valores actuales del formulario
 * @returns objeto parcial con solo los campos modificados
 */
function buildMedicionDiff(
  original: ScaleMeasurementDetail,
  edited: MedicionFormValues,
): UpdateScaleMeasurementInput {
  const diff: UpdateScaleMeasurementInput = {};
  const scoreNum = parseInt(edited.score_str, 10);

  if (edited.scale_id !== original.scale_id) {
    diff.scale_id = edited.scale_id;
    const scale = getScale(edited.scale_id);
    diff.scale_name = scale?.name ?? null;
    diff.max_score = deriveMaxScore(edited.scale_id);
  }

  if (!isNaN(scoreNum) && scoreNum !== original.score) {
    diff.score = scoreNum;
  }

  if (edited.measured_at !== original.measured_at) {
    diff.measured_at = edited.measured_at;
  }

  const note = edited.note.trim().length > 0 ? edited.note.trim() : null;
  if (note !== (original.note ?? null)) {
    diff.note = note;
  }

  // Recalcular severidad si cambiaron escala o score.
  const effectiveScaleId =
    diff.scale_id !== undefined ? diff.scale_id : original.scale_id;
  const effectiveScore =
    diff.score !== undefined ? diff.score : original.score;
  if (diff.scale_id !== undefined || diff.score !== undefined) {
    const newSeverity = deriveSeverity(effectiveScaleId, effectiveScore);
    if (newSeverity !== (original.severity ?? null)) {
      diff.severity = newSeverity;
    }
  }

  return diff;
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Formulario de edicion de una medicion de escala clinica existente.
 *
 * @returns la pagina `/pacientes/[id]/mediciones/[measurementId]/editar`
 */
export default function EditarMedicionPage(): JSX.Element {
  const params = useParams<{ id: string; measurementId: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;
  const measurementId = params.measurementId;

  // Carga inicial
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [original, setOriginal] = useState<ScaleMeasurementDetail | null>(null);

  // Campos del formulario (precargados)
  const [scaleId, setScaleId] = useState<string>("");
  const [scoreStr, setScoreStr] = useState<string>("");
  const [measuredAt, setMeasuredAt] = useState<string>(todayIso());
  const [note, setNote] = useState<string>("");

  // Estado del guardado
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  // IDs para accesibilidad
  const scaleSelectId = useId();
  const scoreId = useId();
  const dateId = useId();
  const noteId = useId();

  // ---------------------------------------------------------------------------
  // Carga inicial
  // ---------------------------------------------------------------------------

  /**
   * Carga la medicion original para precargar el formulario.
   */
  const loadMeasurementData = useCallback(async (): Promise<void> => {
    setLoadState("loading");
    setLoadError(null);
    try {
      const data = await getMeasurement(patientId, measurementId);
      setOriginal(data);

      // Precargar campos del formulario.
      setScaleId(data.scale_id);
      setScoreStr(String(data.score));
      setMeasuredAt(data.measured_at);
      setNote(data.note ?? "");

      setLoadState("ok");
    } catch (err: unknown) {
      if (err instanceof PatientApiError) {
        if (err.status === 404) {
          setLoadState("not_found");
        } else if (err.status === 503) {
          setLoadState("unavailable");
        } else {
          setLoadError(err.message);
          setLoadState("error");
        }
      } else {
        setLoadError("Error inesperado al cargar la medicion.");
        setLoadState("error");
      }
    }
  }, [patientId, measurementId]);

  useEffect(() => {
    void loadMeasurementData();
  }, [loadMeasurementData]);

  // ---------------------------------------------------------------------------
  // Derivados
  // ---------------------------------------------------------------------------

  const selectedScaleObj = scaleId.length > 0 ? getScale(scaleId) : undefined;
  const maxScore = scaleId.length > 0 ? deriveMaxScore(scaleId) : null;
  const scoreNum = scoreStr.length > 0 ? parseInt(scoreStr, 10) : NaN;
  const derivedSeverity =
    !isNaN(scoreNum) && scaleId.length > 0
      ? deriveSeverity(scaleId, scoreNum)
      : null;

  // ---------------------------------------------------------------------------
  // Validacion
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
  // Envio
  // ---------------------------------------------------------------------------

  /**
   * Calcula el diff y envia PATCH /patients/:id/measurements/:measurementId.
   * Si no hay cambios, vuelve al detalle directamente.
   *
   * @param event evento de submit del formulario
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canSubmit || original === null) return;

    setSaveState("loading");
    setSaveError(null);

    const diff = buildMedicionDiff(original, {
      scale_id: scaleId,
      score_str: scoreStr,
      measured_at: measuredAt,
      note,
    });

    // Sin cambios → volver al detalle directamente.
    if (Object.keys(diff).length === 0) {
      router.push(
        `/pacientes/${encodeURIComponent(patientId)}/mediciones/${encodeURIComponent(measurementId)}`,
      );
      return;
    }

    try {
      await updateMeasurement(patientId, measurementId, diff);
      router.push(
        `/pacientes/${encodeURIComponent(patientId)}/mediciones/${encodeURIComponent(measurementId)}`,
      );
    } catch (err: unknown) {
      const msg =
        err instanceof PatientApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Error al guardar los cambios.";
      setSaveError(msg);
      setSaveState("error");
    }
  }

  // ---------------------------------------------------------------------------
  // Render — estados de carga/error
  // ---------------------------------------------------------------------------

  const medicionHref = `/pacientes/${encodeURIComponent(patientId)}/mediciones/${encodeURIComponent(measurementId)}`;

  if (loadState === "loading") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <div className="flex items-center gap-2 py-12 text-sm text-text-muted">
          <Loader2
            aria-hidden={true}
            className="h-5 w-5 animate-spin text-primary"
          />
          Cargando medicion...
        </div>
      </main>
    );
  }

  if (loadState === "not_found") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <Link
          href={medicionHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a la medicion
        </Link>
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-6 py-14 text-center"
        >
          <Activity
            aria-hidden={true}
            className="h-10 w-10 text-text-muted opacity-40"
          />
          <p className="font-display text-base font-semibold text-text">
            Medicion no encontrada
          </p>
        </div>
      </main>
    );
  }

  if (loadState === "unavailable") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <Link
          href={medicionHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a la medicion
        </Link>
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-severity-moderate/40 bg-severity-moderate/10 px-4 py-4 text-sm text-text"
        >
          <AlertCircle
            aria-hidden={true}
            className="mt-0.5 h-5 w-5 shrink-0 text-severity-moderate"
          />
          <div>
            <p className="font-medium">Modulo no disponible</p>
            <p className="mt-0.5 text-text-muted">
              El modulo de pacientes aun no esta disponible.
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (loadState === "error") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <Link
          href={medicionHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a la medicion
        </Link>
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-4 text-sm text-text"
        >
          <AlertCircle
            aria-hidden={true}
            className="mt-0.5 h-5 w-5 shrink-0 text-severity-severe"
          />
          <div>
            <p className="font-medium">Error al cargar la medicion</p>
            <p className="mt-0.5 text-text-muted">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadMeasurementData()}
              className="mt-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              Reintentar
            </button>
          </div>
        </div>
      </main>
    );
  }

  // loadState === "ok"
  return (
    <main
      className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Navegacion hacia atras */}
      <Link
        href={medicionHref}
        aria-label="Volver al detalle de la medicion"
        className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver a la medicion
      </Link>

      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <Edit2 aria-hidden={true} className="h-6 w-6 text-primary" />
        <h1
          id={headingId}
          className="font-display text-2xl font-semibold tracking-tight text-text"
        >
          Editar medicion
        </h1>
      </div>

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
        aria-label="Formulario de edicion de medicion de escala"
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
                setScoreStr("");
              }}
              required
              aria-required="true"
              disabled={isLoading}
              aria-label="Selecciona la escala clinica"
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
              aria-label={`Puntaje total${maxScore !== null ? `, entre 0 y ${maxScore}` : ""}`}
              className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${scoreId}-hint`} className="text-xs text-text-muted">
              {maxScore !== null
                ? `Entero entre 0 y ${maxScore}.`
                : "Entero mayor o igual a 0."}
            </p>
          </div>

          {/* Fecha de medicion */}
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
        {/* Severidad derivada (informativo)                                     */}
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
                  ? `El puntaje maximo para ${selectedScaleObj?.name ?? "esta escala"} es ${maxScore}.`
                  : "Puntaje invalido."}
          </p>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* Acciones                                                             */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link
            href={medicionHref}
            aria-label="Cancelar edicion y volver al detalle de la medicion"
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
            {isLoading ? "Guardando..." : "Guardar cambios"}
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
