"use client";

/**
 * Ruta `/pacientes/[id]` — ficha del paciente (EHR-lite).
 *
 * Carga `GET /api/patients/:id` y muestra:
 *   - Alias, sexo, edad (derivada de birth_date en cliente).
 *   - Secciones: datos personales, alergias, condiciones, medicación, notas.
 *   - Chip de consentimiento.
 *   - Botones: "Editar" (→ /pacientes/[id]/editar) y "Archivar" (confirm + POST archive).
 *   - Enlace "Volver a Pacientes".
 *
 * Maneja:
 *   - 404 → "Paciente no encontrado".
 *   - 503 → mensaje de módulo no disponible.
 *   - Archivado exitoso → redirige a /pacientes.
 *
 * Accesibilidad:
 *   - Secciones con role="region" y aria-labelledby.
 *   - Diálogo de confirmación de archivado: role="alertdialog".
 *   - Todos los botones con aria-label descriptivo y min-h [44px].
 */

import { useCallback, useEffect, useId, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Edit2,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  archivePatient,
  getPatient,
  listMeasurements,
  listNotes,
  PatientApiError,
} from "@/lib/patients-api";
import { ScaleTrendChart } from "@/components/patients/ScaleTrendChart";
import { RiskBadge } from "@/components/patients/RiskBadge";
import type {
  PatientDetail,
  PatientSex,
  ScaleMeasurementSummary,
  SessionNoteSummary,
  SessionNoteType,
} from "@medex/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Etiqueta en español para PatientSex. */
const SEX_LABEL: Record<PatientSex, string> = {
  male: "Masculino",
  female: "Femenino",
  intersex: "Intersex",
  unknown: "Desconocido",
};

/**
 * Calcula la edad en años a partir de una fecha ISO YYYY-MM-DD.
 *
 * @param birthDate fecha en formato YYYY-MM-DD o null
 * @returns edad en años enteros, o null
 */
function calcAge(birthDate: string | null): number | null {
  if (birthDate === null || birthDate.length === 0) return null;
  const born = new Date(birthDate);
  if (isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const monthDiff = now.getMonth() - born.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < born.getDate())) {
    age -= 1;
  }
  return age;
}

/**
 * Formatea una fecha ISO YYYY-MM-DD en español (dd/mm/aaaa).
 *
 * @param dateStr fecha en formato ISO o null
 * @returns cadena formateada o "—"
 */
function formatDate(dateStr: string | null): string {
  if (dateStr === null) return "—";
  const [year, month, day] = dateStr.split("-");
  if (year === undefined || month === undefined || day === undefined) return "—";
  return `${day}/${month}/${year}`;
}

// ---------------------------------------------------------------------------
// Helpers de notas
// ---------------------------------------------------------------------------

/** Etiqueta en español para SessionNoteType. */
const NOTE_TYPE_LABEL: Record<SessionNoteType, string> = {
  primera_evaluacion: "Primera evaluación",
  seguimiento: "Seguimiento",
  crisis: "Crisis",
  alta: "Alta",
};

/**
 * Formatea una fecha ISO YYYY-MM-DD en español largo (ej. "15 ene 2026").
 *
 * @param dateStr fecha en formato ISO
 * @returns cadena corta localizada
 */
function formatNoteDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-");
  if (year === undefined || month === undefined || day === undefined) return dateStr;
  const d = new Date(Number(year), Number(month) - 1, Number(day));
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado de carga de la ficha. */
type FichaState = "loading" | "ok" | "not_found" | "unavailable" | "error";

/** Estado del flujo de archivado. */
type ArchiveState = "idle" | "confirming" | "loading" | "error";

/** Estado de carga de la lista de notas. */
type NotesState = "loading" | "ok" | "error";

/** Estado de carga de la lista de mediciones. */
type MeasurementsState = "loading" | "ok" | "error";

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Ficha completa del paciente.
 *
 * @returns la página `/pacientes/[id]`
 */
export default function FichaPacientePage(): JSX.Element {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;

  const [fichaState, setFichaState] = useState<FichaState>("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [patient, setPatient] = useState<PatientDetail | null>(null);

  const [archiveState, setArchiveState] = useState<ArchiveState>("idle");
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // Estado de notas de sesión
  const [notesState, setNotesState] = useState<NotesState>("loading");
  const [notes, setNotes] = useState<SessionNoteSummary[]>([]);
  const [notesError, setNotesError] = useState<string | null>(null);

  // Estado de mediciones de escalas
  const [measurementsState, setMeasurementsState] = useState<MeasurementsState>("loading");
  const [measurements, setMeasurements] = useState<ScaleMeasurementSummary[]>([]);
  const [measurementsError, setMeasurementsError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Carga de la ficha
  // ---------------------------------------------------------------------------

  const loadPatient = useCallback(async (): Promise<void> => {
    setFichaState("loading");
    setErrorMessage(null);
    try {
      const data = await getPatient(patientId);
      setPatient(data);
      setFichaState("ok");
    } catch (err: unknown) {
      if (err instanceof PatientApiError) {
        if (err.status === 404) {
          setFichaState("not_found");
        } else if (err.status === 503) {
          setFichaState("unavailable");
        } else {
          setErrorMessage(err.message);
          setFichaState("error");
        }
      } else {
        setErrorMessage("Error inesperado al cargar la ficha.");
        setFichaState("error");
      }
    }
  }, [patientId]);

  useEffect(() => {
    void loadPatient();
  }, [loadPatient]);

  // ---------------------------------------------------------------------------
  // Carga de notas de sesión
  // ---------------------------------------------------------------------------

  /**
   * Carga la lista de notas activas del paciente.
   * Se ejecuta después de que la ficha cargue exitosamente.
   */
  const loadNotes = useCallback(async (): Promise<void> => {
    setNotesState("loading");
    setNotesError(null);
    try {
      const data = await listNotes(patientId, false);
      // Ordenar por fecha de sesión: más reciente primero.
      const sorted = [...data].sort(
        (a, b) =>
          new Date(b.session_date).getTime() - new Date(a.session_date).getTime(),
      );
      setNotes(sorted);
      setNotesState("ok");
    } catch (err: unknown) {
      const msg =
        err instanceof PatientApiError
          ? err.message
          : "Error al cargar las notas de sesión.";
      setNotesError(msg);
      setNotesState("error");
    }
  }, [patientId]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  // ---------------------------------------------------------------------------
  // Carga de mediciones de escalas
  // ---------------------------------------------------------------------------

  /**
   * Carga todas las mediciones activas del paciente para la gráfica y la lista.
   * El orden ASC por measured_at lo garantiza la API.
   */
  const loadMeasurements = useCallback(async (): Promise<void> => {
    setMeasurementsState("loading");
    setMeasurementsError(null);
    try {
      const data = await listMeasurements(patientId, { archived: false });
      setMeasurements(data);
      setMeasurementsState("ok");
    } catch (err: unknown) {
      const msg =
        err instanceof PatientApiError
          ? err.message
          : "Error al cargar las mediciones.";
      setMeasurementsError(msg);
      setMeasurementsState("error");
    }
  }, [patientId]);

  useEffect(() => {
    void loadMeasurements();
  }, [loadMeasurements]);

  // ---------------------------------------------------------------------------
  // Archivado
  // ---------------------------------------------------------------------------

  /**
   * Ejecuta el archivado del paciente tras la confirmación.
   */
  async function handleArchiveConfirm(): Promise<void> {
    setArchiveState("loading");
    setArchiveError(null);
    try {
      await archivePatient(patientId);
      // Al archivar correctamente, volver a la lista.
      router.push("/pacientes");
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Error al archivar el paciente.";
      setArchiveError(msg);
      setArchiveState("error");
    }
  }

  // ---------------------------------------------------------------------------
  // Render — estados de carga/error
  // ---------------------------------------------------------------------------

  if (fichaState === "loading") {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex items-center gap-2 py-12 text-sm text-text-muted">
          <Loader2 aria-hidden={true} className="h-5 w-5 animate-spin text-primary" />
          Cargando ficha...
        </div>
      </main>
    );
  }

  if (fichaState === "not_found") {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <Link
          href="/pacientes"
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a Pacientes
        </Link>
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-6 py-14 text-center"
        >
          <User aria-hidden={true} className="h-10 w-10 text-text-muted opacity-40" />
          <p className="font-display text-base font-semibold text-text">
            Paciente no encontrado
          </p>
          <p className="text-sm text-text-muted">
            El paciente no existe o no tienes acceso a esta ficha.
          </p>
        </div>
      </main>
    );
  }

  if (fichaState === "unavailable") {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <Link
          href="/pacientes"
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a Pacientes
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

  if (fichaState === "error") {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <Link
          href="/pacientes"
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a Pacientes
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
            <p className="font-medium">Error al cargar la ficha</p>
            <p className="mt-0.5 text-text-muted">{errorMessage}</p>
            <button
              type="button"
              onClick={() => void loadPatient()}
              className="mt-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
              Reintentar
            </button>
          </div>
        </div>
      </main>
    );
  }

  // fichaState === "ok" — patient siempre no-null aquí
  if (patient === null) return <></>;

  const age = calcAge(patient.birth_date);
  const isArchived = patient.archived_at !== null;

  return (
    <main
      className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Navegación hacia atrás */}
      <Link
        href="/pacientes"
        aria-label="Volver a la lista de pacientes"
        className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver a Pacientes
      </Link>

      {/* Encabezado del paciente */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1
              id={headingId}
              className="font-display text-2xl font-semibold tracking-tight text-text"
            >
              {patient.display_alias}
            </h1>
            {isArchived && (
              <span
                aria-label="Paciente archivado"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text-muted"
              >
                <Archive aria-hidden={true} className="h-3 w-3" />
                Archivado
              </span>
            )}
          </div>

          {/* Metadatos de cabecera */}
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-text-muted">
            {patient.sex !== null && (
              <span>{SEX_LABEL[patient.sex]}</span>
            )}
            {age !== null && (
              <span>
                {age} {age === 1 ? "año" : "años"}
              </span>
            )}
            {patient.has_consent && (
              <span className="inline-flex items-center gap-1 text-severity-none">
                <CheckCircle2 aria-hidden={true} className="h-3.5 w-3.5" />
                Consentimiento
              </span>
            )}
          </div>
        </div>

        {/* Acciones */}
        {!isArchived && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/pacientes/${encodeURIComponent(patientId)}/editar`}
              aria-label="Editar ficha del paciente"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Edit2 aria-hidden={true} className="h-4 w-4" />
              Editar
            </Link>
            <button
              type="button"
              onClick={() => setArchiveState("confirming")}
              aria-label="Archivar paciente"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-medium text-text-muted transition-colors hover:border-severity-severe/50 hover:text-severity-severe focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-severity-severe focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Archive aria-hidden={true} className="h-4 w-4" />
              Archivar
            </button>
          </div>
        )}
      </div>

      {/* Modal de confirmación de archivado */}
      {(archiveState === "confirming" ||
        archiveState === "loading" ||
        archiveState === "error") && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="archive-dialog-title"
          aria-describedby="archive-dialog-desc"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xl">
            <h2
              id="archive-dialog-title"
              className="font-display text-lg font-semibold text-text"
            >
              Archivar paciente
            </h2>
            <p
              id="archive-dialog-desc"
              className="mt-2 text-sm text-text-muted"
            >
              El paciente{" "}
              <span className="font-medium text-text">
                {patient.display_alias}
              </span>{" "}
              dejara de aparecer en la lista activa. Esta accion no borra los
              datos.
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
                aria-label="Cancelar archivado"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleArchiveConfirm()}
                disabled={archiveState === "loading"}
                aria-busy={archiveState === "loading"}
                aria-label="Confirmar archivado del paciente"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-severity-severe/30 bg-severity-severe/10 px-4 text-sm font-medium text-severity-severe transition-colors hover:bg-severity-severe/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-severity-severe focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60"
              >
                {archiveState === "loading" && (
                  <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
                )}
                {archiveState === "loading" ? "Archivando..." : "Sí, archivar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Secciones de la ficha                                               */}
      {/* ------------------------------------------------------------------ */}
      <div className="mt-8 flex flex-col gap-6">
        {/* Datos personales */}
        <FichaSection
          titleId="section-personal"
          title="Datos personales"
          icon={<ShieldCheck aria-hidden={true} className="h-4 w-4 text-primary" />}
        >
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FichaField label="Nombre completo" value={patient.full_name} />
            <FichaField
              label="Fecha de nacimiento"
              value={
                patient.birth_date !== null
                  ? `${formatDate(patient.birth_date)}${age !== null ? ` (${age} años)` : ""}`
                  : null
              }
            />
            <FichaField
              label="Sexo"
              value={patient.sex !== null ? SEX_LABEL[patient.sex] : null}
            />
          </dl>
        </FichaSection>

        {/* Alergias */}
        <FichaSection
          titleId="section-alergias"
          title="Alergias conocidas"
        >
          <FichaTextBlock value={patient.allergies} />
        </FichaSection>

        {/* Condiciones crónicas */}
        <FichaSection
          titleId="section-condiciones"
          title="Condiciones cronicas"
        >
          <FichaTextBlock value={patient.chronic_conditions} />
        </FichaSection>

        {/* Medicación activa */}
        <FichaSection
          titleId="section-medicacion"
          title="Medicacion activa"
        >
          <FichaTextBlock value={patient.active_medication} />
        </FichaSection>

        {/* Notas libres del paciente */}
        <FichaSection titleId="section-notas" title="Notas clinicas">
          <FichaTextBlock value={patient.notes} />
        </FichaSection>

        {/* Notas de sesión SOAP */}
        <section
          role="region"
          aria-labelledby="section-soap-notas"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2
              id="section-soap-notas"
              className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              <FileText aria-hidden={true} className="h-4 w-4 text-primary" />
              Notas de sesion
            </h2>
            {!isArchived && (
              <Link
                href={`/pacientes/${encodeURIComponent(patientId)}/notas/nueva`}
                aria-label="Crear nueva nota de sesión SOAP"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <Plus aria-hidden={true} className="h-3.5 w-3.5" />
                Nueva nota
              </Link>
            )}
          </div>

          {notesState === "loading" && (
            <div
              aria-live="polite"
              aria-busy="true"
              className="flex items-center gap-2 py-6 text-sm text-text-muted"
            >
              <Loader2
                aria-hidden={true}
                className="h-4 w-4 animate-spin text-primary"
              />
              Cargando notas...
            </div>
          )}

          {notesState === "error" && notesError !== null && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-severity-severe/40 bg-severity-severe/10 px-3 py-2.5 text-sm text-text"
            >
              <AlertCircle
                aria-hidden={true}
                className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
              />
              <div>
                <span>{notesError}</span>
                <button
                  type="button"
                  onClick={() => void loadNotes()}
                  className="ml-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                  Reintentar
                </button>
              </div>
            </div>
          )}

          {notesState === "ok" && notes.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <FileText
                aria-hidden={true}
                className="h-8 w-8 text-text-muted opacity-30"
              />
              <p className="text-sm text-text-muted">
                Aun no hay notas de sesion.
              </p>
              {!isArchived && (
                <Link
                  href={`/pacientes/${encodeURIComponent(patientId)}/notas/nueva`}
                  aria-label="Crear la primera nota de sesión SOAP"
                  className="mt-1 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-primary/40 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <Plus aria-hidden={true} className="h-3.5 w-3.5" />
                  Crear primera nota
                </Link>
              )}
            </div>
          )}

          {notesState === "ok" && notes.length > 0 && (
            <>
              {/* Banner de riesgo alto: si la nota más reciente con riesgo
                  evaluado tiene nivel "high", se muestra arriba de la lista */}
              {notes.some((n) => n.risk_level === "high") && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="mb-3 flex items-start gap-2 rounded-lg border border-severity-severe/60 bg-severity-severe/10 px-3 py-2.5 text-xs text-severity-severe"
                >
                  <span aria-hidden="true" className="mt-0.5 shrink-0 text-base leading-none">
                    &#9888;
                  </span>
                  <span className="font-medium">
                    Este paciente tiene una evaluacion de riesgo ALTO en una
                    sesion reciente.
                  </span>
                </div>
              )}

              <ul
                role="list"
                aria-label="Lista de notas de sesion"
                className="flex flex-col divide-y divide-border"
              >
                {notes.map((note) => {
                  const showRiskBadge =
                    note.risk_level !== null && note.risk_level !== "none";

                  return (
                    <li key={note.id} role="listitem">
                      <Link
                        href={`/pacientes/${encodeURIComponent(patientId)}/notas/${encodeURIComponent(note.id)}`}
                        aria-label={`Ver nota de sesion del ${formatNoteDate(note.session_date)}, tipo ${NOTE_TYPE_LABEL[note.note_type]}${showRiskBadge && note.risk_level !== null ? `, riesgo ${note.risk_level}` : ""}`}
                        className="flex min-h-[52px] items-center gap-3 px-1 py-3 transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset focus-visible:rounded-lg"
                      >
                        {/* Fecha */}
                        <time
                          dateTime={note.session_date}
                          className="w-24 shrink-0 text-xs text-text-muted"
                        >
                          {formatNoteDate(note.session_date)}
                        </time>

                        {/* Badge tipo */}
                        <NoteTypeBadge type={note.note_type} />

                        {/* Badge de riesgo (si aplica, excluye "none") */}
                        {showRiskBadge && note.risk_level !== null && (
                          <RiskBadge level={note.risk_level} size="sm" />
                        )}

                        {/* Diagnóstico CIE-11 (si existe) */}
                        {note.diagnosis_code !== null && (
                          <span
                            aria-label={`Diagnóstico CIE-11: ${note.diagnosis_code}`}
                            className="hidden truncate text-xs text-text-muted sm:block"
                          >
                            {note.diagnosis_code}
                            {note.diagnosis_title !== null && (
                              <span className="ml-1 text-text">
                                {note.diagnosis_title}
                              </span>
                            )}
                          </span>
                        )}

                        {/* Flecha implícita (decorativa) */}
                        <span
                          aria-hidden="true"
                          className="ml-auto text-text-muted"
                        >
                          ›
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        {/* Seguimiento de síntomas */}
        <section
          role="region"
          aria-labelledby="section-seguimiento"
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2
              id="section-seguimiento"
              className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              <Activity aria-hidden={true} className="h-4 w-4 text-primary" />
              Seguimiento de sintomas
            </h2>
            {!isArchived && (
              <Link
                href={`/pacientes/${encodeURIComponent(patientId)}/mediciones/nueva`}
                aria-label="Registrar nueva medicion de escala clinica"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <Plus aria-hidden={true} className="h-3.5 w-3.5" />
                Registrar medicion
              </Link>
            )}
          </div>

          {/* Estado: cargando */}
          {measurementsState === "loading" && (
            <div
              aria-live="polite"
              aria-busy="true"
              className="flex items-center gap-2 py-6 text-sm text-text-muted"
            >
              <Loader2
                aria-hidden={true}
                className="h-4 w-4 animate-spin text-primary"
              />
              Cargando mediciones...
            </div>
          )}

          {/* Estado: error */}
          {measurementsState === "error" && measurementsError !== null && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-severity-severe/40 bg-severity-severe/10 px-3 py-2.5 text-sm text-text"
            >
              <AlertCircle
                aria-hidden={true}
                className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
              />
              <div>
                <span>{measurementsError}</span>
                <button
                  type="button"
                  onClick={() => void loadMeasurements()}
                  className="ml-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                  Reintentar
                </button>
              </div>
            </div>
          )}

          {/* Estado: ok — gráfica + lista */}
          {measurementsState === "ok" && (
            <div className="flex flex-col gap-4">
              {/* Gráfica de evolución */}
              <ScaleTrendChart
                measurements={measurements}
                label={`Evolución de escalas clínicas del paciente ${patient.display_alias}`}
              />

              {/* Lista de mediciones recientes (colapsable) */}
              {measurements.length > 0 && (
                <details className="group flex flex-col gap-1 rounded-lg border border-border bg-surface-elevated/40 px-3 py-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded">
                    <span>Mediciones recientes ({measurements.length})</span>
                    <span aria-hidden className="text-text-muted transition-transform group-open:rotate-90">›</span>
                  </summary>
                  <ul
                    role="list"
                    aria-label="Lista de mediciones de escalas recientes"
                    className="mt-2 flex flex-col divide-y divide-border"
                  >
                    {[...measurements]
                      .sort(
                        (a, b) =>
                          new Date(b.measured_at).getTime() -
                          new Date(a.measured_at).getTime(),
                      )
                      .map((m) => (
                        <li key={m.id} role="listitem">
                          <Link
                            href={`/pacientes/${encodeURIComponent(patientId)}/mediciones/${encodeURIComponent(m.id)}`}
                            aria-label={`Ver medicion de ${m.scale_name ?? m.scale_id} del ${formatNoteDate(m.measured_at)}, puntaje ${m.score}${m.max_score !== null ? ` de ${m.max_score}` : ""}${m.severity !== null ? `, ${m.severity}` : ""}`}
                            className="flex min-h-[52px] items-center gap-3 px-1 py-3 transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset focus-visible:rounded-lg"
                          >
                            {/* Fecha */}
                            <time
                              dateTime={m.measured_at}
                              className="w-24 shrink-0 text-xs text-text-muted"
                            >
                              {formatNoteDate(m.measured_at)}
                            </time>

                            {/* Nombre de escala */}
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">
                              {m.scale_name ?? m.scale_id.toUpperCase()}
                            </span>

                            {/* Score */}
                            <span className="shrink-0 text-sm text-text-muted">
                              {m.score}
                              {m.max_score !== null && (
                                <span className="text-xs">/{m.max_score}</span>
                              )}
                            </span>

                            {/* Severidad badge */}
                            {m.severity !== null && (
                              <span className="hidden shrink-0 rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text-muted sm:inline-flex">
                                {m.severity}
                              </span>
                            )}

                            {/* Flecha implícita */}
                            <span
                              aria-hidden="true"
                              className="ml-auto shrink-0 text-text-muted"
                            >
                              ›
                            </span>
                          </Link>
                        </li>
                      ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Disclaimer al pie */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Datos de seguimiento cifrados y privados (secreto profesional). Edubba
        cifra la informacion sensible y no la comparte con terceros.
      </p>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Sub-componentes internos
// ---------------------------------------------------------------------------

/** Props de una sección de la ficha. */
interface FichaSectionProps {
  titleId: string;
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Sección de la ficha con título accesible y borde.
 *
 * @param props contenido y metadatos de la sección
 * @returns sección con role="region"
 */
function FichaSection({
  titleId,
  title,
  icon,
  children,
}: FichaSectionProps): JSX.Element {
  return (
    <section
      role="region"
      aria-labelledby={titleId}
      className="rounded-xl border border-border bg-surface p-4"
    >
      <h2
        id={titleId}
        className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
      >
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Props de un campo de la ficha. */
interface FichaFieldProps {
  label: string;
  value: string | null | undefined;
}

/**
 * Campo clave-valor de la ficha.
 *
 * @param props etiqueta y valor del campo
 * @returns par dt/dd accesible
 */
function FichaField({ label, value }: FichaFieldProps): JSX.Element {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-text">
        {value !== null && value !== undefined && value.length > 0 ? value : "—"}
      </dd>
    </div>
  );
}

/** Props de un bloque de texto libre. */
interface FichaTextBlockProps {
  value: string | null | undefined;
}

/**
 * Bloque de texto libre de la ficha (alergias, notas, etc.).
 *
 * @param props valor de texto a mostrar
 * @returns párrafo con el texto o em-dash si vacío
 */
function FichaTextBlock({ value }: FichaTextBlockProps): JSX.Element {
  const hasValue =
    value !== null && value !== undefined && value.trim().length > 0;
  return (
    <p className={`text-sm ${hasValue ? "text-text" : "text-text-muted"}`}>
      {hasValue ? value : "—"}
    </p>
  );
}

/** Props del badge de tipo de nota. */
interface NoteTypeBadgeProps {
  type: SessionNoteType;
}

/**
 * Badge de color semántico para el tipo de nota de sesión.
 *
 * @param props tipo de nota
 * @returns span con color y etiqueta en español
 */
function NoteTypeBadge({ type }: NoteTypeBadgeProps): JSX.Element {
  const colorMap: Record<SessionNoteType, string> = {
    primera_evaluacion:
      "border-primary/40 bg-primary/10 text-primary",
    seguimiento:
      "border-severity-none/40 bg-severity-none/10 text-severity-none",
    crisis:
      "border-severity-severe/40 bg-severity-severe/10 text-severity-severe",
    alta:
      "border-severity-moderate/40 bg-severity-moderate/10 text-severity-moderate",
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-medium ${colorMap[type]}`}
    >
      {NOTE_TYPE_LABEL[type]}
    </span>
  );
}
