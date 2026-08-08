import { Controller, Get, NotFoundException, Req } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { AppService, type HealthStatus } from "./app.service";
import { SkipIpBan } from "./auth/skip-ip-ban.decorator";
import { loadApiEnv } from "./env";

/**
 * Forma mínima del Request de Express usada por el endpoint de diagnóstico.
 * Se declara local para no depender de @types/express directamente (CLAUDE.md:
 * TypeScript estricto, sin `any`).
 */
interface IpDebugRequest {
  /** IP resuelta por Express según `trust proxy`. */
  ip?: string;
  /** IPs encadenadas que Express considera (depende de trust proxy). */
  ips?: string[];
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

/**
 * Respuesta del endpoint temporal de verificación de IP real tras el proxy.
 * NO incluye secretos ni PII: solo metadatos de red necesarios para calibrar
 * TRUST_PROXY en producción.
 */
interface IpDebugResponse {
  /** IP que la app usaría para rate-limit/ban (req.ip, ya con trust proxy aplicado). */
  resolved_ip: string | null;
  /** Cadena de IPs que Express deriva de X-Forwarded-For (según trust proxy). */
  resolved_ips: string[];
  /** Valor crudo del header X-Forwarded-For (lista cliente→proxies). */
  x_forwarded_for: string | null;
  /** Valor crudo del header X-Real-IP (si algún proxy lo añade). */
  x_real_ip: string | null;
  /** Header CF-Connecting-IP (Cloudflare, que Koyeb usa en el borde). */
  cf_connecting_ip: string | null;
  /** IP del socket TCP (el proxy inmediato si no se confía en él). */
  remote_address: string | null;
  /** Valor crudo de la env TRUST_PROXY con el que arrancó la app. */
  trust_proxy_env: string;
}

@ApiTags("health")
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  /**
   * Health check / liveness del servicio.
   *
   * DEBE ser barato y NO tocar la base de datos: Koyeb lo pinguea con frecuencia
   * para el liveness. Por eso se exime de los guards anti-abuso globales:
   *   - `@SkipIpBan()`  → el IpBanGuard no consulta `banned_ips` (evita agotar el
   *     pool de conexiones, connection_limit bajo en la Nano).
   *   - `@SkipThrottle()` → no cuenta contra las ventanas de rate limit (un ping
   *     de liveness no debe consumir cupo ni recibir 429).
   */
  @Get("health")
  @SkipIpBan()
  @SkipThrottle()
  @ApiOperation({ summary: "Estado de salud del servicio Edubba API" })
  getHealth(): HealthStatus {
    return this.appService.getHealth();
  }

  /**
   * Endpoint TEMPORAL de diagnóstico de IP real tras el proxy de Koyeb.
   *
   * PROPÓSITO: permitir al dueño VERIFICAR en producción qué IP ve la app
   * (`req.ip`), comparándola con X-Forwarded-For / X-Real-IP / CF-Connecting-IP /
   * la IP del socket, para calibrar TRUST_PROXY ANTES de confiar en la defensa
   * por IP (cuota demo por IP y ban de IP). Procedimiento sugerido:
   *   1) Poner IP_DEBUG_ENABLED=true y desplegar.
   *   2) Llamar GET /api/debug/ip desde una IP conocida (p. ej. el móvil con datos).
   *   3) Si `resolved_ip` NO coincide con la IP pública real → ajustar TRUST_PROXY
   *      (probar "1", luego "2"...) hasta que `resolved_ip` sea la del cliente.
   *   4) Volver a poner IP_DEBUG_ENABLED=false (el endpoint vuelve a 404).
   *
   * SEGURIDAD (deny-by-default): si IP_DEBUG_ENABLED no es "true" responde 404,
   * sin revelar que el endpoint existe. No expone secretos ni PII (solo metadatos
   * de red). El throttler global sigue aplicando.
   *
   * @param req - Request de Express (inyectado por @Req)
   * @returns metadatos de red para calibrar TRUST_PROXY
   * @throws NotFoundException si IP_DEBUG_ENABLED no está activado
   */
  @Get("debug/ip")
  @ApiOperation({
    summary:
      "TEMPORAL: muestra la IP que ve la app vs. headers de proxy para calibrar TRUST_PROXY. Requiere IP_DEBUG_ENABLED=true.",
  })
  getIpDebug(@Req() req: IpDebugRequest): IpDebugResponse {
    const env = loadApiEnv();
    if (env.IP_DEBUG_ENABLED.trim().toLowerCase() !== "true") {
      // Deny-by-default: no revelar la existencia del endpoint si está apagado.
      throw new NotFoundException();
    }

    /**
     * Lee un header que puede llegar como string o string[] y lo normaliza a
     * un único string (toma el primer valor si es array).
     */
    const header = (name: string): string | null => {
      const raw = req.headers[name];
      const value = Array.isArray(raw) ? raw[0] : raw;
      return value ?? null;
    };

    return {
      resolved_ip: req.ip ?? null,
      resolved_ips: Array.isArray(req.ips) ? req.ips : [],
      x_forwarded_for: header("x-forwarded-for"),
      x_real_ip: header("x-real-ip"),
      cf_connecting_ip: header("cf-connecting-ip"),
      remote_address: req.socket?.remoteAddress ?? null,
      trust_proxy_env: env.TRUST_PROXY,
    };
  }
}
