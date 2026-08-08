/**
 * Libro de Reclamaciones Virtual — `/reclamaciones`.
 *
 * Formulario accesible (ARIA) que envía POST /api/complaints con el tipo
 * CreateComplaintRequest de @medex/types. En caso de éxito muestra una
 * CONSTANCIA con correlativo, fecha y botón de impresión.
 *
 * Validación cliente con Zod; todos los campos requeridos están marcados
 * con aria-invalid / aria-describedby para lectores de pantalla.
 *
 * Conforme al Código de Protección y Defensa del Consumidor (Ley 29571) e
 * INDECOPI — plazo de respuesta: 15 días hábiles.
 *
 * Client Component — accesible sin sesión.
 */

"use client";

import { useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { AlertCircle, CheckCircle2, Loader2, Printer, ScrollText } from "lucide-react";
import type { CreateComplaintRequest, ComplaintReceipt } from "@medex/types";
import { env } from "@/env";

// ---------------------------------------------------------------------------
// Esquema de validación Zod
// ---------------------------------------------------------------------------

/**
 * Schema Zod para el formulario de reclamaciones.
 * Convierte claimed_amount (string en soles) a céntimos (number | null).
 */
const complaintSchema = z.object({
  type: z.enum(["RECLAMO", "QUEJA"], {
    required_error: "Debes seleccionar Reclamo o Queja.",
  }),
  full_name: z
    .string()
    .min(3, "El nombre completo debe tener al menos 3 caracteres.")
    .max(200, "El nombre no puede superar los 200 caracteres."),
  document_type: z.enum(["DNI", "CE"], {
    required_error: "Selecciona el tipo de documento.",
  }),
  document_number: z
    .string()
    .min(8, "El número de documento debe tener al menos 8 caracteres.")
    .max(20, "El número de documento no puede superar los 20 caracteres.")
    .regex(/^\d+$/, "El número de documento solo debe contener dígitos."),
  address: z
    .string()
    .min(5, "El domicilio debe tener al menos 5 caracteres.")
    .max(300, "El domicilio no puede superar los 300 caracteres."),
  phone: z
    .string()
    .min(7, "El teléfono debe tener al menos 7 caracteres.")
    .max(20, "El teléfono no puede superar los 20 caracteres."),
  email: z
    .string()
    .email("Ingresa un correo electrónico válido."),
  service_description: z
    .string()
    .min(5, "La descripción del servicio debe tener al menos 5 caracteres.")
    .max(500, "La descripción no puede superar los 500 caracteres."),
  /** Monto en soles (texto del input). Puede estar vacío → null. */
  claimed_amount_soles: z
    .string()
    .optional()
    .refine(
      (v) => v === undefined || v === "" || /^\d+(\.\d{0,2})?$/.test(v),
      "El monto debe ser un número válido en soles (ej. 49.90).",
    ),
  detail: z
    .string()
    .min(20, "El detalle debe tener al menos 20 caracteres.")
    .max(2000, "El detalle no puede superar los 2000 caracteres."),
  consumer_request: z
    .string()
    .min(10, "El pedido debe tener al menos 10 caracteres.")
    .max(1000, "El pedido no puede superar los 1000 caracteres."),
});

/** Tipo inferido del schema Zod del formulario. */
type ComplaintForm = z.infer<typeof complaintSchema>;

/** Error de validación por campo. */
type FormErrors = Partial<Record<keyof ComplaintForm, string>>;

// ---------------------------------------------------------------------------
// Estado del formulario
// ---------------------------------------------------------------------------

/** Valores iniciales del formulario. */
const INITIAL_FORM: ComplaintForm = {
  type: "RECLAMO",
  full_name: "",
  document_type: "DNI",
  document_number: "",
  address: "",
  phone: "",
  email: "",
  service_description: "Suscripción Edubba — plataforma de referencia farmacológica digital",
  claimed_amount_soles: "",
  detail: "",
  consumer_request: "",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Convierte el monto en soles (string) a céntimos (number | null).
 *
 * @param soles string del monto en soles, vacío si no aplica
 * @returns monto en céntimos o null si no aplica
 */
function solesToCents(soles: string | undefined): number | null {
  if (!soles || soles.trim() === "") return null;
  const parsed = parseFloat(soles);
  if (isNaN(parsed)) return null;
  return Math.round(parsed * 100);
}

/**
 * Formatea una fecha ISO 8601 en formato legible en español (Perú).
 *
 * @param isoDate fecha ISO 8601
 * @returns fecha formateada, ej. "13 de junio de 2026, 10:30:00"
 */
function formatDate(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleString("es-PE", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return isoDate;
  }
}

// ---------------------------------------------------------------------------
// Constancia de registro (se muestra tras éxito)
// ---------------------------------------------------------------------------

/** Props de la constancia de registro de reclamo. */
interface ConstanciaProps {
  receipt: ComplaintReceipt;
}

/**
 * Constancia de registro de reclamo/queja con botón de impresión.
 *
 * @param props la constancia devuelta por la API
 * @returns el panel de constancia con correlativo, fecha y estado
 */
function Constancia({ receipt }: ConstanciaProps): JSX.Element {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-live="polite"
      aria-label="Constancia de registro de reclamo"
    >
      {/* Indicador de éxito */}
      <div className="flex items-center gap-3">
        <CheckCircle2
          aria-hidden="true"
          className="h-8 w-8 shrink-0 text-severity-none"
        />
        <div>
          <p className="font-display text-lg font-semibold text-text">
            Registro exitoso
          </p>
          <p className="text-sm text-text-muted">
            Tu reclamo/queja ha sido registrado. Guarda tu constancia.
          </p>
        </div>
      </div>

      {/* Constancia imprimible */}
      <div
        className="rounded-2xl border border-border bg-surface p-6 print:border-black print:bg-white print:shadow-none"
        id="constancia-imprimible"
      >
        <div className="flex items-center justify-between">
          <p className="font-display text-base font-semibold text-text print:text-black">
            Edubba — Libro de Reclamaciones
          </p>
          <span className="rounded-full bg-primary/10 px-3 py-0.5 text-xs font-semibold text-primary print:bg-gray-100 print:text-black">
            {receipt.status}
          </span>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted print:text-gray-600">
              N° de correlativo
            </dt>
            <dd className="mt-0.5 font-display text-base font-bold text-text print:text-black">
              {receipt.codigo}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted print:text-gray-600">
              Fecha de registro
            </dt>
            <dd className="mt-0.5 text-text print:text-black">
              {formatDate(receipt.created_at)}
            </dd>
          </div>
        </dl>

        <p className="mt-5 text-xs text-text-muted print:text-gray-600">
          Plazo de respuesta: <strong className="text-text print:text-black">15 días hábiles</strong>{" "}
          desde la fecha de registro. El registro de un reclamo o queja no impide
          acudir a otras vías de protección al consumidor (INDECOPI).
        </p>
      </div>

      {/* Botón de impresión */}
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-5 text-sm font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary print:hidden"
        aria-label="Imprimir o descargar la constancia de reclamo"
      >
        <Printer aria-hidden="true" className="h-4 w-4" />
        Imprimir / Descargar
      </button>

      <p className="text-xs text-text-muted">
        También recibirás confirmación en el correo que indicaste en el formulario.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Libro de Reclamaciones Virtual de Edubba.
 *
 * Formulario accesible con validación Zod y envío a POST /api/complaints.
 * En éxito muestra constancia con correlativo y opción de imprimir.
 *
 * @returns la página `/reclamaciones`
 */
export default function ReclamacionesPage(): JSX.Element {
  const [form, setForm] = useState<ComplaintForm>(INITIAL_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitState, setSubmitState] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [apiError, setApiError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ComplaintReceipt | null>(null);

  /**
   * Actualiza un campo del formulario y borra su error si existe.
   *
   * @param field nombre del campo del formulario
   * @param value nuevo valor del campo
   */
  function updateField<K extends keyof ComplaintForm>(field: K, value: ComplaintForm[K]): void {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  /**
   * Maneja el envío del formulario: valida, construye el request y llama a la API.
   *
   * @param e evento de submit del formulario
   */
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();

    // Validar con Zod
    const result = complaintSchema.safeParse(form);
    if (!result.success) {
      const fieldErrors: FormErrors = {};
      for (const issue of result.error.issues) {
        const field = issue.path[0] as keyof ComplaintForm;
        if (!fieldErrors[field]) {
          fieldErrors[field] = issue.message;
        }
      }
      setErrors(fieldErrors);
      // Enfocar el primer campo con error
      const firstErrorField = Object.keys(fieldErrors)[0];
      if (firstErrorField) {
        const el = document.getElementById(`field-${firstErrorField}`);
        el?.focus();
      }
      return;
    }

    setSubmitState("loading");
    setApiError(null);

    // Construir el request convirtiendo soles a céntimos
    const body: CreateComplaintRequest = {
      type: result.data.type,
      full_name: result.data.full_name,
      document_type: result.data.document_type,
      document_number: result.data.document_number,
      address: result.data.address,
      phone: result.data.phone,
      email: result.data.email,
      service_description: result.data.service_description,
      claimed_amount_cents: solesToCents(result.data.claimed_amount_soles),
      detail: result.data.detail,
      consumer_request: result.data.consumer_request,
    };

    try {
      const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
      const res = await fetch(`${apiBase}/api/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        setSubmitState("error");
        setApiError(
          `Error al registrar el reclamo (${res.status}). ${errText || "Intenta de nuevo o contáctanos directamente."}`,
        );
        return;
      }

      const data = (await res.json()) as ComplaintReceipt;
      setReceipt(data);
      setSubmitState("success");
    } catch (error) {
      console.error("[Edubba] Error al enviar reclamo:", error);
      setSubmitState("error");
      setApiError(
        "Error de conexión al registrar el reclamo. Verifica tu conexión e intenta de nuevo.",
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Render: constancia en éxito
  // ---------------------------------------------------------------------------
  if (submitState === "success" && receipt !== null) {
    return (
      <div className="flex flex-col">
        <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur print:hidden">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
            <Link
              href="/"
              className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Edubba
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6">
          <Constancia receipt={receipt} />
        </main>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Render: formulario
  // ---------------------------------------------------------------------------
  return (
    <div className="flex flex-col">
      {/* Header simple */}
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Edubba
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6">
        {/* Encabezado */}
        <div className="flex items-center gap-3">
          <ScrollText aria-hidden="true" className="h-7 w-7 shrink-0 text-primary" />
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
              Libro de Reclamaciones
            </h1>
            <p className="mt-0.5 text-sm text-text-muted">
              Conforme al Código de Protección y Defensa del Consumidor (Ley 29571)
            </p>
          </div>
        </div>

        {/* Nota legal introductoria */}
        <div
          className="mt-5 rounded-xl border border-border bg-surface px-4 py-3 text-xs leading-relaxed text-text-muted"
          role="note"
        >
          <p>
            <strong className="text-text">Plazo de respuesta: 15 días hábiles</strong> desde
            la fecha de registro. El registro de un reclamo o queja no impide acudir
            a otras vías de protección al consumidor, incluyendo{" "}
            <strong className="text-text">INDECOPI</strong>.
          </p>
        </div>

        {/* Formulario */}
        {/* eslint-disable-next-line @typescript-eslint/no-misused-promises */}
        <form
          onSubmit={handleSubmit}
          className="mt-8 space-y-6"
          aria-label="Formulario de Libro de Reclamaciones"
          noValidate
        >
          {/* 1. Tipo: Reclamo / Queja */}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-text">
              Tipo de registro <span aria-hidden="true" className="text-severity-severe">*</span>
            </legend>
            <div
              role="radiogroup"
              aria-label="Tipo de registro: Reclamo o Queja"
              aria-required="true"
              className="space-y-3"
            >
              {(["RECLAMO", "QUEJA"] as const).map((tipo) => (
                <label
                  key={tipo}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-primary has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="radio"
                    name="type"
                    value={tipo}
                    checked={form.type === tipo}
                    onChange={() => updateField("type", tipo)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    aria-describedby={`type-desc-${tipo}`}
                  />
                  <div>
                    <span className="text-sm font-semibold text-text">{tipo}</span>
                    <p
                      id={`type-desc-${tipo}`}
                      className="mt-0.5 text-xs text-text-muted"
                    >
                      {tipo === "RECLAMO"
                        ? "Disconformidad con el bien o servicio recibido. Implica una compensación o corrección esperada."
                        : "Malestar o descontento con la atención recibida. No implica necesariamente una compensación económica."}
                    </p>
                  </div>
                </label>
              ))}
            </div>
            {errors.type && (
              <p role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.type}
              </p>
            )}
          </fieldset>

          {/* 2. Nombre completo */}
          <div>
            <label
              htmlFor="field-full_name"
              className="mb-1.5 block text-sm font-semibold text-text"
            >
              Nombre completo <span aria-hidden="true" className="text-severity-severe">*</span>
            </label>
            <input
              id="field-full_name"
              type="text"
              value={form.full_name}
              onChange={(e) => updateField("full_name", e.target.value)}
              aria-required="true"
              aria-invalid={!!errors.full_name}
              aria-describedby={errors.full_name ? "err-full_name" : undefined}
              placeholder="Nombres y apellidos completos"
              className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
            />
            {errors.full_name && (
              <p id="err-full_name" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.full_name}
              </p>
            )}
          </div>

          {/* 3. Tipo de documento + número */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="field-document_type"
                className="mb-1.5 block text-sm font-semibold text-text"
              >
                Tipo de doc. <span aria-hidden="true" className="text-severity-severe">*</span>
              </label>
              <select
                id="field-document_type"
                value={form.document_type}
                onChange={(e) => updateField("document_type", e.target.value as "DNI" | "CE")}
                aria-required="true"
                aria-invalid={!!errors.document_type}
                aria-describedby={errors.document_type ? "err-document_type" : undefined}
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
              >
                <option value="DNI">DNI</option>
                <option value="CE">Carné de Extranjería</option>
              </select>
              {errors.document_type && (
                <p id="err-document_type" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                  <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                  {errors.document_type}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="field-document_number"
                className="mb-1.5 block text-sm font-semibold text-text"
              >
                Número de documento <span aria-hidden="true" className="text-severity-severe">*</span>
              </label>
              <input
                id="field-document_number"
                type="text"
                inputMode="numeric"
                value={form.document_number}
                onChange={(e) => updateField("document_number", e.target.value)}
                aria-required="true"
                aria-invalid={!!errors.document_number}
                aria-describedby={errors.document_number ? "err-document_number" : undefined}
                placeholder="12345678"
                maxLength={20}
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
              />
              {errors.document_number && (
                <p id="err-document_number" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                  <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                  {errors.document_number}
                </p>
              )}
            </div>
          </div>

          {/* 4. Domicilio */}
          <div>
            <label
              htmlFor="field-address"
              className="mb-1.5 block text-sm font-semibold text-text"
            >
              Domicilio <span aria-hidden="true" className="text-severity-severe">*</span>
            </label>
            <input
              id="field-address"
              type="text"
              value={form.address}
              onChange={(e) => updateField("address", e.target.value)}
              aria-required="true"
              aria-invalid={!!errors.address}
              aria-describedby={errors.address ? "err-address" : undefined}
              placeholder="Av. Ejemplo 123, Lima"
              className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
            />
            {errors.address && (
              <p id="err-address" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.address}
              </p>
            )}
          </div>

          {/* 5. Teléfono + Email */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="field-phone"
                className="mb-1.5 block text-sm font-semibold text-text"
              >
                Teléfono <span aria-hidden="true" className="text-severity-severe">*</span>
              </label>
              <input
                id="field-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => updateField("phone", e.target.value)}
                aria-required="true"
                aria-invalid={!!errors.phone}
                aria-describedby={errors.phone ? "err-phone" : undefined}
                placeholder="987654321"
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
              />
              {errors.phone && (
                <p id="err-phone" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                  <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                  {errors.phone}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="field-email"
                className="mb-1.5 block text-sm font-semibold text-text"
              >
                Correo electrónico <span aria-hidden="true" className="text-severity-severe">*</span>
              </label>
              <input
                id="field-email"
                type="email"
                value={form.email}
                onChange={(e) => updateField("email", e.target.value)}
                aria-required="true"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "err-email" : undefined}
                placeholder="tu@correo.com"
                className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
              />
              {errors.email && (
                <p id="err-email" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                  <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                  {errors.email}
                </p>
              )}
            </div>
          </div>

          {/* 6. Bien / Servicio */}
          <div>
            <label
              htmlFor="field-service_description"
              className="mb-1.5 block text-sm font-semibold text-text"
            >
              Identificación del bien/servicio <span aria-hidden="true" className="text-severity-severe">*</span>
            </label>
            <input
              id="field-service_description"
              type="text"
              value={form.service_description}
              onChange={(e) => updateField("service_description", e.target.value)}
              aria-required="true"
              aria-invalid={!!errors.service_description}
              aria-describedby={errors.service_description ? "err-service_description" : undefined}
              placeholder="Suscripción Edubba mensual — Plan Profesional"
              className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
            />
            {errors.service_description && (
              <p id="err-service_description" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.service_description}
              </p>
            )}
          </div>

          {/* 7. Monto reclamado (opcional) */}
          <div>
            <label
              htmlFor="field-claimed_amount_soles"
              className="mb-1.5 block text-sm font-semibold text-text"
            >
              Monto reclamado (S/){" "}
              <span className="font-normal text-text-muted">(opcional)</span>
            </label>
            <input
              id="field-claimed_amount_soles"
              type="text"
              inputMode="decimal"
              value={form.claimed_amount_soles ?? ""}
              onChange={(e) => updateField("claimed_amount_soles", e.target.value)}
              aria-required="false"
              aria-invalid={!!errors.claimed_amount_soles}
              aria-describedby={errors.claimed_amount_soles ? "err-claimed_amount" : "hint-claimed_amount"}
              placeholder="49.90"
              className="w-full min-h-[44px] rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
            />
            <p id="hint-claimed_amount" className="mt-1 text-xs text-text-muted">
              Ingresa el monto en soles si aplica (ej. 49.90). Deja vacío si no reclamas un monto específico.
            </p>
            {errors.claimed_amount_soles && (
              <p id="err-claimed_amount" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.claimed_amount_soles}
              </p>
            )}
          </div>

          {/* 8. Detalle del reclamo */}
          <div>
            <label
              htmlFor="field-detail"
              className="mb-1.5 block text-sm font-semibold text-text"
            >
              Detalle del reclamo/queja <span aria-hidden="true" className="text-severity-severe">*</span>
            </label>
            <textarea
              id="field-detail"
              value={form.detail}
              onChange={(e) => updateField("detail", e.target.value)}
              aria-required="true"
              aria-invalid={!!errors.detail}
              aria-describedby={errors.detail ? "err-detail" : "hint-detail"}
              rows={5}
              placeholder="Describe con detalle qué ocurrió, cuándo y cómo afectó la prestación del servicio..."
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
            />
            <p id="hint-detail" className="mt-1 text-xs text-text-muted">
              Mínimo 20 caracteres. Sé específico/a para que podamos atenderte mejor.
            </p>
            {errors.detail && (
              <p id="err-detail" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.detail}
              </p>
            )}
          </div>

          {/* 9. Pedido del consumidor */}
          <div>
            <label
              htmlFor="field-consumer_request"
              className="mb-1.5 block text-sm font-semibold text-text"
            >
              Pedido <span aria-hidden="true" className="text-severity-severe">*</span>
            </label>
            <textarea
              id="field-consumer_request"
              value={form.consumer_request}
              onChange={(e) => updateField("consumer_request", e.target.value)}
              aria-required="true"
              aria-invalid={!!errors.consumer_request}
              aria-describedby={errors.consumer_request ? "err-consumer_request" : "hint-consumer_request"}
              rows={3}
              placeholder="¿Qué esperas como solución? (ej. reembolso, corrección del servicio, explicación...)"
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder-text-muted transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary aria-[invalid=true]:border-severity-severe"
            />
            <p id="hint-consumer_request" className="mt-1 text-xs text-text-muted">
              Indica qué esperas como respuesta o solución a tu reclamo/queja.
            </p>
            {errors.consumer_request && (
              <p id="err-consumer_request" role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-severity-severe">
                <AlertCircle aria-hidden="true" className="h-3.5 w-3.5" />
                {errors.consumer_request}
              </p>
            )}
          </div>

          {/* Error de API */}
          {submitState === "error" && apiError !== null && (
            <div
              role="alert"
              aria-live="assertive"
              className="flex items-start gap-2 rounded-xl bg-severity-severe/10 px-4 py-3 text-sm text-severity-severe"
            >
              <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{apiError}</span>
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={submitState === "loading"}
            aria-busy={submitState === "loading"}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitState === "loading" ? (
              <>
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                Enviando...
              </>
            ) : (
              "Registrar reclamo/queja"
            )}
          </button>

          <p className="text-center text-xs text-text-muted">
            Campos marcados con <span aria-hidden="true" className="text-severity-severe">*</span> son obligatorios.
          </p>
        </form>
      </main>
    </div>
  );
}
