/**
 * DTOs de validación (zod) de Mediciones de escalas (EHR-lite Fase 2 Parte 3).
 *
 * Validación estricta (`.strict()`). El `score` es un entero ≥ 0; `scale_id` y
 * `measured_at` obligatorios al crear. Solo la `note` se cifra en el servicio;
 * el resto (estructurado) se guarda en claro para graficar/ordenar.
 */

import { z } from "zod";

/** Longitud máxima de scale_id (ej. "phq9"). */
const MAX_SCALE_ID = 60;
/** Longitud máxima del nombre legible de la escala. */
const MAX_SCALE_NAME = 120;
/** Longitud máxima de la severidad textual. */
const MAX_SEVERITY = 60;
/** Longitud máxima de la nota libre (cifrada). */
const MAX_NOTE = 4000;
/** Puntaje máximo razonable (cota anti-payload; ninguna escala supera esto). */
const MAX_SCORE = 100000;

/** Schema de creación de medición (`POST /api/patients/:patientId/measurements`). */
export const createScaleMeasurementSchema = z
  .object({
    scale_id: z
      .string({ required_error: "scale_id es obligatorio." })
      .trim()
      .min(1, "scale_id no puede estar vacío.")
      .max(MAX_SCALE_ID),
    scale_name: z.string().trim().max(MAX_SCALE_NAME).nullable().optional(),
    score: z
      .number({ required_error: "El puntaje es obligatorio." })
      .int("El puntaje debe ser un número entero.")
      .min(0, "El puntaje no puede ser negativo.")
      .max(MAX_SCORE),
    max_score: z.number().int().min(0).max(MAX_SCORE).nullable().optional(),
    severity: z.string().trim().max(MAX_SEVERITY).nullable().optional(),
    measured_at: z
      .string({ required_error: "La fecha de medición es obligatoria." })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de medición debe tener formato YYYY-MM-DD."),
    note: z.string().trim().max(MAX_NOTE).nullable().optional(),
  })
  .strict();

/** Schema de edición de medición (`PATCH .../measurements/:id`). Parcial. */
export const updateScaleMeasurementSchema = z
  .object({
    scale_id: z.string().trim().min(1).max(MAX_SCALE_ID).optional(),
    scale_name: z.string().trim().max(MAX_SCALE_NAME).nullable().optional(),
    score: z.number().int().min(0).max(MAX_SCORE).optional(),
    max_score: z.number().int().min(0).max(MAX_SCORE).nullable().optional(),
    severity: z.string().trim().max(MAX_SEVERITY).nullable().optional(),
    measured_at: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de medición debe tener formato YYYY-MM-DD.")
      .optional(),
    note: z.string().trim().max(MAX_NOTE).nullable().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Debes enviar al menos un campo para actualizar.",
  });

/** Tipo inferido del schema de creación. */
export type CreateScaleMeasurementDto = z.infer<typeof createScaleMeasurementSchema>;
/** Tipo inferido del schema de edición. */
export type UpdateScaleMeasurementDto = z.infer<typeof updateScaleMeasurementSchema>;
