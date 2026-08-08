/**
 * DTO de validación para el módulo de Feedback / Soporte in-app.
 *
 * Usa zod (igual que complaints.dto.ts) en lugar de class-validator, por
 * consistencia con el patrón del proyecto y para mantener TypeScript estricto
 * sin dependencia de `emitDecoratorMetadata`.
 *
 * REGLAS DE NEGOCIO (superRefine):
 *   - type === "rating"    → rating es requerido (1-5 entero).
 *   - type === "bug"       → message no vacío (mín. 3 chars).
 *   - type === "sugerencia"→ message no vacío (mín. 3 chars).
 *
 * SEGURIDAD:
 *   - Todos los campos de texto pasan por `.trim()` para rechazar payloads
 *     compuestos solo de espacios.
 *   - `message` y `route` tienen límite superior para prevenir payloads
 *     gigantes que saturen el almacenamiento.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Constantes de validación
// ---------------------------------------------------------------------------

/** Longitud máxima del campo message (caracteres). */
const MAX_MESSAGE_LENGTH = 2000;

/** Longitud máxima del campo route (caracteres). */
const MAX_ROUTE_LENGTH = 300;

// ---------------------------------------------------------------------------
// Schema zod
// ---------------------------------------------------------------------------

/**
 * Schema de validación para el body de POST /api/feedback.
 *
 * El campo `rating` acepta null explícito (para clientes que envían
 * `rating: null` en los tipos bug/sugerencia) o undefined si se omite.
 */
export const createFeedbackSchema = z
  .object({
    /**
     * Tipo de feedback: bug, sugerencia o rating.
     * Determina qué campos adicionales son requeridos (ver superRefine).
     */
    type: z.enum(["bug", "sugerencia", "rating"], {
      errorMap: () => ({
        message:
          "El campo 'type' debe ser 'bug', 'sugerencia' o 'rating'.",
      }),
    }),

    /**
     * Valoración numérica 1-5. Solo requerida cuando type === "rating".
     * Para bug/sugerencia debe omitirse o enviarse null.
     */
    rating: z
      .number()
      .int("El campo 'rating' debe ser un número entero.")
      .min(1, "El campo 'rating' debe ser al menos 1.")
      .max(5, "El campo 'rating' no puede superar 5.")
      .nullable()
      .optional(),

    /**
     * Texto libre del usuario (máx. 2000 chars).
     * Requerido (mín. 3 chars) para bug y sugerencia; opcional para rating.
     */
    message: z
      .string()
      .trim()
      .max(
        MAX_MESSAGE_LENGTH,
        `El campo 'message' no puede superar ${MAX_MESSAGE_LENGTH} caracteres.`,
      )
      .optional(),

    /**
     * Ruta o módulo de la app desde donde se envía el feedback.
     * Ej: "/calculadoras/indice-rox". Opcional.
     */
    route: z
      .string()
      .trim()
      .max(
        MAX_ROUTE_LENGTH,
        `El campo 'route' no puede superar ${MAX_ROUTE_LENGTH} caracteres.`,
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "rating") {
      // Para rating: el campo rating debe estar presente y ser 1-5.
      // null explícito o undefined ambos son inválidos en este contexto.
      if (data.rating === null || data.rating === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rating"],
          message:
            "El campo 'rating' es requerido cuando type es 'rating' (debe ser un entero entre 1 y 5).",
        });
      }
    }

    if (data.type === "bug" || data.type === "sugerencia") {
      // Para bug y sugerencia: message no puede estar vacío ni ser demasiado corto.
      if (
        data.message === undefined ||
        data.message === null ||
        data.message.length < 3
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["message"],
          message:
            `El campo 'message' es requerido cuando type es '${data.type}' (mínimo 3 caracteres).`,
        });
      }
    }
  });

/** Tipo TypeScript inferido del schema de creación de feedback. */
export type CreateFeedbackDto = z.infer<typeof createFeedbackSchema>;

// ---------------------------------------------------------------------------
// Schema de actualización de estado (PATCH /:id)
// ---------------------------------------------------------------------------

/**
 * Schema de validación para el body de PATCH /api/feedback/:id.
 * Solo permite cambiar el estado a los valores del enum FeedbackStatus.
 */
export const updateFeedbackStatusSchema = z.object({
  status: z.enum(["nuevo", "revisado"], {
    errorMap: () => ({
      message: "El campo 'status' debe ser 'nuevo' o 'revisado'.",
    }),
  }),
});

/** Tipo TypeScript inferido del schema de actualización de estado. */
export type UpdateFeedbackStatusDto = z.infer<
  typeof updateFeedbackStatusSchema
>;
