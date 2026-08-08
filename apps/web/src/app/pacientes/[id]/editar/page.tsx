"use client";

/**
 * Ruta `/pacientes/[id]/editar` — formulario de edición de paciente (EHR-lite).
 *
 * Precarga `GET /api/patients/:id` y presenta el mismo formulario que la alta
 * PERO sin bloque de consentimiento. Envía `PATCH /api/patients/:id` solo con
 * los campos que cambiaron respecto al valor original (diff mínimo).
 *
 * Al éxito → redirige a `/pacientes/[id]`.
 *
 * Accesibilidad:
 *   - Etiquetas explícitas en todos los inputs.
 *   - role="alert" en errores.
 *   - Todos los controles con min-h-[44px] y focus-visible.
 */

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Edit2,
  Loader2,
  User,
} from "lucide-react";
import { getPatient, updatePatient, PatientApiError } from "@/lib/patients-api";
import type { PatientDetail, PatientSex, UpdatePatientInput } from "@medex/types";

// ---------------------------------------------------------------------------
// Opciones de select
// ---------------------------------------------------------------------------

/** Opciones del select de sexo. */
const SEX_OPTIONS: Array<{ value: PatientSex; label: string }> = [
  { value: "male", label: "Masculino" },
  { value: "female", label: "Femenino" },
  { value: "intersex", label: "Intersex" },
  { value: "unknown", label: "Desconocido" },
];

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado de carga inicial de la ficha. */
type LoadState = "loading" | "ok" | "not_found" | "unavailable" | "error";

/** Estado del envío del formulario. */
type SaveState = "idle" | "loading" | "error";

// ---------------------------------------------------------------------------
// Helper: construye el diff entre el original y el editado
// ---------------------------------------------------------------------------

/**
 * Compara los valores editados contra los originales y devuelve solo los campos
 * que cambiaron. Así el PATCH es mínimo y no sobreescribe campos innecesarios.
 *
 * @param original ficha original del paciente (precargada)
 * @param edited valores actuales del formulario
 * @returns objeto parcial con solo los campos modificados
 */
function buildDiff(
  original: PatientDetail,
  edited: {
    display_alias: string;
    full_name: string;
    birth_date: string;
    sex: PatientSex | "";
    allergies: string;
    chronic_conditions: string;
    active_medication: string;
    notes: string;
  },
): UpdatePatientInput {
  const diff: UpdatePatientInput = {};

  const alias = edited.display_alias.trim();
  if (alias !== (original.display_alias ?? "")) {
    diff.display_alias = alias;
  }

  const fullName = edited.full_name.trim().length > 0 ? edited.full_name.trim() : null;
  if (fullName !== (original.full_name ?? null)) {
    diff.full_name = fullName;
  }

  const birthDate = edited.birth_date.length > 0 ? edited.birth_date : null;
  if (birthDate !== (original.birth_date ?? null)) {
    diff.birth_date = birthDate;
  }

  const sex = edited.sex !== "" ? edited.sex : null;
  if (sex !== (original.sex ?? null)) {
    diff.sex = sex;
  }

  const allergies =
    edited.allergies.trim().length > 0 ? edited.allergies.trim() : null;
  if (allergies !== (original.allergies ?? null)) {
    diff.allergies = allergies;
  }

  const chronicConditions =
    edited.chronic_conditions.trim().length > 0
      ? edited.chronic_conditions.trim()
      : null;
  if (chronicConditions !== (original.chronic_conditions ?? null)) {
    diff.chronic_conditions = chronicConditions;
  }

  const activeMedication =
    edited.active_medication.trim().length > 0
      ? edited.active_medication.trim()
      : null;
  if (activeMedication !== (original.active_medication ?? null)) {
    diff.active_medication = activeMedication;
  }

  const notes =
    edited.notes.trim().length > 0 ? edited.notes.trim() : null;
  if (notes !== (original.notes ?? null)) {
    diff.notes = notes;
  }

  return diff;
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Formulario de edición de paciente existente.
 *
 * @returns la página `/pacientes/[id]/editar`
 */
export default function EditarPacientePage(): JSX.Element {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const headingId = useId();
  const patientId = params.id;

  // Carga inicial
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [original, setOriginal] = useState<PatientDetail | null>(null);

  // Campos del formulario (inicializados al cargar la ficha)
  const [displayAlias, setDisplayAlias] = useState("");
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [sex, setSex] = useState<PatientSex | "">("");
  const [allergies, setAllergies] = useState("");
  const [chronicConditions, setChronicConditions] = useState("");
  const [activeMedication, setActiveMedication] = useState("");
  const [notes, setNotes] = useState("");

  // Estado del guardado
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  // IDs para accesibilidad
  const aliasId = useId();
  const fullNameId = useId();
  const birthDateId = useId();
  const sexId = useId();
  const allergiesId = useId();
  const chronicId = useId();
  const medicationId = useId();
  const notesId = useId();

  // ---------------------------------------------------------------------------
  // Carga de la ficha para precargar el formulario
  // ---------------------------------------------------------------------------

  const loadPatient = useCallback(async (): Promise<void> => {
    setLoadState("loading");
    setLoadError(null);
    try {
      const data = await getPatient(patientId);
      setOriginal(data);

      // Precargar campos
      setDisplayAlias(data.display_alias ?? "");
      setFullName(data.full_name ?? "");
      setBirthDate(data.birth_date ?? "");
      setSex(data.sex ?? "");
      setAllergies(data.allergies ?? "");
      setChronicConditions(data.chronic_conditions ?? "");
      setActiveMedication(data.active_medication ?? "");
      setNotes(data.notes ?? "");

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
        setLoadError("Error inesperado al cargar la ficha.");
        setLoadState("error");
      }
    }
  }, [patientId]);

  useEffect(() => {
    void loadPatient();
  }, [loadPatient]);

  // ---------------------------------------------------------------------------
  // Envío del formulario
  // ---------------------------------------------------------------------------

  const canSubmit = displayAlias.trim().length > 0;
  const isLoading = saveState === "loading";

  /**
   * Calcula el diff y envía PATCH /patients/:id.
   *
   * @param event evento de submit
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canSubmit || original === null) return;

    setSaveState("loading");
    setSaveError(null);

    const diff = buildDiff(original, {
      display_alias: displayAlias,
      full_name: fullName,
      birth_date: birthDate,
      sex,
      allergies,
      chronic_conditions: chronicConditions,
      active_medication: activeMedication,
      notes,
    });

    // Si no hay cambios, volver a la ficha directamente.
    if (Object.keys(diff).length === 0) {
      router.push(`/pacientes/${encodeURIComponent(patientId)}`);
      return;
    }

    try {
      await updatePatient(patientId, diff);
      router.push(`/pacientes/${encodeURIComponent(patientId)}`);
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
  // Render — estados de carga
  // ---------------------------------------------------------------------------

  if (loadState === "loading") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <div className="flex items-center gap-2 py-12 text-sm text-text-muted">
          <Loader2 aria-hidden={true} className="h-5 w-5 animate-spin text-primary" />
          Cargando ficha...
        </div>
      </main>
    );
  }

  if (loadState === "not_found") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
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
        </div>
      </main>
    );
  }

  if (loadState === "unavailable") {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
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
            <p className="mt-0.5 text-text-muted">{loadError}</p>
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

  // loadState === "ok"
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
        Volver a la ficha
      </Link>

      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <Edit2 aria-hidden={true} className="h-6 w-6 text-primary" />
        <h1
          id={headingId}
          className="font-display text-2xl font-semibold tracking-tight text-text"
        >
          Editar paciente
        </h1>
      </div>
      {original !== null && (
        <p className="mt-1 text-sm text-text-muted">
          Editando:{" "}
          <span className="font-medium text-text">{original.display_alias}</span>
        </p>
      )}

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
        aria-label="Formulario de edición de paciente"
        className="mt-6 flex flex-col gap-5"
      >
        {/* ------------------------------------------------------------------ */}
        {/* Alias (obligatorio)                                                  */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={aliasId} className="text-sm font-medium text-text">
            Alias / Codigo{" "}
            <span aria-hidden="true" className="text-severity-severe">
              *
            </span>
          </label>
          <input
            id={aliasId}
            type="text"
            value={displayAlias}
            onChange={(e) => setDisplayAlias(e.target.value)}
            required
            aria-required="true"
            aria-describedby={`${aliasId}-hint`}
            placeholder="Ej: JP-1985, Caso-007"
            autoComplete="off"
            disabled={isLoading}
            className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
          <p id={`${aliasId}-hint`} className="text-xs text-text-muted">
            Usa un alias o codigo, NO el nombre real del paciente.
          </p>
        </div>

        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          Datos adicionales (opcionales, cifrados)
        </p>

        {/* Nombre completo */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={fullNameId} className="text-sm font-medium text-text">
            Nombre completo
          </label>
          <input
            id={fullNameId}
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Se almacena cifrado"
            autoComplete="off"
            disabled={isLoading}
            className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* Fecha de nacimiento + Sexo */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={birthDateId} className="text-sm font-medium text-text">
              Fecha de nacimiento
            </label>
            <input
              id={birthDateId}
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              max={new Date().toISOString().split("T")[0]}
              disabled={isLoading}
              aria-label="Fecha de nacimiento del paciente"
              className="min-h-[44px] w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={sexId} className="text-sm font-medium text-text">
              Sexo
            </label>
            <div className="relative">
              <select
                id={sexId}
                value={sex}
                onChange={(e) => setSex(e.target.value as PatientSex | "")}
                disabled={isLoading}
                aria-label="Sexo del paciente"
                className={[
                  "min-h-[44px] w-full appearance-none rounded-xl border border-border bg-surface px-4 py-2.5 pr-10 text-sm",
                  "focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                  sex === "" ? "text-text-muted" : "text-text",
                ].join(" ")}
              >
                <option value="" className="text-text-muted">
                  Seleccionar
                </option>
                {SEX_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="text-text">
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

        {/* Alergias */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={allergiesId} className="text-sm font-medium text-text">
            Alergias conocidas
          </label>
          <textarea
            id={allergiesId}
            value={allergies}
            onChange={(e) => setAllergies(e.target.value)}
            rows={2}
            placeholder="Ej: Penicilina, AINEs..."
            disabled={isLoading}
            aria-label="Alergias conocidas del paciente"
            className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* Condiciones crónicas */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={chronicId} className="text-sm font-medium text-text">
            Condiciones cronicas
          </label>
          <textarea
            id={chronicId}
            value={chronicConditions}
            onChange={(e) => setChronicConditions(e.target.value)}
            rows={2}
            placeholder="Ej: Diabetes tipo 2, HTA..."
            disabled={isLoading}
            aria-label="Condiciones crónicas del paciente"
            className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* Medicación activa */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={medicationId} className="text-sm font-medium text-text">
            Medicacion activa
          </label>
          <textarea
            id={medicationId}
            value={activeMedication}
            onChange={(e) => setActiveMedication(e.target.value)}
            rows={2}
            placeholder="Ej: Metformina 850mg c/12h..."
            disabled={isLoading}
            aria-label="Medicación activa del paciente"
            className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* Notas clínicas */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={notesId} className="text-sm font-medium text-text">
            Notas clinicas
          </label>
          <textarea
            id={notesId}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="Notas adicionales del caso..."
            disabled={isLoading}
            aria-label="Notas clínicas del paciente"
            className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* Acciones */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link
            href={`/pacientes/${encodeURIComponent(patientId)}`}
            aria-label="Cancelar edición y volver a la ficha"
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
        Referencia clinica. Edubba cifra estos datos y no los comparte. El
        profesional es responsable del secreto profesional.
      </p>
    </main>
  );
}
