/**
 * DTO de validación para POST /api/complaints (Libro de Reclamaciones Virtual).
 *
 * Usa zod para validación en tiempo de ejecución. Se prefiere zod sobre
 * class-validator porque el proyecto ya enfrenta el gotcha de class-validator
 * con `emitDecoratorMetadata` y el patrón zod+BadRequestException es más
 * explícito y componible con TypeScript estricto.
 *
 * SEGURIDAD:
 *   - Todas las cadenas pasan por `.trim()` para evitar payloads con solo espacios.
 *   - `document_number` acepta solo dígitos y letras (anti-injection en un campo
 *     de documento de identidad que podría usarse en queries downstream).
 *   - `claimed_amount_cents` es `Int ≥ 0` o `null`. El tipo TS es `number | null`
 *     pero se valida que sea entero y no negativo antes de persistir.
 *   - Los campos `detail` y `consumer_request` tienen límite de 2000 caracteres
 *     para prevenir payloads gigantes que saturen el almacenamiento.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Constantes de validación
// ---------------------------------------------------------------------------

/** Longitud máxima del campo detail y consumer_request (caracteres). */
const MAX_TEXT_LENGTH = 2000;

/** Longitud máxima de campos cortos de texto (nombre, dirección, teléfono). */
const MAX_SHORT_TEXT_LENGTH = 255;

/** Longitud máxima del campo service_description. */
const MAX_SERVICE_DESC_LENGTH = 500;

// ---------------------------------------------------------------------------
// Schema zod
// ---------------------------------------------------------------------------

/**
 * Schema de validación para el body de POST /api/complaints.
 * Refleja el contrato `CreateComplaintRequest` de `@medex/types`.
 */
export const createComplaintSchema = z.object({
  /** Tipo de registro: RECLAMO (disconformidad con servicio) o QUEJA (atención). */
  type: z.enum(["RECLAMO", "QUEJA"], {
    errorMap: () => ({
      message: "El campo 'type' debe ser 'RECLAMO' o 'QUEJA'.",
    }),
  }),

  /** Nombre completo del consumidor (no vacío, máx. 255 chars). */
  full_name: z
    .string({ required_error: "El campo 'full_name' es obligatorio." })
    .trim()
    .min(2, "El campo 'full_name' debe tener al menos 2 caracteres.")
    .max(MAX_SHORT_TEXT_LENGTH, `El campo 'full_name' no puede superar ${MAX_SHORT_TEXT_LENGTH} caracteres.`),

  /** Tipo de documento de identidad (DNI o CE). */
  document_type: z.enum(["DNI", "CE"], {
    errorMap: () => ({
      message: "El campo 'document_type' debe ser 'DNI' o 'CE'.",
    }),
  }),

  /**
   * Número de documento: solo dígitos y letras (sin espacios ni símbolos).
   * Previene inyección y garantiza que el campo tiene formato de documento válido.
   */
  document_number: z
    .string({ required_error: "El campo 'document_number' es obligatorio." })
    .trim()
    .min(6, "El número de documento debe tener al menos 6 caracteres.")
    .max(20, "El número de documento no puede superar 20 caracteres.")
    .regex(
      /^[A-Za-z0-9]+$/,
      "El número de documento solo puede contener letras y dígitos (sin espacios ni símbolos).",
    ),

  /** Domicilio del consumidor. */
  address: z
    .string({ required_error: "El campo 'address' es obligatorio." })
    .trim()
    .min(5, "El campo 'address' debe tener al menos 5 caracteres.")
    .max(MAX_SHORT_TEXT_LENGTH, `El campo 'address' no puede superar ${MAX_SHORT_TEXT_LENGTH} caracteres.`),

  /** Teléfono de contacto (dígitos, +, espacios, guiones). */
  phone: z
    .string({ required_error: "El campo 'phone' es obligatorio." })
    .trim()
    .min(6, "El campo 'phone' debe tener al menos 6 caracteres.")
    .max(20, "El campo 'phone' no puede superar 20 caracteres.")
    .regex(
      /^[0-9+\-\s()]+$/,
      "El campo 'phone' solo puede contener dígitos, +, -, espacios y paréntesis.",
    ),

  /** Correo electrónico de contacto. */
  email: z
    .string({ required_error: "El campo 'email' es obligatorio." })
    .trim()
    .email("El campo 'email' debe ser una dirección de correo electrónico válida.")
    .max(255, "El campo 'email' no puede superar 255 caracteres."),

  /** Identificación del bien o servicio contratado. */
  service_description: z
    .string({ required_error: "El campo 'service_description' es obligatorio." })
    .trim()
    .min(5, "El campo 'service_description' debe tener al menos 5 caracteres.")
    .max(
      MAX_SERVICE_DESC_LENGTH,
      `El campo 'service_description' no puede superar ${MAX_SERVICE_DESC_LENGTH} caracteres.`,
    ),

  /**
   * Monto reclamado en céntimos PEN (entero ≥ 0) o null si no aplica.
   * INT: se rechaza cualquier valor con decimales (0.5 → error) para mantener
   * la invariante de que el almacenamiento siempre es un entero de céntimos.
   */
  claimed_amount_cents: z
    .number()
    .int("El campo 'claimed_amount_cents' debe ser un número entero (céntimos).")
    .min(0, "El campo 'claimed_amount_cents' no puede ser negativo.")
    .nullable()
    .default(null),

  /** Detalle del reclamo o queja (libre, máx. 2000 chars). */
  detail: z
    .string({ required_error: "El campo 'detail' es obligatorio." })
    .trim()
    .min(10, "El campo 'detail' debe tener al menos 10 caracteres.")
    .max(MAX_TEXT_LENGTH, `El campo 'detail' no puede superar ${MAX_TEXT_LENGTH} caracteres.`),

  /** Pedido concreto del consumidor (libre, máx. 2000 chars). */
  consumer_request: z
    .string({ required_error: "El campo 'consumer_request' es obligatorio." })
    .trim()
    .min(5, "El campo 'consumer_request' debe tener al menos 5 caracteres.")
    .max(
      MAX_TEXT_LENGTH,
      `El campo 'consumer_request' no puede superar ${MAX_TEXT_LENGTH} caracteres.`,
    ),
});

/** Tipo inferido del schema de creación de reclamo. */
export type CreateComplaintDto = z.infer<typeof createComplaintSchema>;
