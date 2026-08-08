/**
 * Guard de rate limiting keyed por usuario (extensión de ThrottlerGuard).
 *
 * PROBLEMA QUE RESUELVE:
 *   El ThrottlerGuard estándar usa la IP como tracker. En consultorios o
 *   instituciones médicas donde múltiples profesionales comparten salida NAT
 *   (misma IP pública), un solo usuario abusivo agota el límite de todos.
 *   Con este guard el contador es POR CUENTA, no por IP compartida.
 *
 * ORDEN DE PRIORIDAD DEL TRACKER:
 *   1. req.medexUser.id — establecido por SupabaseAuthGuard cuando el guard
 *      corre después de la autenticación (caso más común en endpoints protegidos).
 *   2. `sub` del JWT sin verificar — cuando el guard corre antes de auth
 *      (por ejemplo, como APP_GUARD global), el token no ha sido verificado aún.
 *      Decodificamos el payload base64url para extraer `sub` y usarlo como clave.
 *      La firma NO se verifica; es seguro para rate limiting (no para auth).
 *   3. IP del cliente — fallback para rutas públicas, tokens ausentes o malformados.
 *
 * SEGURIDAD DEL DECODE SIN VERIFICACIÓN:
 *   Si un actor falsifica el JWT con un `sub` arbitrario, se throttlea bajo
 *   esa clave falsa — él mismo queda limitado, sin beneficio explotable.
 *   La IP global (ventana global del ThrottlerModule) sigue protegiendo.
 *   SupabaseAuthGuard rechaza el token inválido con 401 antes de llegar a
 *   la lógica de negocio.
 *
 * MENSAJE 429:
 *   Se sobrescribe `throwThrottlingException` para devolver un mensaje en
 *   español genérico que no revela cuál ventana (burst/minute/hour) se agotó,
 *   ni la duración exacta del bloqueo. Evita que un bot calibre su backoff.
 *
 * NOTA DE FASE 2 — REDIS:
 *   El storage actual es in-memory (por proceso). En múltiples pods (Koyeb
 *   escalado horizontal) las ventanas no se sincronizan. Migrar a
 *   `@nestjs-throttler-storage-redis` con Upstash Redis (serverless) para
 *   ventanas globales y persistentes que sobrevivan cold-starts.
 *   El cambio se reduce a un provider en AppModule; esta lógica no cambia.
 *
 * KEYING DEMO POR IP (anti-scraping de la cuenta demo compartida):
 *   Para usuarios cuyo email está en DEMO_EMAILS, el tracker incluye la IP
 *   (`uid:{id}:ip:{ip}`), de modo que las ventanas burst/min/hora se cuentan por
 *   (cuenta demo + IP): 10 personas en 10 IPs no comparten límite y un scraper en
 *   una IP se topa solo. Para cuentas normales se mantiene el keying por cuenta.
 *
 * NOTA SOBRE TRUST PROXY:
 *   El fallback a IP y el sufijo demo-por-IP usan req.ip, que ahora se resuelve
 *   según `app.set('trust proxy', ...)` configurado en main.ts vía TRUST_PROXY.
 *   ⚠️ Si TRUST_PROXY no refleja la topología real de Koyeb, req.ip puede ser la IP
 *   del edge (mismo bucket para todos) o spoofeable. El dueño debe confirmar el
 *   valor con GET /api/debug/ip antes de confiar en la defensa por IP (ver env.ts).
 */

import { ExecutionContext, Injectable } from "@nestjs/common";
import { ThrottlerException, ThrottlerGuard } from "@nestjs/throttler";
import type { ThrottlerLimitDetail } from "@nestjs/throttler";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { loadApiEnv } from "../env";
import { parseTrustProxy } from "./trust-proxy.util";
import { parseDemoEmailSet } from "../users/users.service";

/**
 * Caché lazy del Set de emails demo (normalizado). Se carga del env la primera
 * vez. En tests sin env real, cae a un Set vacío (ningún email es demo).
 */
let _cachedDemoEmails: Set<string> | null = null;

/**
 * Devuelve el Set de emails demo, cargándolo del env la primera vez.
 * @returns Set de emails demo normalizados (lowercase/trim)
 */
function getDemoEmailSet(): Set<string> {
  if (_cachedDemoEmails !== null) return _cachedDemoEmails;
  try {
    _cachedDemoEmails = parseDemoEmailSet(loadApiEnv().DEMO_EMAILS);
  } catch {
    _cachedDemoEmails = new Set<string>();
  }
  return _cachedDemoEmails;
}

/**
 * Indica si la defensa por IP está armada (TRUST_PROXY ≠ false). Cuando NO lo está,
 * req.ip es el edge de Koyeb compartido → no se keyea por IP (se evita agrupar a
 * todos los demo bajo una sola IP). Ver isIpDefenseArmed en users.service.
 * @returns true si TRUST_PROXY indica confianza en el proxy
 */
function isIpDefenseArmed(): boolean {
  try {
    return parseTrustProxy(loadApiEnv().TRUST_PROXY) !== false;
  } catch {
    return false;
  }
}

@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  /**
   * Construye el sufijo de IP para el tracker SOLO si el email es de una cuenta
   * demo (compartida). Para cuentas demo, las ventanas de throttle se cuentan por
   * (cuenta demo + IP) → un scraper en una IP se topa sin afectar a los demás.
   * Para cuentas normales devuelve "" (se mantiene el keying por cuenta).
   *
   * @param emailRaw - email del usuario (de medexUser o del JWT sin verificar)
   * @param req - request de Express (para leer req.ip)
   * @returns ":ip:{ip}" si es demo con IP resolvible; "" en otro caso
   */
  private demoIpSuffix(
    emailRaw: string | undefined,
    req: Record<string, unknown>,
  ): string {
    if (typeof emailRaw !== "string" || emailRaw.length === 0) return "";
    if (!isIpDefenseArmed()) return "";
    const normalized = emailRaw.trim().toLowerCase();
    if (!getDemoEmailSet().has(normalized)) return "";
    const ip = req["ip"];
    if (typeof ip !== "string" || ip.length === 0) return "";
    return `:ip:${ip}`;
  }
  /**
   * Devuelve la clave de tracker para los contadores de throttle.
   *
   * Diseñado para ser llamado tanto cuando el guard corre antes de auth
   * (APP_GUARD global) como cuando corre después (local guard).
   *
   * @param req - objeto Request de Express (tipado genérico por la superclase)
   * @returns clave de tracker con prefijo `uid:` para usuarios o IP para anónimos
   */
  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    // ── Prioridad 1: usuario ya autenticado ────────────────────────────────
    // SupabaseAuthGuard establece req.medexUser con los claims verificados.
    // Si ya está disponible, usamos el ID de cuenta directamente (cero overhead).
    const medexUser = req["medexUser"] as MedexAuthClaims | undefined;
    if (medexUser?.id !== undefined && medexUser.id.length > 0) {
      // Cuentas demo: keying por (cuenta + IP); resto: por cuenta.
      return `uid:${medexUser.id}${this.demoIpSuffix(medexUser.email, req)}`;
    }

    // ── Prioridad 2: sub del JWT sin verificar (guard global pre-auth) ─────
    // Cuando el guard global corre antes de SupabaseAuthGuard, medexUser aún
    // no está disponible. Extraemos el `sub` del payload base64url sin verificar
    // la firma — solo para obtener un tracker estable.
    // SOLO para rate limiting; la firma la verifica SupabaseAuthGuard.
    const headers = req["headers"] as
      | Record<string, string | string[] | undefined>
      | undefined;
    const rawAuth = headers?.["authorization"];
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7);
      try {
        const parts = token.split(".");
        // Un JWT válido tiene exactamente 3 partes separadas por puntos.
        // Accedemos a la segunda (índice 1) como payload base64url.
        const payloadPart = parts[1];
        if (parts.length === 3 && payloadPart !== undefined) {
          const payloadJson = Buffer.from(payloadPart, "base64url").toString("utf8");
          const payload = JSON.parse(payloadJson) as Record<string, unknown>;
          const sub = payload["sub"];
          if (typeof sub === "string" && sub.length > 0) {
            // El email del JWT (sin verificar) basta para keyear demo por IP:
            // si fuera falsificado, el atacante solo se limita a sí mismo.
            const email = payload["email"];
            const suffix = this.demoIpSuffix(
              typeof email === "string" ? email : undefined,
              req,
            );
            return `uid:${sub}${suffix}`;
          }
        }
      } catch {
        // Token malformado: caer a IP sin loguear (evita ruido excesivo).
      }
    }

    // ── Prioridad 3: IP del cliente (fallback) ─────────────────────────────
    // Para rutas públicas, tokens ausentes o payloads sin `sub`.
    // LIMITACIÓN: req.ip puede ser la IP del edge de Koyeb si trust proxy
    // no está configurado. Ver nota en el encabezado del archivo.
    const ip = req["ip"] as string | undefined;
    return ip ?? "unknown";
  }

  /**
   * Lanza la excepción 429 con mensaje genérico en español.
   *
   * No revela qué ventana se agotó (burst/minute/hora) ni la duración
   * del bloqueo para no ayudar a un bot a calibrar su backoff.
   * El AllExceptionsFilter propaga el body de ThrottlerException (HttpException)
   * sin modificarlo, por lo que el mensaje llega directamente al cliente.
   *
   * @param _context - contexto de ejecución (no se usa; solo firma requerida)
   * @param _throttlerLimitDetail - detalle interno del límite (solo para log si se añade)
   */
  protected override async throwThrottlingException(
    _context: ExecutionContext,
    _throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw new ThrottlerException(
      "Demasiadas solicitudes. Espera un momento antes de continuar.",
    );
  }
}
