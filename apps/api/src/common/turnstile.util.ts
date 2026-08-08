/**
 * Verificación server-side de tokens de Cloudflare Turnstile (siteverify).
 *
 * El frontend obtiene un token resolviendo el widget de Turnstile y lo envía al
 * backend. ESTE módulo lo valida contra el endpoint siteverify de Cloudflare con
 * la SECRET key (nunca expuesta al cliente). Solo un token válido y no reusado
 * autoriza la acción protegida (aquí: renovar la cuota de búsqueda).
 *
 * SEGURIDAD:
 *   - La secret key vive solo en el backend (env TURNSTILE_SECRET_KEY).
 *   - Se pasa la IP del cliente (remoteip) cuando está disponible, para que
 *     Cloudflare pueda correlacionar el desafío con el origen.
 *   - Los tokens de Turnstile son de un solo uso y caducan (~5 min): Cloudflare
 *     rechaza un token ya canjeado, evitando replay.
 */

/**
 * Resultado normalizado de una verificación de Turnstile.
 */
export interface TurnstileVerifyResult {
  /** `true` si Cloudflare confirmó el token como válido. */
  success: boolean;
  /**
   * Códigos de error devueltos por Cloudflare (ej. "invalid-input-response",
   * "timeout-or-duplicate"). Vacío si success=true. Útil para logging sin PII.
   */
  errorCodes: string[];
}

/**
 * Forma cruda de la respuesta del endpoint siteverify de Cloudflare.
 * Solo se tipan los campos que se usan.
 */
interface SiteverifyResponse {
  success: boolean;
  "error-codes"?: string[];
}

/** Timeout de la llamada a siteverify (ms). Evita colgar el request si Cloudflare no responde. */
const VERIFY_TIMEOUT_MS = 5_000;

/**
 * Verifica un token de Turnstile contra el endpoint siteverify de Cloudflare.
 *
 * Manejo de errores explícito: cualquier fallo de red, timeout o respuesta no-OK
 * se traduce a `{ success: false, errorCodes: [...] }` — NUNCA lanza, para que el
 * llamador (endpoint de renovación) responda de forma controlada y no abra un
 * bypass por excepción no capturada.
 *
 * @param secret    secret key de Turnstile (env TURNSTILE_SECRET_KEY)
 * @param token     token enviado por el cliente (cf-turnstile-response)
 * @param verifyUrl endpoint siteverify (env TURNSTILE_VERIFY_URL)
 * @param remoteIp  IP del cliente (opcional; mejora la correlación en Cloudflare)
 * @returns resultado normalizado con `success` y `errorCodes`
 */
export async function verifyTurnstileToken(
  secret: string,
  token: string,
  verifyUrl: string,
  remoteIp?: string,
): Promise<TurnstileVerifyResult> {
  // Token vacío: se rechaza sin gastar una llamada de red.
  if (typeof token !== "string" || token.trim().length === 0) {
    return { success: false, errorCodes: ["missing-input-response"] };
  }

  const body = new URLSearchParams();
  body.set("secret", secret);
  body.set("response", token);
  if (remoteIp !== undefined && remoteIp.length > 0) {
    body.set("remoteip", remoteIp);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);

  try {
    const response = await fetch(verifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { success: false, errorCodes: [`http-${response.status}`] };
    }

    const data = (await response.json()) as SiteverifyResponse;
    return {
      success: data.success === true,
      errorCodes: Array.isArray(data["error-codes"]) ? data["error-codes"] : [],
    };
  } catch (err) {
    // Timeout (AbortError) o error de red: se trata como verificación fallida.
    const code = err instanceof Error && err.name === "AbortError" ? "timeout" : "network-error";
    return { success: false, errorCodes: [code] };
  } finally {
    clearTimeout(timer);
  }
}
