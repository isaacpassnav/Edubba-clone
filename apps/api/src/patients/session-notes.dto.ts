/**
 * DTOs de validación (zod) de Notas de sesión SOAP (EHR-lite Fase 2 Parte 2).
 *
 * Validación estricta (`.strict()`); textos con `.trim()` y cota superior.
 * REGLA DE NEGOCIO: al crear, al menos uno de los 4 campos SOAP debe tener
 * contenido (una nota vacía no aporta valor clínico).
 *
 * Los campos SOAP se cifran en el servicio antes de persistir. El código CIE-11
 * (`diagnosis_code`) NO se cifra: es referencia pública.
 */

import { z } from "zod";

/** Longitud máxima de cada campo SOAP. */
const MAX_SOAP = 8000;
/** Longitud máxima del código CIE-11 (ej. "6A70.1"). */
const MAX_CODE = 20;
/** Longitud máxima del título de diagnóstico. */
const MAX_TITLE = 300;

/** Longitud máxima del detalle de riesgo (cifrado). */
const MAX_RISK_NOTES = 4000;

/** Tipo de nota (espeja el enum Prisma/types). */
const noteTypeEnum = z.enum([
  "primera_evaluacion",
  "seguimiento",
  "crisis",
  "alta",
]);

/** Nivel de riesgo suicida (espeja el enum Prisma/types). */
const riskLevelEnum = z.enum(["none", "low", "moderate", "high"]);

/** Campos SOAP + diagnóstico + riesgo reutilizados en crear/editar. */
const soapFields = {
  subjective: z.string().trim().max(MAX_SOAP).nullable().optional(),
  objective: z.string().trim().max(MAX_SOAP).nullable().optional(),
  assessment: z.string().trim().max(MAX_SOAP).nullable().optional(),
  plan: z.string().trim().max(MAX_SOAP).nullable().optional(),
  diagnosis_code: z.string().trim().max(MAX_CODE).nullable().optional(),
  diagnosis_title: z.string().trim().max(MAX_TITLE).nullable().optional(),
  // Evaluación de riesgo suicida.
  risk_level: riskLevelEnum.nullable().optional(),
  risk_ideation: z.boolean().nullable().optional(),
  risk_plan: z.boolean().nullable().optional(),
  risk_previous_attempt: z.boolean().nullable().optional(),
  risk_notes: z.string().trim().max(MAX_RISK_NOTES).nullable().optional(),
};

/** `true` si al menos un campo SOAP tiene contenido no vacío. */
function hasAnySoap(obj: {
  subjective?: string | null;
  objective?: string | null;
  assessment?: string | null;
  plan?: string | null;
}): boolean {
  return [obj.subjective, obj.objective, obj.assessment, obj.plan].some(
    (v) => typeof v === "string" && v.trim().length > 0,
  );
}

/** Schema de creación de nota (`POST /api/patients/:patientId/notes`). */
export const createSessionNoteSchema = z
  .object({
    session_date: z
      .string({ required_error: "La fecha de sesión es obligatoria." })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de sesión debe tener formato YYYY-MM-DD."),
    note_type: noteTypeEnum,
    ...soapFields,
  })
  .strict()
  .refine(hasAnySoap, {
    message: "La nota debe incluir contenido en al menos un campo (S/O/A/P).",
  });

/** Schema de edición de nota (`PATCH .../notes/:noteId`). Parcial. */
export const updateSessionNoteSchema = z
  .object({
    session_date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de sesión debe tener formato YYYY-MM-DD.")
      .optional(),
    note_type: noteTypeEnum.optional(),
    ...soapFields,
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Debes enviar al menos un campo para actualizar.",
  });

/** Tipo inferido del schema de creación. */
export type CreateSessionNoteDto = z.infer<typeof createSessionNoteSchema>;
/** Tipo inferido del schema de edición. */
export type UpdateSessionNoteDto = z.infer<typeof updateSessionNoteSchema>;
