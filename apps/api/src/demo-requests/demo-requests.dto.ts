/**
 * DTOs de validación para el módulo de solicitudes de prueba (demo-requests).
 *
 * Usa zod para validación en tiempo de ejecución, igual que complaints.dto.ts
 * y feedback.dto.ts. Este patrón es el estándar del proyecto: zod + BadRequestException
 * en el controlador, con el primer error descriptivo como mensaje HTTP.
 *
 * SEGURIDAD:
 *   - Todas las cadenas pasan por `.trim()` para rechazar payloads de solo espacios.
 *   - `email` se valida con el validador de zod (RFC 5322 básico).
 *   - `full_name` requiere al menos 2 caracteres (nombres reales vs. "a").
 *   - `profession` y `message` son opcionales pero con cap de longitud para
 *     prevenir payloads gigantes que saturen el almacenamiento.
 *   - El campo `status` del PATCH acepta únicamente los 4 valores del enum
 *     `DemoRequestStatus`; cualquier otro valor → 400.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Constantes de validación
// ---------------------------------------------------------------------------

/** Longitud máxima de campos cortos (nombre, profesión). */
const MAX_SHORT_LENGTH = 255;

/** Longitud máxima del campo message (texto libre). */
const MAX_MESSAGE_LENGTH = 2000;

// ---------------------------------------------------------------------------
// Schema de creación (POST /api/demo-requests — público)
// ---------------------------------------------------------------------------

/**
 * Schema zod para el body de `POST /api/demo-requests`.
 * Refleja el contrato `DemoRequestInput` de `@medex/types`.
 */
export const createDemoRequestSchema = z.object({
  /**
   * Email de contacto del solicitante. Requerido.
   * Validado con el validador RFC 5322 de zod (comprueba formato y TLD).
   */
  email: z
    .string({ required_error: "El campo 'email' es obligatorio." })
    .trim()
    .email("El campo 'email' debe ser una dirección de correo electrónico válida.")
    .max(
      MAX_SHORT_LENGTH,
      `El campo 'email' no puede superar ${MAX_SHORT_LENGTH} caracteres.`,
    ),

  /**
   * Nombre completo del solicitante. Requerido.
   * Mínimo 2 chars para evitar iniciales o caracteres sueltos como nombres.
   */
  full_name: z
    .string({ required_error: "El campo 'full_name' es obligatorio." })
    .trim()
    .min(2, "El campo 'full_name' debe tener al menos 2 caracteres.")
    .max(
      MAX_SHORT_LENGTH,
      `El campo 'full_name' no puede superar ${MAX_SHORT_LENGTH} caracteres.`,
    ),

  /**
   * Profesión del solicitante (texto libre, ej. "Enfermero", "Médico"). Opcional.
   * Cap de longitud para prevenir payloads exagerados.
   */
  profession: z
    .string()
    .trim()
    .max(
      MAX_SHORT_LENGTH,
      `El campo 'profession' no puede superar ${MAX_SHORT_LENGTH} caracteres.`,
    )
    .optional(),

  /**
   * Mensaje libre del solicitante (contexto, motivación). Opcional.
   * Cap de 2000 chars, igual que `detail` en complaints y `message` en feedback.
   */
  message: z
    .string()
    .trim()
    .max(
      MAX_MESSAGE_LENGTH,
      `El campo 'message' no puede superar ${MAX_MESSAGE_LENGTH} caracteres.`,
    )
    .optional(),
});

/** Tipo TypeScript inferido del schema de creación de demo request. */
export type CreateDemoRequestDto = z.infer<typeof createDemoRequestSchema>;

// ---------------------------------------------------------------------------
// Schema de actualización de estado (PATCH /api/demo-requests/:id — admin)
// ---------------------------------------------------------------------------

/**
 * Schema zod para el body de `PATCH /api/demo-requests/:id`.
 * Acepta únicamente los 4 valores del enum `DemoRequestStatus` de `@medex/types`.
 * Cualquier otro valor resulta en un 400 con mensaje descriptivo.
 */
export const updateDemoRequestStatusSchema = z.object({
  /**
   * Nuevo estado del lead. Valores permitidos: pendiente | contactado |
   * aprobado | rechazado.
   */
  status: z.enum(["pendiente", "contactado", "aprobado", "rechazado"], {
    errorMap: () => ({
      message:
        "El campo 'status' debe ser 'pendiente', 'contactado', 'aprobado' o 'rechazado'.",
    }),
  }),
});

/** Tipo TypeScript inferido del schema de actualización de estado. */
export type UpdateDemoRequestStatusDto = z.infer<
  typeof updateDemoRequestStatusSchema
>;
