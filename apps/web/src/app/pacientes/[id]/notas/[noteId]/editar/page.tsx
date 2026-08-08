"use client";

/**
 * Ruta `/pacientes/[id]/notas/[noteId]/editar` — formulario de edición de nota SOAP.
 *
 * Precarga `GET /api/patients/:id/notes/:noteId` y presenta el mismo formulario
 * que la creación, pero con los campos precargados. Envía `PATCH .../notes/:noteId`
 * solo con los campos que cambiaron (diff mínimo, patrón buildNoteDiff).
 *
 * Al éxito → redirige al detalle de la nota editada.
 *
 * Accesibilidad:
 *   - Etiquetas explícitas en todos los inputs.
 *   - role="alert" en errores con aria-live="assertive".
 *   - Todos los controles con min-h-[44px] y focus-visible.
 *   - fieldset + legend para los campos SOAP y de riesgo suicida.
 */

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Edit2,
  FileText,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { getNote, updateNote, PatientApiError } from "@/lib/patients-api";
import type {
  SessionNoteDetail,
  SessionNoteType,
  SuicideRiskLevel,
  UpdateSessionNoteInput,
} from "@medex/types";
import { RISK_LEVEL_LABEL } from "@/components/patients/RiskBadge";

// ---------------------------------------------------------------------------
// Constantes de UI
// ---------------------------------------------------------------------------

/** Opciones del select de tipo de nota. */
const NOTE_TYPE_OPTIONS: Array<{ value: SessionNoteType; label: string }> = [
  { value: "primera_evaluacion", label: "Primera evaluación" },
  { value: "seguimiento", label: "Seguimiento" },
  { value: "crisis", label: "Crisis" },
  { value: "alta", label: "Alta" },
];

/**
 * Opciones del selector de nivel de riesgo suicida.
 * `null` representa "sin evaluar" (no se envía el campo al API).
 */
const RISK_LEVEL_OPTIONS: Array<{
  value: SuicideRiskLevel | null;
  label: string;
}> = [
  { value: null, label: "Sin evaluar" },
  { value: "none", label: RISK_LEVEL_LABEL.none },
  { value: "low", label: RISK_LEVEL_LABEL.low },
  { value: "moderate", label: RISK_LEVEL_LABEL.moderate },
  { value: "high", label: RISK_LEVEL_LABEL.high },
];

/** Descripciones breves para cada campo SOAP. */
const SOAP_HINTS: Record<"subjective" | "objective" | "assessment" | "plan", string> =
  {
    subjective:
      "Relato del paciente: motivo de consulta, síntomas, estado de ánimo, sueño, etc.",
    objective:
      "Observaciones del clínico: apariencia, conducta, test aplicados, puntajes.",
    assessment:
      "Interpretación clínica: hipótesis diagnóstica, evolución respecto a sesión anterior.",
    plan:
      "Intervenciones acordadas: tareas, ajuste de medicación (si aplica), próxima cita.",
  };

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado de carga inicial de la nota. */
type LoadState = "loading" | "ok" | "not_found" | "unavailable" | "error";

/** Estado del envío del formulario. */
type SaveState = "idle" | "loading" | "error";

// ---------------------------------------------------------------------------
// Helper: diff mínimo entre la nota original y la editada
// ---------------------------------------------------------------------------

/**
 * Campos editables del formulario de nota.
 * Refleja exactamente los campos que el clínico puede modificar, incluyendo
 * los de evaluación de riesgo suicida.
 */
interface NoteFormValues {
  session_date: string;
  note_type: SessionNoteType;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  diagnosis_code: string;
  diagnosis_title: string;
  risk_level: SuicideRiskLevel | null;
  risk_ideation: boolean;
  risk_plan: boolean;
  risk_previous_attempt: boolean;
  risk_notes: string;
}

/**
 * Compara los valores editados con el original y devuelve solo los campos
 * que cambiaron para minimizar el payload del PATCH.
 *
 * @param original nota original descifrada (precargada)
 * @param edited valores actuales del formulario
 * @returns objeto parcial con solo los campos modificados
 */
function buildNoteDiff(
  original: SessionNoteDetail,
  edited: NoteFormValues,
): UpdateSessionNoteInput {
  const diff: UpdateSessionNoteInput = {};

  if (edited.session_date !== (original.session_date ?? "")) {
    diff.session_date = edited.session_date;
  }

  if (edited.note_type !== original.note_type) {
    diff.note_type = edited.note_type;
  }

  const subjective =
    edited.subjective.trim().length > 0 ? edited.subjective.trim() : null;
  if (subjective !== (original.subjective ?? null)) {
    diff.subjective = subjective;
  }

  const objective =
    edited.objective.trim().length > 0 ? edited.objective.trim() : null;
  if (objective !== (original.objective ?? null)) {
    diff.objective = objective;
  }

  const assessment =
    edited.assessment.trim().length > 0 ? edited.assessment.trim() : null;
  if (assessment !== (original.assessment ?? null)) {
    diff.assessment = assessment;
  }

  const plan =
    edited.plan.trim().length > 0 ? edited.plan.trim() : null;
  if (plan !== (original.plan ?? null)) {
    diff.plan = plan;
  }

  const diagnosisCode =
    edited.diagnosis_code.trim().length > 0
      ? edited.diagnosis_code.trim()
      : null;
  if (diagnosisCode !== (original.diagnosis_code ?? null)) {
    diff.diagnosis_code = diagnosisCode;
  }

  const diagnosisTitle =
    edited.diagnosis_title.trim().length > 0
      ? edited.diagnosis_title.trim()
      : null;
  if (diagnosisTitle !== (original.diagnosis_title ?? null)) {
    diff.diagnosis_title = diagnosisTitle;
  }

  // ── Campos de riesgo suicida ──────────────────────────────────────────────
  if (edited.risk_level !== (original.risk_level ?? null)) {
    diff.risk_level = edited.risk_level;
  }

  // Los flags de riesgo solo se comparan si el nivel está definido.
  // Si el nivel cambia a null, los flags se resetean a null también.
  const editedRiskIdeation =
    edited.risk_level !== null ? edited.risk_ideation : null;
  if (editedRiskIdeation !== (original.risk_ideation ?? null)) {
    diff.risk_ideation = editedRiskIdeation;
  }

  const editedRiskPlan =
    edited.risk_level !== null ? edited.risk_plan : null;
  if (editedRiskPlan !== (original.risk_plan ?? null)) {
    diff.risk_plan = editedRiskPlan;
  }

  const editedRiskPreviousAttempt =
    edited.risk_level !== null ? edited.risk_previous_attempt : null;
  if (editedRiskPreviousAttempt !== (original.risk_previous_attempt ?? null)) {
    diff.risk_previous_attempt = editedRiskPreviousAttempt;
  }

  const riskNotes =
    edited.risk_notes.trim().length > 0 ? edited.risk_notes.trim() : null;
  if (riskNotes !== (original.risk_notes ?? null)) {
    diff.risk_notes = riskNotes;
  }

  return diff;
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Formulario de edición de una nota de sesión SOAP existente.
 *
 * @returns la página `/pacientes/[id]/notas/[noteId]/editar`
 */
export default function EditarNotaPage(): JSX.Element {
  const params = useParams<{ id: string; noteId: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;
  const noteId = params.noteId;

  // Carga inicial
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [original, setOriginal] = useState<SessionNoteDetail | null>(null);

  // Campos del formulario (precargados al cargar la nota)
  const [sessionDate, setSessionDate] = useState("");
  const [noteType, setNoteType] = useState<SessionNoteType>("seguimiento");
  const [subjective, setSubjective] = useState("");
  const [objective, setObjective] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");
  const [diagnosisCode, setDiagnosisCode] = useState("");
  const [diagnosisTitle, setDiagnosisTitle] = useState("");

  // Campos de evaluación de riesgo suicida (precargados)
  const [riskLevel, setRiskLevel] = useState<SuicideRiskLevel | null>(null);
  const [riskIdeation, setRiskIdeation] = useState<boolean>(false);
  const [riskPlan, setRiskPlan] = useState<boolean>(false);
  const [riskPreviousAttempt, setRiskPreviousAttempt] = useState<boolean>(false);
  const [riskNotes, setRiskNotes] = useState("");

  // Estado del guardado
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  // IDs para accesibilidad
  const dateId = useId();
  const typeId = useId();
  const subjectiveId = useId();
  const objectiveId = useId();
  const assessmentId = useId();
  const planId = useId();
  const diagCodeId = useId();
  const diagTitleId = useId();
  const riskLevelId = useId();
  const riskIdeationId = useId();
  const riskPlanId = useId();
  const riskPreviousAttemptId = useId();
  const riskNotesId = useId();

  // ---------------------------------------------------------------------------
  // Carga inicial
  // ---------------------------------------------------------------------------

  /**
   * Carga la nota original para precargar el formulario.
   */
  const loadNote = useCallback(async (): Promise<void> => {
    setLoadState("loading");
    setLoadError(null);
    try {
      const data = await getNote(patientId, noteId);
      setOriginal(data);

      // Precargar campos SOAP
      setSessionDate(data.session_date);
      setNoteType(data.note_type);
      setSubjective(data.subjective ?? "");
      setObjective(data.objective ?? "");
      setAssessment(data.assessment ?? "");
      setPlan(data.plan ?? "");
      setDiagnosisCode(data.diagnosis_code ?? "");
      setDiagnosisTitle(data.diagnosis_title ?? "");

      // Precargar campos de riesgo suicida
      setRiskLevel(data.risk_level ?? null);
      setRiskIdeation(data.risk_ideation ?? false);
      setRiskPlan(data.risk_plan ?? false);
      setRiskPreviousAttempt(data.risk_previous_attempt ?? false);
      setRiskNotes(data.risk_notes ?? "");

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
  // Validación
  // ---------------------------------------------------------------------------

  /** Al menos un campo SOAP con contenido en el formulario actual. */
  const hasSoapContent =
    subjective.trim().length > 0 ||
    objective.trim().length > 0 ||
    assessment.trim().length > 0 ||
    plan.trim().length > 0;

  const canSubmit = sessionDate.length > 0 && hasSoapContent;
  const isLoading = saveState === "loading";

  // ---------------------------------------------------------------------------
  // Envío
  // ---------------------------------------------------------------------------

  /**
   * Calcula el diff y envía PATCH /patients/:id/notes/:noteId.
   * Si no hay cambios, vuelve al detalle directamente.
   *
   * @param event evento de submit del formulario
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canSubmit || original === null) return;

    setSaveState("loading");
    setSaveError(null);

    const diff = buildNoteDiff(original, {
      session_date: sessionDate,
      note_type: noteType,
      subjective,
      objective,
      assessment,
      plan,
      diagnosis_code: diagnosisCode,
      diagnosis_title: diagnosisTitle,
      risk_level: riskLevel,
      risk_ideation: riskIdeation,
      risk_plan: riskPlan,
      risk_previous_attempt: riskPreviousAttempt,
      risk_notes: riskNotes,
    });

    // Sin cambios → volver al detalle directamente.
    if (Object.keys(diff).length === 0) {
      router.push(
        `/pacientes/${encodeURIComponent(patientId)}/notas/${encodeURIComponent(noteId)}`,
      );
      return;
    }

    try {
      await updateNote(patientId, noteId, diff);
      router.push(
        `/pacientes/${encodeURIComponent(patientId)}/notas/${encodeURIComponent(noteId)}`,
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

  const noteHref = `/pacientes/${encodeURIComponent(patientId)}/notas/${encodeURIComponent(noteId)}`;

  if (loadState === "loading") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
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
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <Link
          href={noteHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a la nota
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
        </div>
      </main>
    );
  }

  if (loadState === "unavailable") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <Link
          href={noteHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a la nota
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
          href={noteHref}
          className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
          Volver a la nota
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

  // loadState === "ok"
  return (
    <main
      className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Navegación hacia atrás */}
      <Link
        href={noteHref}
        aria-label="Volver al detalle de la nota"
        className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver a la nota
      </Link>

      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <Edit2 aria-hidden={true} className="h-6 w-6 text-primary" />
        <h1
          id={headingId}
          className="font-display text-2xl font-semibold tracking-tight text-text"
        >
          Editar nota de sesion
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
        aria-label="Formulario de edición de nota SOAP"
        className="mt-6 flex flex-col gap-5"
      >
        {/* ------------------------------------------------------------------ */}
        {/* Fecha + Tipo                                                         */}
        {/* ------------------------------------------------------------------ */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Fecha de la sesión */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={dateId} className="text-sm font-medium text-text">
              Fecha de sesion{" "}
              <span aria-hidden="true" className="text-severity-severe">
                *
              </span>
            </label>
            <input
              id={dateId}
              type="date"
              value={sessionDate}
              onChange={(e) => setSessionDate(e.target.value)}
              required
              aria-required="true"
              disabled={isLoading}
              aria-label="Fecha de la sesión clínica"
              className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          {/* Tipo de nota */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={typeId} className="text-sm font-medium text-text">
              Tipo de nota{" "}
              <span aria-hidden="true" className="text-severity-severe">
                *
              </span>
            </label>
            <div className="relative">
              <select
                id={typeId}
                value={noteType}
                onChange={(e) => setNoteType(e.target.value as SessionNoteType)}
                required
                aria-required="true"
                disabled={isLoading}
                aria-label="Tipo de sesión clínica"
                className="min-h-[44px] w-full appearance-none rounded-xl border border-border bg-surface px-4 py-2.5 pr-10 text-sm text-text focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {NOTE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden={true}
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
              />
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Campos SOAP                                                          */}
        {/* ------------------------------------------------------------------ */}
        <fieldset className="flex flex-col gap-4 rounded-xl border border-border p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
            Nota SOAP{" "}
            <span className="normal-case font-normal text-text-muted/70">
              (al menos un campo requerido)
            </span>
          </legend>

          {/* S — Subjetivo */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={subjectiveId}
              className="text-sm font-medium text-text"
            >
              S — Subjetivo
            </label>
            <textarea
              id={subjectiveId}
              value={subjective}
              onChange={(e) => setSubjective(e.target.value)}
              rows={3}
              disabled={isLoading}
              aria-describedby={`${subjectiveId}-hint`}
              placeholder="Relato del paciente..."
              className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${subjectiveId}-hint`} className="text-xs text-text-muted">
              {SOAP_HINTS.subjective}
            </p>
          </div>

          {/* O — Objetivo */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={objectiveId}
              className="text-sm font-medium text-text"
            >
              O — Objetivo
            </label>
            <textarea
              id={objectiveId}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              rows={3}
              disabled={isLoading}
              aria-describedby={`${objectiveId}-hint`}
              placeholder="Observaciones clinicas..."
              className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${objectiveId}-hint`} className="text-xs text-text-muted">
              {SOAP_HINTS.objective}
            </p>
          </div>

          {/* A — Análisis */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={assessmentId}
              className="text-sm font-medium text-text"
            >
              A — Analisis
            </label>
            <textarea
              id={assessmentId}
              value={assessment}
              onChange={(e) => setAssessment(e.target.value)}
              rows={3}
              disabled={isLoading}
              aria-describedby={`${assessmentId}-hint`}
              placeholder="Interpretacion clinica..."
              className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${assessmentId}-hint`} className="text-xs text-text-muted">
              {SOAP_HINTS.assessment}
            </p>
          </div>

          {/* P — Plan */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={planId} className="text-sm font-medium text-text">
              P — Plan
            </label>
            <textarea
              id={planId}
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              rows={3}
              disabled={isLoading}
              aria-describedby={`${planId}-hint`}
              placeholder="Intervenciones y proximos pasos..."
              className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${planId}-hint`} className="text-xs text-text-muted">
              {SOAP_HINTS.plan}
            </p>
          </div>
        </fieldset>

        {/* ------------------------------------------------------------------ */}
        {/* Diagnóstico CIE-11 (opcional)                                        */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Diagnostico CIE-11{" "}
            <span className="normal-case font-normal">(opcional)</span>
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={diagCodeId}
                className="text-sm font-medium text-text"
              >
                Codigo CIE-11
              </label>
              <input
                id={diagCodeId}
                type="text"
                value={diagnosisCode}
                onChange={(e) => setDiagnosisCode(e.target.value)}
                disabled={isLoading}
                aria-describedby={`${diagCodeId}-hint`}
                placeholder="Ej: 6A70.1"
                autoComplete="off"
                maxLength={20}
                className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p id={`${diagCodeId}-hint`} className="text-xs text-text-muted">
                Codigo CIE-11, ej. 6A70.1
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={diagTitleId}
                className="text-sm font-medium text-text"
              >
                Titulo del diagnostico
              </label>
              <input
                id={diagTitleId}
                type="text"
                value={diagnosisTitle}
                onChange={(e) => setDiagnosisTitle(e.target.value)}
                disabled={isLoading}
                placeholder="Ej: Trastorno depresivo mayor"
                autoComplete="off"
                className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Evaluación de riesgo suicida                                         */}
        {/* ------------------------------------------------------------------ */}
        <fieldset className="flex flex-col gap-4 rounded-xl border border-border p-4">
          <legend className="flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
            <ShieldAlert aria-hidden={true} className="h-3.5 w-3.5" />
            Evaluacion de riesgo suicida{" "}
            <span className="normal-case font-normal text-text-muted/70">
              (opcional)
            </span>
          </legend>

          {/* Nota de seguridad */}
          <p className="rounded-lg border border-severity-severe/30 bg-severity-severe/8 px-3 py-2 text-xs text-severity-severe">
            Si hay riesgo inminente, activa el protocolo de crisis correspondiente.
          </p>

          {/* Selector de nivel */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={riskLevelId} className="text-sm font-medium text-text">
              Nivel de riesgo
            </label>
            <div className="relative">
              <select
                id={riskLevelId}
                value={riskLevel ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  setRiskLevel(
                    val === "" ? null : (val as SuicideRiskLevel),
                  );
                }}
                disabled={isLoading}
                aria-describedby={`${riskLevelId}-hint`}
                className="min-h-[44px] w-full appearance-none rounded-xl border border-border bg-surface px-4 py-2.5 pr-10 text-sm text-text focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {RISK_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value ?? "__none__"} value={opt.value ?? ""}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden={true}
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
              />
            </div>
            <p id={`${riskLevelId}-hint`} className="text-xs text-text-muted">
              Selecciona &quot;Sin evaluar&quot; si no corresponde a esta sesion.
            </p>
          </div>

          {/* Checkboxes de flags */}
          <fieldset
            disabled={riskLevel === null || isLoading}
            aria-disabled={riskLevel === null}
            className="flex flex-col gap-3 rounded-lg border border-border/60 p-3 disabled:opacity-50"
          >
            <legend className="px-1 text-xs font-medium text-text-muted">
              Factores presentes
            </legend>

            <label
              htmlFor={riskIdeationId}
              className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-1 py-1 hover:bg-surface-elevated focus-within:ring-2 focus-within:ring-primary focus-within:rounded-lg"
            >
              <input
                id={riskIdeationId}
                type="checkbox"
                checked={riskIdeation}
                onChange={(e) => setRiskIdeation(e.target.checked)}
                disabled={riskLevel === null || isLoading}
                aria-describedby={`${riskIdeationId}-desc`}
                className="h-5 w-5 shrink-0 rounded border-border accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-text">
                  Ideacion suicida
                </span>
                <span
                  id={`${riskIdeationId}-desc`}
                  className="text-xs text-text-muted"
                >
                  Pensamientos de hacerse dano o quitarse la vida.
                </span>
              </span>
            </label>

            <label
              htmlFor={riskPlanId}
              className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-1 py-1 hover:bg-surface-elevated focus-within:ring-2 focus-within:ring-primary focus-within:rounded-lg"
            >
              <input
                id={riskPlanId}
                type="checkbox"
                checked={riskPlan}
                onChange={(e) => setRiskPlan(e.target.checked)}
                disabled={riskLevel === null || isLoading}
                aria-describedby={`${riskPlanId}-desc`}
                className="h-5 w-5 shrink-0 rounded border-border accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-text">
                  Plan estructurado
                </span>
                <span
                  id={`${riskPlanId}-desc`}
                  className="text-xs text-text-muted"
                >
                  El paciente tiene un metodo o plan definido.
                </span>
              </span>
            </label>

            <label
              htmlFor={riskPreviousAttemptId}
              className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-1 py-1 hover:bg-surface-elevated focus-within:ring-2 focus-within:ring-primary focus-within:rounded-lg"
            >
              <input
                id={riskPreviousAttemptId}
                type="checkbox"
                checked={riskPreviousAttempt}
                onChange={(e) => setRiskPreviousAttempt(e.target.checked)}
                disabled={riskLevel === null || isLoading}
                aria-describedby={`${riskPreviousAttemptId}-desc`}
                className="h-5 w-5 shrink-0 rounded border-border accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-text">
                  Intento(s) previo(s)
                </span>
                <span
                  id={`${riskPreviousAttemptId}-desc`}
                  className="text-xs text-text-muted"
                >
                  Antecedente de uno o mas intentos de suicidio.
                </span>
              </span>
            </label>
          </fieldset>

          {/* Detalle libre */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={riskNotesId} className="text-sm font-medium text-text">
              Detalle del riesgo / plan de seguridad
            </label>
            <textarea
              id={riskNotesId}
              value={riskNotes}
              onChange={(e) => setRiskNotes(e.target.value)}
              rows={3}
              disabled={isLoading}
              aria-describedby={`${riskNotesId}-hint`}
              placeholder="Factores de riesgo y protectores, plan de seguridad..."
              className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={`${riskNotesId}-hint`} className="text-xs text-text-muted">
              Factores de riesgo y protectores, plan de seguridad (se cifra).
            </p>
          </div>
        </fieldset>

        {/* ------------------------------------------------------------------ */}
        {/* Indicador de validación                                              */}
        {/* ------------------------------------------------------------------ */}
        {!hasSoapContent && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs text-severity-moderate"
          >
            Completa al menos un campo SOAP (S, O, A o P) para poder guardar.
          </p>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* Acciones                                                             */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link
            href={noteHref}
            aria-label="Cancelar edición y volver al detalle de la nota"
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
        Notas clinicas cifradas (AES-256). Visibles solo para ti (secreto
        profesional).
      </p>
    </main>
  );
}
