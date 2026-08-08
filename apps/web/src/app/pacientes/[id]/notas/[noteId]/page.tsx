"use client";

/**
 * Ruta `/pacientes/[id]/notas/[noteId]` — detalle de una nota de sesión SOAP.
 *
 * Carga `GET /api/patients/:id/notes/:noteId` y muestra:
 *   - Tipo de nota (badge), fecha de sesión.
 *   - Las 4 secciones SOAP (oculta las vacías/null).
 *   - Diagnóstico CIE-11 si existe (código + título).
 *   - Botones: "Editar" (→ .../editar) y "Archivar" (con confirm).
 *   - Enlace "Volver al paciente".
 *
 * Maneja:
 *   - 404 → "Nota no encontrada".
 *   - 503 → mensaje de módulo no disponible.
 *   - Archivado exitoso → redirige a /pacientes/[id].
 *
 * Accesibilidad:
 *   - Secciones SOAP con role="region" y aria-labelledby.
 *   - Diálogo de confirmación de archivado: role="alertdialog".
 *   - Todos los botones con aria-label y min-h [44px].
 *   - focus-visible en todos los controles interactivos.
 */

import { useCallback, useEffect, useId, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Edit2,
  FileText,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { archiveNote, getNote, PatientApiError } from "@/lib/patients-api";
import type { SessionNoteDetail, SessionNoteType } from "@medex/types";
import { RiskBadge } from "@/components/patients/RiskBadge";

// ---------------------------------------------------------------------------
// Constantes de UI
// ---------------------------------------------------------------------------

/** Etiqueta en español para SessionNoteType. */
const NOTE_TYPE_LABEL: Record<SessionNoteType, string> = {
  primera_evaluacion: "Primera evaluación",
  seguimiento: "Seguimiento",
  crisis: "Crisis",
  alta: "Alta",
};

/** Clases de color para el badge por tipo. */
const NOTE_TYPE_COLOR: Record<SessionNoteType, string> = {
  primera_evaluacion: "border-primary/40 bg-primary/10 text-primary",
  seguimiento: "border-severity-none/40 bg-severity-none/10 text-severity-none",
  crisis:
    "border-severity-severe/40 bg-severity-severe/10 text-severity-severe",
  alta: "border-severity-moderate/40 bg-severity-moderate/10 text-severity-moderate",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Formatea una fecha ISO YYYY-MM-DD en español largo (dd/mm/aaaa).
 *
 * @param dateStr fecha en formato ISO
 * @returns cadena formateada o el valor original si no parseable
 */
function formatDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-");
  if (year === undefined || month === undefined || day === undefined)
    return dateStr;
  const d = new Date(Number(year), Number(month) - 1, Number(day));
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado de carga de la nota. */
type NoteLoadState = "loading" | "ok" | "not_found" | "unavailable" | "error";

/** Estado del flujo de archivado. */
type ArchiveState = "idle" | "confirming" | "loading" | "error";

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Detalle completo de una nota de sesión SOAP.
 *
 * @returns la página `/pacientes/[id]/notas/[noteId]`
 */
export default function NotaDetallePage(): JSX.Element {
  const params = useParams<{ id: string; noteId: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;
  const noteId = params.noteId;

  const [loadState, setLoadState] = useState<NoteLoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState<SessionNoteDetail | null>(null);

  const [archiveState, setArchiveState] = useState<ArchiveState>("idle");
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Carga
  // ---------------------------------------------------------------------------

  /**
   * Carga el detalle completo de la nota (SOAP descifrado).
   */
  const loadNote = useCallback(async (): Promise<void> => {
    setLoadState("loading");
    setLoadError(null);
    try {
      const data = await getNote(patientId, noteId);
      setNote(data);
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
        setLoadError("Error inesperado al cargar la nota.");
        setLoadState("error");
      }
    }
  }, [patientId, noteId]);

  useEffect(() => {
    void loadNote();
  }, [loadNote]);

  // ---------------------------------------------------------------------------
  // Archivado
  // ---------------------------------------------------------------------------

  /**
   * Ejecuta el archivado de la nota tras la confirmación del clínico.
   * Al éxito redirige a la ficha del paciente.
   */
  async function handleArchiveConfirm(): Promise<void> {
    setArchiveState("loading");
    setArchiveError(null);
    try {
      await archiveNote(patientId, noteId);
      router.push(`/pacientes/${encodeURIComponent(patientId)}`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Error al archivar la nota.";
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
          Cargando nota...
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
          <FileText
            aria-hidden={true}
            className="h-10 w-10 text-text-muted opacity-40"
          />
          <p className="font-display text-base font-semibold text-text">
            Nota no encontrada
          </p>
          <p className="text-sm text-text-muted">
            La nota no existe o no tienes acceso a ella.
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
            <p className="font-medium">Error al cargar la nota</p>
            <p className="mt-0.5 text-text-muted">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadNote()}
              className="mt-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              Reintentar
            </button>
          </div>
        </div>
      </main>
    );
  }

  // loadState === "ok" — note siempre no-null aquí
  if (note === null) return <></>;

  const isArchived = note.archived_at !== null;
  const editHref = `/pacientes/${encodeURIComponent(patientId)}/notas/${encodeURIComponent(noteId)}/editar`;
  const hasHighRisk = note.risk_level === "high";

  return (
    <main
      className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Navegación hacia atrás */}
      <Link
        href={backHref}
        aria-label="Volver a la ficha del paciente"
        className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver al paciente
      </Link>

      {/* Banner de riesgo alto */}
      {hasHighRisk && (
        <div
          role="alert"
          aria-live="assertive"
          className="mb-6 flex items-start gap-3 rounded-xl border border-severity-severe/60 bg-severity-severe/10 px-4 py-3 text-sm text-severity-severe"
        >
          <ShieldAlert
            aria-hidden={true}
            className="mt-0.5 h-5 w-5 shrink-0"
          />
          <span className="font-medium">
            Riesgo alto registrado en esta sesion. Revisar plan de seguridad y
            activar protocolo de crisis si corresponde.
          </span>
        </div>
      )}

      {/* Encabezado */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Badge de tipo */}
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${NOTE_TYPE_COLOR[note.note_type]}`}
            >
              {NOTE_TYPE_LABEL[note.note_type]}
            </span>
            {isArchived && (
              <span
                aria-label="Nota archivada"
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
            Nota de sesion
          </h1>
          <time
            dateTime={note.session_date}
            className="mt-0.5 block text-sm text-text-muted"
          >
            {formatDate(note.session_date)}
          </time>
        </div>

        {/* Acciones (solo si no archivada) */}
        {!isArchived && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={editHref}
              aria-label="Editar esta nota de sesion"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Edit2 aria-hidden={true} className="h-4 w-4" />
              Editar
            </Link>
            <button
              type="button"
              onClick={() => setArchiveState("confirming")}
              aria-label="Archivar esta nota de sesion"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text-muted transition-colors hover:border-severity-severe/50 hover:text-severity-severe focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-severity-severe focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Archive aria-hidden={true} className="h-4 w-4" />
              Archivar
            </button>
          </div>
        )}
      </div>

      {/* Diagnóstico CIE-11 */}
      {note.diagnosis_code !== null && (
        <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            CIE-11
          </span>
          <span className="text-sm font-medium text-text">
            {note.diagnosis_code}
          </span>
          {note.diagnosis_title !== null && (
            <span className="text-sm text-text-muted">
              — {note.diagnosis_title}
            </span>
          )}
        </div>
      )}

      {/* Sección de evaluación de riesgo suicida (solo si fue evaluada) */}
      {note.risk_level !== null && (
        <section
          role="region"
          aria-labelledby="section-riesgo"
          className="mt-4 rounded-xl border border-border bg-surface p-4"
        >
          <h2
            id="section-riesgo"
            className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
          >
            <ShieldAlert aria-hidden={true} className="h-3.5 w-3.5" />
            Evaluacion de riesgo suicida
          </h2>

          {/* Badge de nivel */}
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge level={note.risk_level} size="md" />
          </div>

          {/* Chips de flags activos */}
          {(note.risk_ideation === true ||
            note.risk_plan === true ||
            note.risk_previous_attempt === true) && (
            <ul
              aria-label="Factores de riesgo presentes"
              className="mt-3 flex flex-wrap gap-2"
            >
              {note.risk_ideation === true && (
                <li>
                  <span className="inline-flex items-center rounded-full border border-severity-severe/30 bg-severity-severe/8 px-3 py-1 text-xs font-medium text-severity-severe">
                    Ideacion suicida
                  </span>
                </li>
              )}
              {note.risk_plan === true && (
                <li>
                  <span className="inline-flex items-center rounded-full border border-severity-severe/30 bg-severity-severe/8 px-3 py-1 text-xs font-medium text-severity-severe">
                    Plan estructurado
                  </span>
                </li>
              )}
              {note.risk_previous_attempt === true && (
                <li>
                  <span className="inline-flex items-center rounded-full border border-severity-severe/30 bg-severity-severe/8 px-3 py-1 text-xs font-medium text-severity-severe">
                    Intento(s) previo(s)
                  </span>
                </li>
              )}
            </ul>
          )}

          {/* Detalle (descifrado) */}
          {note.risk_notes !== null &&
            note.risk_notes.trim().length > 0 && (
              <div className="mt-3">
                <p className="mb-1 text-xs font-medium text-text-muted">
                  Detalle / plan de seguridad
                </p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-text">
                  {note.risk_notes}
                </p>
              </div>
            )}
        </section>
      )}

      {/* Modal de confirmación de archivado */}
      {(archiveState === "confirming" ||
        archiveState === "loading" ||
        archiveState === "error") && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="archive-note-dialog-title"
          aria-describedby="archive-note-dialog-desc"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xl">
            <h2
              id="archive-note-dialog-title"
              className="font-display text-lg font-semibold text-text"
            >
              Archivar nota
            </h2>
            <p
              id="archive-note-dialog-desc"
              className="mt-2 text-sm text-text-muted"
            >
              La nota del{" "}
              <span className="font-medium text-text">
                {formatDate(note.session_date)}
              </span>{" "}
              dejara de aparecer en la lista activa. Esta accion no borra los
              datos cifrados.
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
                aria-label="Cancelar archivado de la nota"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleArchiveConfirm()}
                disabled={archiveState === "loading"}
                aria-busy={archiveState === "loading"}
                aria-label="Confirmar archivado de la nota"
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
      {/* Secciones SOAP                                                         */}
      {/* -------------------------------------------------------------------- */}
      <div className="mt-8 flex flex-col gap-4">
        <SoapSection
          sectionId="soap-s"
          label="S — Subjetivo"
          value={note.subjective}
        />
        <SoapSection
          sectionId="soap-o"
          label="O — Objetivo"
          value={note.objective}
        />
        <SoapSection
          sectionId="soap-a"
          label="A — Analisis"
          value={note.assessment}
        />
        <SoapSection
          sectionId="soap-p"
          label="P — Plan"
          value={note.plan}
        />
      </div>

      {/* Disclaimer al pie */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Notas clinicas cifradas (AES-256). Visibles solo para ti (secreto
        profesional).
      </p>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Sub-componentes internos
// ---------------------------------------------------------------------------

/** Props de una sección SOAP del detalle. */
interface SoapSectionProps {
  sectionId: string;
  label: string;
  value: string | null | undefined;
}

/**
 * Sección individual SOAP. Solo se renderiza si el valor tiene contenido.
 *
 * @param props id de sección, etiqueta SOAP y valor descifrado
 * @returns sección accesible o null si el campo está vacío
 */
function SoapSection({
  sectionId,
  label,
  value,
}: SoapSectionProps): JSX.Element | null {
  const hasValue =
    value !== null && value !== undefined && value.trim().length > 0;
  if (!hasValue) return null;

  return (
    <section
      role="region"
      aria-labelledby={sectionId}
      className="rounded-xl border border-border bg-surface p-4"
    >
      <h2
        id={sectionId}
        className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
      >
        {label}
      </h2>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-text">
        {value}
      </p>
    </section>
  );
}
