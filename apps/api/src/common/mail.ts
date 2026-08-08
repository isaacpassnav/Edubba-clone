/**
 * Util de notificación por correo al equipo de Edubba (best-effort).
 *
 * Centraliza el envío de avisos operativos (feedback, reclamos, etc.) al buzón
 * del equipo vía la API de Resend, usando `fetch` nativo (sin dependencias).
 *
 * DISEÑO INTENCIONAL — best-effort:
 *   Un fallo del correo (Resend caído, límite de API, red) NUNCA debe romper la
 *   operación que lo dispara (el usuario igual recibe su confirmación y el dato
 *   queda en BD, que es la fuente de verdad). Por eso toda excepción se absorbe
 *   con `logger.warn` y la función nunca lanza.
 *
 * CONFIGURACIÓN (env, todas opcionales):
 *   - RESEND_API_KEY: clave de Resend. Sin ella no se envía nada.
 *   - FEEDBACK_NOTIFY_EMAIL: buzón destino del equipo (ej. el Gmail del dueño).
 *     Es el "inbox" único de avisos internos; el usuario final NUNCA lo ve.
 *   - RESEND_FROM: remitente (marca Edubba). Default en env.ts.
 *   Si falta RESEND_API_KEY o FEEDBACK_NOTIFY_EMAIL, la función retorna sin enviar.
 */

import { Logger } from "@nestjs/common";
import { loadApiEnv } from "../env";

const logger = new Logger("Mail");

/** Contenido de un aviso por correo al equipo. */
export interface AdminNotification {
  /** Asunto del correo. */
  subject: string;
  /** Cuerpo en texto plano. */
  text: string;
  /** Cuerpo en HTML (opcional; si falta, se envía solo texto). */
  html?: string;
}

/**
 * Envía un aviso por correo al buzón del equipo (FEEDBACK_NOTIFY_EMAIL).
 *
 * Best-effort: si la configuración de correo está ausente o el envío falla,
 * la función NO lanza — solo registra y retorna. El caller no debe depender
 * de su resultado para la lógica de negocio.
 *
 * @param notification asunto y cuerpo del aviso
 */
export async function sendAdminNotification(
  notification: AdminNotification,
): Promise<void> {
  // Leemos el entorno en tiempo de ejecución (patrón del proyecto). Si el env
  // global no está completo (ej. vars de Culqi ausentes en dev), no bloqueamos.
  let env: ReturnType<typeof loadApiEnv>;
  try {
    env = loadApiEnv();
  } catch {
    logger.debug("Entorno incompleto; aviso por correo omitido.");
    return;
  }

  const { RESEND_API_KEY, FEEDBACK_NOTIFY_EMAIL, RESEND_FROM } = env;

  if (!RESEND_API_KEY || !FEEDBACK_NOTIFY_EMAIL) {
    logger.debug(
      "RESEND_API_KEY o FEEDBACK_NOTIFY_EMAIL no configurados — aviso por correo omitido.",
    );
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: RESEND_FROM,
        to: [FEEDBACK_NOTIFY_EMAIL],
        subject: notification.subject,
        text: notification.text,
        ...(notification.html ? { html: notification.html } : {}),
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "(sin cuerpo)");
      logger.warn(`Resend respondió ${response.status} al enviar aviso: ${body}`);
    } else {
      logger.log(`Aviso "${notification.subject}" enviado a ${FEEDBACK_NOTIFY_EMAIL}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error desconocido en fetch";
    logger.warn(`Error enviando aviso por correo (best-effort, ignorado): ${msg}`);
  }
}

/**
 * Escapa caracteres especiales HTML para prevenir inyección en el cuerpo del correo.
 *
 * @param str texto a escapar
 * @returns texto con &, <, >, " y ' escapados
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
