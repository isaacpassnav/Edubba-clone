"use client";

/**
 * DemoRequestWidget — botón + modal para solicitar un acceso de prueba de Edubba.
 *
 * Componente autocontenido: incluye el botón disparador y el diálogo modal.
 * Diseñado para ser embebido en Server Components de páginas públicas (`/planes`, `/`).
 *
 * Flujo:
 *   1. El usuario hace clic en el botón "Solicita tu prueba gratis".
 *   2. Se abre un modal accesible con el formulario de solicitud.
 *   3. El formulario valida email (requerido) y nombre (requerido) en el cliente.
 *   4. POST público a `/api/demo-requests` (sin auth).
 *   5. En éxito: mensaje claro de confirmación con aria-live="polite".
 *   6. En error: mensaje accesible con aria-live="assertive".
 *
 * Accesibilidad:
 *   - Botón disparador ≥ 44px, aria-haspopup="dialog", aria-expanded.
 *   - Modal: role="dialog", aria-modal, aria-labelledby.
 *   - Foco inicial en el primer campo al abrir; devuelve al disparador al cerrar.
 *   - Cierre con Escape y clic en el fondo.
 *   - Campos con labels asociados, aria-required, aria-invalid, aria-describedby.
 *   - Controles táctiles ≥ 44px.
 */

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { z } from "zod";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  X,
} from "lucide-react";
import { createDemoRequest } from "@/lib/demo-requests-api";

// ---------------------------------------------------------------------------
// Tipos y constantes
// ---------------------------------------------------------------------------

/** Estado del flujo de envío del formulario. */
type SubmitState = "idle" | "loading" | "success" | "error";

/** Opciones de profesión disponibles en el selector. */
const PROFESSION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "Enfermería", label: "Enfermería" },
  { value: "Farmacia", label: "Farmacia" },
  { value: "Medicina", label: "Medicina" },
  { value: "Psicología", label: "Psicología" },
  { value: "Estudiante", label: "Estudiante de ciencias de la salud" },
  { value: "Otro", label: "Otro" },
];

/** Valores iniciales del formulario. */
const INITIAL_FORM = {
  email: "",
  full_name: "",
  profession: "",
  message: "",
};

type DemoForm = typeof INITIAL_FORM;

// ---------------------------------------------------------------------------
// Esquema de validación Zod (idéntico al contrato del backend)
// ---------------------------------------------------------------------------

/**
 * Schema Zod para el formulario de solicitud de prueba.
 * Los requisitos coinciden con la validación del backend (DemoRequestInput).
 */
const demoRequestSchema = z.object({
  email: z
    .string()
    .min(1, "El correo electrónico es requerido.")
    .email("Ingresa un correo electrónico válido."),
  full_name: z
    .string()
    .min(2, "El nombre completo debe tener al menos 2 caracteres.")
    .max(200, "El nombre no puede superar los 200 caracteres."),
  profession: z.string().optional(),
  message: z
    .string()
    .max(1000, "El mensaje no puede superar los 1000 caracteres.")
    .optional(),
});

/** Errores de validación por campo del formulario. */
type FormErrors = Partial<Record<keyof DemoForm, string>>;

// ---------------------------------------------------------------------------
// Props del componente
// ---------------------------------------------------------------------------

/** Props del DemoRequestWidget. */
export interface DemoRequestWidgetProps {
  /**
   * Etiqueta del botón disparador.
   * @default "Solicita tu prueba gratis"
   */
  buttonLabel?: string;
  /**
   * Variante visual del botón disparador.
   * - "primary": fondo primary, texto background (para fondos neutros).
   * - "outline": borde primary, texto primary (para fondos primarios o cuando hay otro CTA primario).
   * @default "primary"
   */
  buttonVariant?: "primary" | "outline";
  /**
   * Clases adicionales para el contenedor del botón disparador.
   */
  className?: string;
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

/**
 * Widget autocontenido de solicitud de prueba: botón disparador + modal.
 *
 * Se monta en páginas públicas (Server Components) y gestiona su propio estado.
 *
 * @param props configuración del botón disparador
 * @returns el botón y el modal de solicitud de prueba
 */
export function DemoRequestWidget({
  buttonLabel = "Solicita tu prueba gratis",
  buttonVariant = "primary",
  className,
}: DemoRequestWidgetProps): JSX.Element {
  const titleId = useId();

  // Estado de visibilidad del modal.
  const [isOpen, setIsOpen] = useState(false);

  // Controles del formulario.
  const [form, setForm] = useState<DemoForm>(INITIAL_FORM);
  const [errors, setErrors] = useState<FormErrors>({});

  // Estado del envío.
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [apiError, setApiError] = useState<string | null>(null);

  // Refs para gestión del foco.
  const firstFieldRef = useRef<HTMLInputElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);

  // ---------------------------------------------------------------------------
  // Gestión del modal
  // ---------------------------------------------------------------------------

  /** Abre el modal y mueve el foco al primer campo interactivo. */
  function openModal(): void {
    setIsOpen(true);
    // El foco se establece tras el render del modal.
    setTimeout(() => {
      firstFieldRef.current?.focus();
    }, 50);
  }

  /** Cierra el modal y devuelve el foco al botón disparador. */
  function closeModal(): void {
    setIsOpen(false);
    triggerButtonRef.current?.focus();
  }

  /** Captura Escape para cerrar el modal. */
  function handleModalKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      closeModal();
    }
  }

  /** Resetea el formulario al estado inicial. */
  function resetForm(): void {
    setForm(INITIAL_FORM);
    setErrors({});
    setSubmitState("idle");
    setApiError(null);
  }

  // ---------------------------------------------------------------------------
  // Formulario
  // ---------------------------------------------------------------------------

  /**
   * Actualiza un campo del formulario y borra su error si existe.
   *
   * @param field nombre del campo
   * @param value nuevo valor
   */
  function updateField<K extends keyof DemoForm>(
    field: K,
    value: DemoForm[K],
  ): void {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field] !== undefined) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  /**
   * Maneja el envío del formulario: valida, construye el payload y llama a la API.
   *
   * @param e evento de submit del formulario
   */
  async function handleSubmit(
    e: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    e.preventDefault();

    // Validar con Zod.
    const result = demoRequestSchema.safeParse({
      email: form.email,
      full_name: form.full_name,
      profession: form.profession || undefined,
      message: form.message || undefined,
    });

    if (!result.success) {
      const fieldErrors: FormErrors = {};
      for (const issue of result.error.issues) {
        const field = issue.path[0] as keyof DemoForm;
        if (fieldErrors[field] === undefined) {
          fieldErrors[field] = issue.message;
        }
      }
      setErrors(fieldErrors);
      // Enfocar el primer campo con error.
      const firstErrorField = Object.keys(fieldErrors)[0];
      if (firstErrorField !== undefined) {
        const el = document.getElementById(`demo-field-${firstErrorField}`);
        el?.focus();
      }
      return;
    }

    setSubmitState("loading");
    setApiError(null);

    try {
      await createDemoRequest({
        email: result.data.email,
        full_name: result.data.full_name,
        profession: result.data.profession,
        message: result.data.message,
      });
      setSubmitState("success");
    } catch (err: unknown) {
      // No exponer al usuario el detalle técnico de la API (puede contener
      // mensajes internos de la BD/servidor). Se registra en consola para
      // debugging y se muestra un mensaje genérico y amable.
      console.error("[Edubba] Error al enviar solicitud de prueba:", err);
      setApiError(
        "No pudimos enviar tu solicitud en este momento. Revisa tu conexión e inténtalo de nuevo en unos minutos.",
      );
      setSubmitState("error");
    }
  }

  // ---------------------------------------------------------------------------
  // Estilos del botón disparador
  // ---------------------------------------------------------------------------

  const triggerClass =
    buttonVariant === "outline"
      ? "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-primary bg-transparent px-6 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      : "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <>
      {/* Botón disparador */}
      <button
        ref={triggerButtonRef}
        type="button"
        onClick={openModal}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={buttonLabel}
        className={`${triggerClass} ${className ?? ""}`}
      >
        <ClipboardList aria-hidden="true" className="h-4 w-4 shrink-0" />
        {buttonLabel}
      </button>

      {/* Overlay + Modal */}
      {isOpen && (
        <>
          {/* Fondo oscuro — click cierra */}
          <div
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-black/60"
            onClick={closeModal}
          />

          {/* Diálogo */}
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onKeyDown={handleModalKeyDown}
            className="fixed inset-x-4 top-1/2 z-50 max-h-[90dvh] w-full max-w-lg -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-surface shadow-2xl sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2"
            // biome-ignore lint: foco gestionado via firstFieldRef
            tabIndex={-1}
          >
            {/* Cabecera del modal */}
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <h2
                id={titleId}
                className="font-display text-base font-semibold text-text"
              >
                Solicita tu acceso de prueba
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Cerrar formulario de solicitud"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            {/* Cuerpo del modal */}
            <div className="px-6 py-5">
              {/* Estado success */}
              {submitState === "success" && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col items-center gap-4 py-8 text-center"
                >
                  <CheckCircle2
                    aria-hidden="true"
                    className="h-12 w-12 text-emerald-400"
                  />
                  <div>
                    <p className="font-display text-lg font-semibold text-text">
                      ¡Solicitud recibida!
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-text-muted">
                      Te contactaremos al correo indicado para darte acceso.
                      Normalmente respondemos en 1–2 días hábiles.
                    </p>
                  </div>
                  <div className="mt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        resetForm();
                      }}
                      className="text-sm font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      Enviar otra solicitud
                    </button>
                    <span aria-hidden="true" className="text-text-muted">·</span>
                    <button
                      type="button"
                      onClick={closeModal}
                      className="text-sm font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      Cerrar
                    </button>
                  </div>
                </div>
              )}

              {/* Formulario */}
              {submitState !== "success" && (
                <>
                  <p className="mb-5 text-sm leading-relaxed text-text-muted">
                    Déjanos tus datos y te enviamos las credenciales de acceso.
                    Sin costo, sin tarjeta.
                  </p>

                  {/* Error de API */}
                  {submitState === "error" && apiError !== null && (
                    <div
                      role="alert"
                      aria-live="assertive"
                      className="mb-4 flex items-start gap-2 rounded-xl border border-severity-severe/30 bg-severity-severe/10 px-4 py-3 text-sm text-severity-severe"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0"
                      />
                      <span>{apiError}</span>
                    </div>
                  )}

                  {/* eslint-disable-next-line @typescript-eslint/no-misused-promises */}
                  <form
                    onSubmit={handleSubmit}
                    className="flex flex-col gap-4"
                    aria-label="Formulario de solicitud de acceso de prueba"
                    noValidate
                  >
                    {/* Email — requerido */}
                    <div>
                      <label
                        htmlFor="demo-field-email"
                        className="mb-1.5 block text-sm font-semibold text-text"
                      >
                        Correo electrónico{" "}
                        <span
                          aria-hidden="true"
                          className="text-severity-severe"
                        >
                          *
                        </span>
                      </label>
                      <input
                        ref={firstFieldRef}
                        id="demo-field-email"
                        type="email"
                        autoComplete="email"
                        value={form.email}
                        onChange={(e) => {
                          updateField("email", e.target.value);
                        }}
                        aria-required="true"
                        aria-invalid={errors.email !== undefined}
                        aria-describedby={
                          errors.email !== undefined
                            ? "demo-err-email"
                            : undefined
                        }
                        placeholder="tu@correo.com"
                        className="w-full min-h-[44px] rounded-xl border border-border bg-background px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
                      />
                      {errors.email !== undefined && (
                        <p
                          id="demo-err-email"
                          role="alert"
                          className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe"
                        >
                          <AlertCircle
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          {errors.email}
                        </p>
                      )}
                    </div>

                    {/* Nombre completo — requerido */}
                    <div>
                      <label
                        htmlFor="demo-field-full_name"
                        className="mb-1.5 block text-sm font-semibold text-text"
                      >
                        Nombre completo{" "}
                        <span
                          aria-hidden="true"
                          className="text-severity-severe"
                        >
                          *
                        </span>
                      </label>
                      <input
                        id="demo-field-full_name"
                        type="text"
                        autoComplete="name"
                        value={form.full_name}
                        onChange={(e) => {
                          updateField("full_name", e.target.value);
                        }}
                        aria-required="true"
                        aria-invalid={errors.full_name !== undefined}
                        aria-describedby={
                          errors.full_name !== undefined
                            ? "demo-err-full_name"
                            : undefined
                        }
                        placeholder="Nombres y apellidos"
                        className="w-full min-h-[44px] rounded-xl border border-border bg-background px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
                      />
                      {errors.full_name !== undefined && (
                        <p
                          id="demo-err-full_name"
                          role="alert"
                          className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe"
                        >
                          <AlertCircle
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          {errors.full_name}
                        </p>
                      )}
                    </div>

                    {/* Profesión — opcional */}
                    <div>
                      <label
                        htmlFor="demo-field-profession"
                        className="mb-1.5 block text-sm font-semibold text-text"
                      >
                        Profesión{" "}
                        <span className="font-normal text-text-muted">
                          (opcional)
                        </span>
                      </label>
                      <select
                        id="demo-field-profession"
                        value={form.profession}
                        onChange={(e) => {
                          updateField("profession", e.target.value);
                        }}
                        aria-required="false"
                        className="w-full min-h-[44px] rounded-xl border border-border bg-background px-3 py-2 text-sm text-text transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                      >
                        <option value="">Selecciona tu profesión</option>
                        {PROFESSION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Mensaje — opcional */}
                    <div>
                      <label
                        htmlFor="demo-field-message"
                        className="mb-1.5 block text-sm font-semibold text-text"
                      >
                        Mensaje{" "}
                        <span className="font-normal text-text-muted">
                          (opcional)
                        </span>
                      </label>
                      <textarea
                        id="demo-field-message"
                        value={form.message}
                        onChange={(e) => {
                          updateField("message", e.target.value);
                        }}
                        aria-required="false"
                        aria-invalid={errors.message !== undefined}
                        aria-describedby={
                          errors.message !== undefined
                            ? "demo-err-message"
                            : "demo-hint-message"
                        }
                        rows={3}
                        maxLength={1000}
                        placeholder="Cuéntanos sobre tu práctica o contexto de uso…"
                        className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
                      />
                      <p
                        id="demo-hint-message"
                        className="mt-1 flex justify-end text-xs text-text-muted"
                        aria-live="off"
                      >
                        {form.message.length}/1000
                      </p>
                      {errors.message !== undefined && (
                        <p
                          id="demo-err-message"
                          role="alert"
                          className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe"
                        >
                          <AlertCircle
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          {errors.message}
                        </p>
                      )}
                    </div>

                    {/* Submit */}
                    <button
                      type="submit"
                      disabled={submitState === "loading"}
                      aria-busy={submitState === "loading"}
                      className="mt-1 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitState === "loading" ? (
                        <>
                          <Loader2
                            aria-hidden="true"
                            className="h-4 w-4 animate-spin"
                          />
                          Enviando…
                        </>
                      ) : (
                        "Enviar solicitud"
                      )}
                    </button>

                    <p className="text-center text-xs text-text-muted">
                      Campos marcados con{" "}
                      <span
                        aria-hidden="true"
                        className="text-severity-severe"
                      >
                        *
                      </span>{" "}
                      son obligatorios.
                    </p>
                  </form>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
