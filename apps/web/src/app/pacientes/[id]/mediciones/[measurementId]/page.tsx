"use client";

/**
 * Ruta `/pacientes/[id]/mediciones/[measurementId]` — detalle de una medicion de escala.
 *
 * Carga `GET /api/patients/:id/measurements/:measurementId` y muestra:
 *   - Escala (nombre), fecha, score/max, severidad.
 *   - Nota libre descifrada (si existe).
 *   - Botones: "Editar" (→ .../editar) y "Archivar" (confirm; POST archive).
 *   - Enlace "Volver al paciente".
 *
 * Maneja:
 *   - 404 → "Medicion no encontrada".
 *   - 503 → mensaje de modulo no disponible.
 *   - Archivado exitoso → redirige a /pacientes/[id].
 *
 * Accesibilidad:
 *   - Secciones con role="region" y aria-labelledby.
 *   - Dialogo de confirmacion de archivado: role="alertdialog".
 *   - Todos los botones con aria-label y min-h [44px].
 */

import { useCallback, useEffect, useId, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowLeft,
  Edit2,
  Loader2,
} from "lucide-react";
import {
  archiveMeasurement,
  getMeasurement,
  PatientApiError,
} from "@/lib/patients-api";
import type { ScaleMeasurementDetail } from "@medex/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Formatea una fecha ISO YYYY-MM-DD en español largo.
 *
 * @param dateStr fecha en formato ISO
 * @returns cadena localizada ej. "15 de junio de 2026"
 */
function formatDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const d = new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("es-PE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado de carga de la medicion. */
type LoadState = "loading" | "ok" | "not_found" | "unavailable" | "error";

/** Estado del flujo de archivado. */
type ArchiveState = "idle" | "confirming" | "loading" | "error";

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Detalle de una medicion de escala clinica.
 *
 * @returns la pagina `/pacientes/[id]/mediciones/[measurementId]`
 */
export default function MedicionDetallePage(): JSX.Element {
  const params = useParams<{ id: string; measurementId: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;
  const measurementId = params.measurementId;

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [measurement, setMeasurement] = useState<ScaleMeasurementDetail | null>(null);

  const [archiveState, setArchiveState] = useState<ArchiveState>("idle");
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Carga
  // ---------------------------------------------------------------------------

  /**
   * Carga el detalle de la medicion con la nota descifrada.
   */
  const loadMeasurement = useCallback(async (): Promise<void> => {
    setLoadState("loading");
    setLoadError(null);
    try {
      const data = await getMeasurement(patientId, measurementId);
      setMeasurement(data);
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
    void loadMeasurement();
  }, [loadMeasurement]);

  // ---------------------------------------------------------------------------
  // Archivado
  // ---------------------------------------------------------------------------

  /**
   * Ejecuta el archivado de la medicion tras la confirmacion del clinico.
   * Al exito redirige a la ficha del paciente.
   */
  async function handleArchiveConfirm(): Promise<void> {
    setArchiveState("loading");
    setArchiveError(null);
    try {
      await archiveMeasurement(patientId, measurementId);
      router.push(`/pacientes/${encodeURIComponent(patientId)}`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Error al archivar la medicion.";
      setArchiveError(msg);
      setArchiveState("error");
    }
  }

  // ---------------------------------------------------------------------------
  // Render — estados de carga/error
  // ---------------------------------------------------------------------------

  const backHref = `/pacientes/${encodeURIComponent(patientId)}`;

  if (loadState === "loading") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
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
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <Link
          href={backHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver al paciente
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
          <p className="text-sm text-text-muted">
            La medicion no existe o no tienes acceso a ella.
          </p>
        </div>
      </main>
    );
  }

  if (loadState === "unavailable") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <Link
          href={backHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver al paciente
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
              El modulo de pacientes aun no esta disponible. Contacta al
              administrador.
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (loadState === "error") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <Link
          href={backHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver al paciente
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
              onClick={() => void loadMeasurement()}
              className="mt-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              Reintentar
            </button>
          </div>
        </div>
      </main>
    );
  }

  // loadState === "ok" — measurement siempre no-null aqui
  if (measurement === null) return <></>;

  const isArchived = measurement.archived_at !== null;
  const editHref = `/pacientes/${encodeURIComponent(patientId)}/mediciones/${encodeURIComponent(measurementId)}/editar`;
  const scaleName = measurement.scale_name ?? measurement.scale_id.toUpperCase();

  return (
    <main
      className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Navegacion hacia atras */}
      <Link
        href={backHref}
        aria-label="Volver a la ficha del paciente"
        className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver al paciente
      </Link>

      {/* Encabezado */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              <Activity aria-hidden={true} className="h-3 w-3" />
              {scaleName}
            </span>
            {isArchived && (
              <span
                aria-label="Medicion archivada"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text-muted"
              >
                <Archive aria-hidden={true} className="h-3 w-3" />
                Archivada
              </span>
            )}
          </div>

          <h1
            id={headingId}
            className="mt-2 font-display text-2xl font-semibold tracking-tight text-text"
          >
            Medicion de escala
          </h1>
          <time
            dateTime={measurement.measured_at}
            className="mt-0.5 block text-sm text-text-muted"
          >
            {formatDate(measurement.measured_at)}
          </time>
        </div>

        {/* Acciones (solo si no archivada) */}
        {!isArchived && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={editHref}
              aria-label="Editar esta medicion de escala"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Edit2 aria-hidden={true} className="h-4 w-4" />
              Editar
            </Link>
            <button
              type="button"
              onClick={() => setArchiveState("confirming")}
              aria-label="Archivar esta medicion de escala"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text-muted transition-colors hover:border-severity-severe/50 hover:text-severity-severe focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-severity-severe focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Archive aria-hidden={true} className="h-4 w-4" />
              Archivar
            </button>
          </div>
        )}
      </div>

      {/* Modal de confirmacion de archivado */}
      {(archiveState === "confirming" ||
        archiveState === "loading" ||
        archiveState === "error") && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="archive-measurement-dialog-title"
          aria-describedby="archive-measurement-dialog-desc"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xl">
            <h2
              id="archive-measurement-dialog-title"
              className="font-display text-lg font-semibold text-text"
            >
              Archivar medicion
            </h2>
            <p
              id="archive-measurement-dialog-desc"
              className="mt-2 text-sm text-text-muted"
            >
              La medicion de{" "}
              <span className="font-medium text-text">{scaleName}</span> del{" "}
              <span className="font-medium text-text">
                {formatDate(measurement.measured_at)}
              </span>{" "}
              dejara de aparecer en la grafica y la lista activa. Esta accion no
              borra los datos.
            </p>

            {archiveState === "error" && archiveError !== null && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-severity-severe/40 bg-severity-severe/10 px-3 py-2 text-xs text-text"
              >
                <AlertCircle
                  aria-hidden={true}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-severity-severe"
                />
                {archiveError}
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setArchiveState("idle");
                  setArchiveError(null);
                }}
                disabled={archiveState === "loading"}
                aria-label="Cancelar archivado de la medicion"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleArchiveConfirm()}
                disabled={archiveState === "loading"}
                aria-busy={archiveState === "loading"}
                aria-label="Confirmar archivado de la medicion"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-severity-severe/30 bg-severity-severe/10 px-4 text-sm font-medium text-severity-severe transition-colors hover:bg-severity-severe/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-severity-severe focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"
              >
                {archiveState === "loading" && (
                  <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
                )}
                {archiveState === "loading" ? "Archivando..." : "Si, archivar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/* Datos de la medicion                                                   */}
      {/* -------------------------------------------------------------------- */}
      <div className="mt-8 flex flex-col gap-4">
        {/* Puntaje y escala */}
        <section
          role="region"
          aria-labelledby="medicion-score-heading"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <h2
            id="medicion-score-heading"
            className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-muted"
          >
            Resultado
          </h2>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-text-muted">Escala</dt>
              <dd className="mt-0.5 text-sm font-medium text-text">{scaleName}</dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Puntaje</dt>
              <dd className="mt-0.5 text-sm text-text">
                <span className="font-semibold text-lg text-text">
                  {measurement.score}
                </span>
                {measurement.max_score !== null && (
                  <span className="text-text-muted">/{measurement.max_score}</span>
                )}
              </dd>
            </div>
            {measurement.severity !== null && (
              <div>
                <dt className="text-xs text-text-muted">Severidad</dt>
                <dd className="mt-0.5">
                  <span className="inline-flex items-center rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text">
                    {measurement.severity}
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-text-muted">Fecha</dt>
              <dd className="mt-0.5 text-sm text-text">
                <time dateTime={measurement.measured_at}>
                  {formatDate(measurement.measured_at)}
                </time>
              </dd>
            </div>
          </dl>
        </section>

        {/* Nota clinica (si existe) */}
        {measurement.note !== null && measurement.note.trim().length > 0 && (
          <section
            role="region"
            aria-labelledby="medicion-note-heading"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <h2
              id="medicion-note-heading"
              className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              Nota clinica
            </h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-text">
              {measurement.note}
            </p>
          </section>
        )}
      </div>

      {/* Disclaimer al pie */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Datos de seguimiento cifrados y privados (secreto profesional).
      </p>
    </main>
  );
}
