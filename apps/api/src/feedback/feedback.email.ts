/**
 * Notificación por correo de nuevo feedback (best-effort).
 *
 * DISEÑO INTENCIONAL — por qué es best-effort:
 *   Un fallo del servicio de correo (Resend caído, límite de API, red) NO debe
 *   impedir que el usuario reciba su 201 de confirmación. La persistencia en BD
 *   es la fuente de verdad; el correo es una comodidad operativa para el equipo.
 *
 * CONFIGURACIÓN:
 *   Si RESEND_API_KEY o FEEDBACK_NOTIFY_EMAIL no están definidos en el entorno,
 *   la función retorna inmediatamente sin enviar nada (solo logger.debug).
 *   Esto permite arrancar el servidor en desarrollo sin configurar Resend.
 *
 * IMPLEMENTACIÓN:
 *   Usa fetch nativo de Node.js 18+ (sin librerías adicionales) para POST a la
 *   API de Resend. El cuerpo incluye type, rating, message, route, email del
 *   autor y fecha de envío en texto plano y HTML básico.
 */

import { escapeHtml, sendAdminNotification } from "../common/mail";

/**
 * Parámetros de entrada para la función de notificación.
 */
interface NotifyFeedbackInput {
  /** Tipo de feedback: bug, sugerencia o rating. */
  type: "bug" | "sugerencia" | "rating";
  /** Valoración 1-5 (solo presente en type=rating). */
  rating: number | null | undefined;
  /** Texto del usuario. */
  message: string | null | undefined;
  /** Ruta de origen del feedback. */
  route: string | null | undefined;
  /** Email del autor (cacheado del JWT). */
  authorEmail: string | null | undefined;
  /** Fecha de creación del registro. */
  createdAt: string;
}

/**
 * Envía una notificación por correo al equipo de Edubba cuando se recibe
 * un nuevo feedback de un usuario.
 *
 * Es completamente best-effort: cualquier fallo (de red, de configuración,
 * de la API de Resend) se absorbe con un logger.warn y no propaga el error
 * al caller. El POST /api/feedback siempre devuelve 201 independientemente
 * del resultado de este envío.
 *
 * @param input datos del feedback a notificar
 */
export async function notifyNewFeedback(
  input: NotifyFeedbackInput,
): Promise<void> {
  const { type, rating, message, route, authorEmail, createdAt } = input;

  // Construimos el cuerpo del correo en texto plano y HTML básico.
  const subject = `[Edubba] Nuevo feedback: ${type}`;

  const textLines = [
    `Nuevo feedback recibido en Edubba`,
    ``,
    `Tipo:    ${type}`,
    rating != null ? `Rating:  ${rating}/5` : null,
    message ? `Mensaje: ${message}` : null,
    route ? `Ruta:    ${route}` : null,
    authorEmail ? `Usuario: ${authorEmail}` : null,
    `Fecha:   ${createdAt}`,
  ].filter((l): l is string => l !== null);

  const text = textLines.join("\n");

  const htmlLines = [
    `<p><strong>Nuevo feedback recibido en Edubba</strong></p>`,
    `<table cellpadding="4" style="border-collapse:collapse">`,
    `  <tr><td><strong>Tipo</strong></td><td>${type}</td></tr>`,
    rating != null
      ? `  <tr><td><strong>Rating</strong></td><td>${rating}/5</td></tr>`
      : null,
    message
      ? `  <tr><td><strong>Mensaje</strong></td><td>${escapeHtml(message)}</td></tr>`
      : null,
    route
      ? `  <tr><td><strong>Ruta</strong></td><td>${escapeHtml(route)}</td></tr>`
      : null,
    authorEmail
      ? `  <tr><td><strong>Usuario</strong></td><td>${escapeHtml(authorEmail)}</td></tr>`
      : null,
    `  <tr><td><strong>Fecha</strong></td><td>${createdAt}</td></tr>`,
    `</table>`,
  ].filter((l): l is string => l !== null);

  const html = htmlLines.join("\n");

  // Delegamos el envío real (y el gating por env) al util compartido best-effort.
  await sendAdminNotification({ subject, text, html });
}
