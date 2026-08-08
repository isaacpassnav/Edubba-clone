/**
 * DTOs de validación (zod) del módulo de Pacientes (EHR-lite).
 *
 * Usa zod como el resto del proyecto (feedback/complaints). Validación estricta
 * (`.strict()`) para rechazar campos extra. Todos los textos pasan por `.trim()`
 * y tienen cota superior (anti-payload). El bloque `consent` es OBLIGATORIO al
 * crear (Ley N° 29733: no hay paciente sin consentimiento registrado).
 *
 * SEGURIDAD:
 *   - `display_alias` es el único dato en claro: se valida acotado; el front
 *     advierte al clínico que no use PII directa.
 *   - El resto de campos personales se cifran en el servicio antes de persistir.
 */

import { z } from "zod";

/** Longitud máxima del alias visible (no-PII). */
const MAX_ALIAS = 80;
/** Longitud máxima de campos de texto cortos cifrados. */
const MAX_SHORT = 200;
/** Longitud máxima de campos de texto largos cifrados. */
const MAX_LONG = 4000;
/** Longitud máxima de la versión de consentimiento. */
const MAX_VERSION = 40;

/** Sexo del paciente (espeja el enum Prisma/types). */
const sexEnum = z.enum(["male", "female", "intersex", "unknown"]);

/** Método de consentimiento (espeja el enum Prisma/types). */
const consentMethodEnum = z.enum(["verbal_in_session", "written_signed", "digital"]);

/** Bloque de consentimiento informado obligatorio al crear el paciente. */
const consentSchema = z
  .object({
    consent_version: z
      .string({ required_error: "La versión de consentimiento es obligatoria." })
      .trim()
      .min(1, "La versión de consentimiento no puede estar vacía.")
      .max(MAX_VERSION),
    method: consentMethodEnum,
  })
  .strict();

/**
 * Schema de creación de paciente (`POST /api/patients`).
 * `display_alias` y `consent` son obligatorios; el resto opcional.
 */
export const createPatientSchema = z
  .object({
    display_alias: z
      .string({ required_error: "El alias del paciente es obligatorio." })
      .trim()
      .min(1, "El alias no puede estar vacío.")
      .max(MAX_ALIAS, `El alias no puede superar ${MAX_ALIAS} caracteres.`),
    full_name: z.string().trim().max(MAX_SHORT).nullable().optional(),
    // Fecha de nacimiento en ISO (YYYY-MM-DD). Se valida formato básico.
    birth_date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de nacimiento debe tener formato YYYY-MM-DD.")
      .nullable()
      .optional(),
    sex: sexEnum.nullable().optional(),
    allergies: z.string().trim().max(MAX_LONG).nullable().optional(),
    chronic_conditions: z.string().trim().max(MAX_LONG).nullable().optional(),
    active_medication: z.string().trim().max(MAX_LONG).nullable().optional(),
    notes: z.string().trim().max(MAX_LONG).nullable().optional(),
    consent: consentSchema,
  })
  .strict();

/** Schema de edición de paciente (`PATCH /api/patients/:id`). Parcial, sin consentimiento. */
export const updatePatientSchema = z
  .object({
    display_alias: z.string().trim().min(1).max(MAX_ALIAS).optional(),
    full_name: z.string().trim().max(MAX_SHORT).nullable().optional(),
    birth_date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de nacimiento debe tener formato YYYY-MM-DD.")
      .nullable()
      .optional(),
    sex: sexEnum.nullable().optional(),
    allergies: z.string().trim().max(MAX_LONG).nullable().optional(),
    chronic_conditions: z.string().trim().max(MAX_LONG).nullable().optional(),
    active_medication: z.string().trim().max(MAX_LONG).nullable().optional(),
    notes: z.string().trim().max(MAX_LONG).nullable().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Debes enviar al menos un campo para actualizar.",
  });

/** Tipo inferido del schema de creación. */
export type CreatePatientDto = z.infer<typeof createPatientSchema>;
/** Tipo inferido del schema de edición. */
export type UpdatePatientDto = z.infer<typeof updatePatientSchema>;
