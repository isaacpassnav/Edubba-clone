"use client";

/**
 * Ruta `/pacientes/nuevo` — formulario de alta de paciente (EHR-lite).
 *
 * Campos obligatorios: `display_alias` + bloque de consentimiento.
 * Campos opcionales: full_name, birth_date, sex, allergies, chronic_conditions,
 * active_medication, notes.
 *
 * El botón "Guardar" está DESHABILITADO hasta que:
 *   - display_alias no esté vacío
 *   - method de consentimiento elegido
 *   - checkbox de confirmación marcado
 *
 * Al enviar: POST /patients con consent:{consent_version, method}.
 * Éxito → redirige a /pacientes/[id].
 *
 * Accesibilidad:
 *   - Todos los inputs con label explícita o sr-only + aria-describedby.
 *   - Checkbox de consentimiento con aria-required.
 *   - Focus visible en todos los controles (min-h 44px).
 *   - role="alert" en errores.
 */

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Loader2,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { createPatient, PatientApiError } from "@/lib/patients-api";
import type { ConsentMethod, PatientSex } from "@medex/types";

// ---------------------------------------------------------------------------
// Constantes del consentimiento
// ---------------------------------------------------------------------------

/** Versión actual del texto de consentimiento informado. */
const CONSENT_VERSION = "v1-2026-06";

/**
 * Texto canónico de consentimiento informado en español.
 * Basado en la Ley N° 29733 (Perú) sobre protección de datos personales.
 */
const CONSENT_TEXT =
  "El profesional declara haber informado al paciente sobre el tratamiento de " +
  "sus datos de salud con fines de atención clínica, conforme a la Ley N° 29733 " +
  "(Ley de Protección de Datos Personales, Perú). Los datos se almacenan " +
  "cifrados, son accesibles únicamente por el clínico tratante y no se comparten " +
  "con terceros sin autorización expresa. El paciente puede ejercer sus derechos " +
  "ARCO (Acceso, Rectificación, Cancelación y Oposición) ante el clínico " +
  "responsable. Versión: " +
  CONSENT_VERSION +
  ".";

// ---------------------------------------------------------------------------
// Opciones de select
// ---------------------------------------------------------------------------

/** Opciones del select de método de consentimiento. */
const CONSENT_METHOD_OPTIONS: Array<{ value: ConsentMethod; label: string }> = [
  { value: "verbal_in_session", label: "Verbal en sesión" },
  { value: "written_signed", label: "Escrito firmado" },
  { value: "digital", label: "Digital" },
];

/** Opciones del select de sexo. */
const SEX_OPTIONS: Array<{ value: PatientSex; label: string }> = [
  { value: "male", label: "Masculino" },
  { value: "female", label: "Femenino" },
  { value: "intersex", label: "Intersex" },
  { value: "unknown", label: "Desconocido" },
];

// ---------------------------------------------------------------------------
// Estado del formulario
// ---------------------------------------------------------------------------

/** Estado del flujo de alta. */
type FormState = "idle" | "loading" | "error";

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Formulario de alta de paciente nuevo con consentimiento obligatorio.
 *
 * @returns la página `/pacientes/nuevo`
 */
export default function NuevoPacientePage(): JSX.Element {
  const router = useRouter();
  const headingId = useId();

  // Campos del formulario
  const [displayAlias, setDisplayAlias] = useState("");
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [sex, setSex] = useState<PatientSex | "">("");
  const [allergies, setAllergies] = useState("");
  const [chronicConditions, setChronicConditions] = useState("");
  const [activeMedication, setActiveMedication] = useState("");
  const [notes, setNotes] = useState("");

  // Bloque de consentimiento
  const [consentMethod, setConsentMethod] = useState<ConsentMethod | "">("");
  const [consentChecked, setConsentChecked] = useState(false);

  // Estado del formulario
  const [formState, setFormState] = useState<FormState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // IDs para accesibilidad
  const aliasId = useId();
  const fullNameId = useId();
  const birthDateId = useId();
  const sexId = useId();
  const allergiesId = useId();
  const chronicId = useId();
  const medicationId = useId();
  const notesId = useId();
  const consentMethodId = useId();
  const consentCheckId = useId();

  // El botón Guardar está deshabilitado hasta cumplir las 3 condiciones.
  const canSubmit =
    displayAlias.trim().length > 0 &&
    consentMethod !== "" &&
    consentChecked;

  const isLoading = formState === "loading";

  /**
   * Maneja el envío del formulario: POST /patients.
   * Al éxito redirige a la ficha del paciente creado.
   *
   * @param event evento de submit
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canSubmit) return;

    setFormState("loading");
    setErrorMessage(null);

    try {
      const created = await createPatient({
        display_alias: displayAlias.trim(),
        full_name: fullName.trim().length > 0 ? fullName.trim() : null,
        birth_date: birthDate.length > 0 ? birthDate : null,
        sex: sex !== "" ? sex : null,
        allergies: allergies.trim().length > 0 ? allergies.trim() : null,
        chronic_conditions:
          chronicConditions.trim().length > 0 ? chronicConditions.trim() : null,
        active_medication:
          activeMedication.trim().length > 0 ? activeMedication.trim() : null,
        notes: notes.trim().length > 0 ? notes.trim() : null,
        consent: {
          consent_version: CONSENT_VERSION,
          method: consentMethod as ConsentMethod,
        },
      });

      // Redirige a la ficha recién creada.
      router.push(`/pacientes/${encodeURIComponent(created.id)}`);
    } catch (err: unknown) {
      const msg =
        err instanceof PatientApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Error inesperado al crear el paciente.";
      setErrorMessage(msg);
      setFormState("error");
    }
  }

  return (
    <main
      className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6"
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

      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <UserPlus aria-hidden={true} className="h-6 w-6 text-primary" />
        <h1
          id={headingId}
          className="font-display text-2xl font-semibold tracking-tight text-text"
        >
          Nuevo paciente
        </h1>
      </div>
      <p className="mt-1 text-sm text-text-muted">
        Usa un alias o código para identificar al paciente. No ingreses datos
        que lo identifiquen directamente en el alias.
      </p>

      {/* Error de la API */}
      {formState === "error" && errorMessage !== null && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-6 flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
        >
          <AlertCircle
            aria-hidden={true}
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        aria-label="Formulario de registro de paciente"
        className="mt-6 flex flex-col gap-5"
      >
        {/* ------------------------------------------------------------------ */}
        {/* Alias (obligatorio)                                                  */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={aliasId} className="text-sm font-medium text-text">
            Alias / Código{" "}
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
            Usa un alias o codigo (ej. &ldquo;JP-1985&rdquo;), NO el nombre real
            del paciente.
          </p>
        </div>

        {/* Separador de campos opcionales */}
        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
          Datos adicionales (opcionales, cifrados)
        </p>

        {/* ------------------------------------------------------------------ */}
        {/* Nombre completo (opcional, cifrado)                                 */}
        {/* ------------------------------------------------------------------ */}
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

        {/* ------------------------------------------------------------------ */}
        {/* Fecha de nacimiento + Sexo — en fila (sm+)                         */}
        {/* ------------------------------------------------------------------ */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={birthDateId}
              className="text-sm font-medium text-text"
            >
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

        {/* ------------------------------------------------------------------ */}
        {/* Alergias                                                            */}
        {/* ------------------------------------------------------------------ */}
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

        {/* ------------------------------------------------------------------ */}
        {/* Condiciones crónicas                                                */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={chronicId} className="text-sm font-medium text-text">
            Condiciones crónicas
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

        {/* ------------------------------------------------------------------ */}
        {/* Medicación activa                                                   */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={medicationId}
            className="text-sm font-medium text-text"
          >
            Medicacion activa
          </label>
          <textarea
            id={medicationId}
            value={activeMedication}
            onChange={(e) => setActiveMedication(e.target.value)}
            rows={2}
            placeholder="Ej: Metformina 850mg c/12h, Losartan 50mg..."
            disabled={isLoading}
            aria-label="Medicación activa del paciente"
            className="w-full resize-y rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* Notas clínicas                                                      */}
        {/* ------------------------------------------------------------------ */}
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

        {/* ================================================================== */}
        {/* BLOQUE DE CONSENTIMIENTO (obligatorio y bloqueante)                 */}
        {/* ================================================================== */}
        <fieldset
          className="flex flex-col gap-4 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-5"
          aria-describedby="consent-section-desc"
        >
          <legend className="flex items-center gap-2 px-1 text-sm font-semibold text-text">
            <ShieldCheck aria-hidden={true} className="h-4 w-4 text-primary" />
            Consentimiento informado{" "}
            <span aria-hidden="true" className="text-severity-severe">
              *
            </span>
          </legend>

          {/* Texto del consentimiento */}
          <p
            id="consent-section-desc"
            className="text-xs leading-relaxed text-text-muted"
          >
            {CONSENT_TEXT}
          </p>

          {/* Select de método */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={consentMethodId}
              className="text-sm font-medium text-text"
            >
              Metodo de consentimiento{" "}
              <span aria-hidden="true" className="text-severity-severe">
                *
              </span>
            </label>
            <div className="relative">
              <select
                id={consentMethodId}
                value={consentMethod}
                onChange={(e) =>
                  setConsentMethod(e.target.value as ConsentMethod | "")
                }
                required
                aria-required="true"
                disabled={isLoading}
                className={[
                  "min-h-[44px] w-full appearance-none rounded-xl border border-border bg-surface px-4 py-2.5 pr-10 text-sm",
                  "focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                  consentMethod === "" ? "text-text-muted" : "text-text",
                ].join(" ")}
              >
                <option value="" className="text-text-muted">
                  Seleccionar metodo
                </option>
                {CONSENT_METHOD_OPTIONS.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    className="text-text"
                  >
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

          {/* Checkbox de confirmación */}
          <label
            htmlFor={consentCheckId}
            className={[
              "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
              consentChecked
                ? "border-primary/40 bg-primary/5"
                : "border-border bg-surface hover:border-primary/30",
            ].join(" ")}
          >
            <input
              id={consentCheckId}
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              required
              aria-required="true"
              disabled={isLoading}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
            />
            <span className="text-sm text-text">
              Confirmo que obtuve el consentimiento informado del paciente
              conforme a la Ley N° 29733.
            </span>
          </label>
        </fieldset>

        {/* ------------------------------------------------------------------ */}
        {/* Acciones del formulario                                             */}
        {/* ------------------------------------------------------------------ */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Link
            href="/pacientes"
            aria-label="Cancelar y volver a la lista de pacientes"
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
            {isLoading ? "Guardando..." : "Guardar paciente"}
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
