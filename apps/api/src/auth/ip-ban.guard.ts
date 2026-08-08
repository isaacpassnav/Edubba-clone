/**
 * Guard de ban temporal POR IP (anti-scraping de la cuenta demo compartida).
 *
 * COMPLEMENTA a BanGuard (ban por CUENTA): este opera sobre la IP del cliente y
 * NO requiere autenticación, por lo que puede correr como guard global y rechazar
 * a un scraper aunque rote de cuenta. Se registra como APP_GUARD (ver app.module.ts)
 * para que rechace con 403 TODA petición desde una IP baneada, no solo búsquedas.
 *
 * FUENTE DE VERDAD = DB (banned_ips):
 *   El ban se persiste en `banned_ips` (sobrevive cold-starts de Koyeb). Para no
 *   pegarle a la DB en CADA request (la Nano tiene 0.1 vCPU), se cachea el
 *   resultado por IP en memoria con TTL corto (IP_BAN_CACHE_TTL_MS). El caché es
 *   una OPTIMIZACIÓN, no la autoridad: en cold start está vacío → se relee de DB.
 *   La comparación `banned_until > now` se hace en cada request (incluso con caché),
 *   así un ban cacheado deja de aplicar en cuanto vence, sin esperar al TTL.
 *
 * ⚠️ DEPENDE DE `trust proxy`: si req.ip es la IP del edge de Koyeb (trust proxy mal
 *   configurado), banear esa IP afectaría a TODOS los clientes. Por eso el ban solo
 *   se ESCRIBE ante abuso por IP demo (UsersService), y el dueño debe verificar la
 *   IP real con /api/debug/ip antes de confiar en esta capa. Ver env.ts (TRUST_PROXY).
 *
 * SIN IP RESOLVIBLE: si req.ip no está disponible, el guard DEJA PASAR (no rompe el
 *   producto). Las demás capas (throttler, cuota, BanGuard por cuenta) siguen activas.
 *
 * MENSAJE 403 genérico: no revela duración ni motivo (no ayuda al bot a calibrar).
 */

import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import * as Sentry from "@sentry/nestjs";
import { PrismaService } from "../prisma/prisma.service";
import { loadApiEnv } from "../env";
import { parseTrustProxy } from "../common/trust-proxy.util";
import { SKIP_IP_BAN_KEY } from "./skip-ip-ban.decorator";

/** Forma mínima del Request que necesita el guard (evita depender de @types/express). */
interface IpRequest {
  ip?: string;
}

/** Entrada del caché en memoria: ban vigente (o null) y cuándo se cacheó. */
interface CacheEntry {
  /** banned_until de la IP, o null si la IP no tiene ban registrado. */
  bannedUntil: Date | null;
  /** Epoch ms en que se cacheó la entrada (para el TTL). */
  cachedAt: number;
}

/** TTL por defecto del caché si el env no se puede cargar (tests). */
const DEFAULT_CACHE_TTL_MS = 30_000;

@Injectable()
export class IpBanGuard implements CanActivate {
  private readonly logger = new Logger(IpBanGuard.name);

  /**
   * Caché por IP. Map por proceso; se pierde en cold start (la DB es la verdad).
   * No crece sin límite en la práctica: las IPs activas son pocas y las entradas
   * se sobrescriben al expirar el TTL.
   */
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  /**
   * Indica si la defensa por IP está ARMADA (TRUST_PROXY ≠ false).
   *
   * Cuando NO lo está (default conservador en prod), los bans por IP NUNCA se
   * escriben en `banned_ips` (ver UsersService), por lo que consultarla es inútil.
   * En ese estado el guard se salta la query a la DB por completo — evitando gastar
   * conexiones del pool (connection_limit bajo en la Nano de Koyeb) en cada request.
   *
   * @returns true si TRUST_PROXY indica confianza en el proxy (defensa por IP activa)
   */
  private isIpDefenseArmed(): boolean {
    try {
      return parseTrustProxy(loadApiEnv().TRUST_PROXY) !== false;
    } catch {
      return false;
    }
  }

  /**
   * TTL del caché en ms, desde el env (lazy). Cae a un default en tests sin env.
   * @returns TTL en milisegundos
   */
  private getCacheTtlMs(): number {
    try {
      return loadApiEnv().IP_BAN_CACHE_TTL_MS;
    } catch {
      return DEFAULT_CACHE_TTL_MS;
    }
  }

  /**
   * Resuelve el banned_until vigente de una IP, usando caché con TTL y cayendo a DB.
   *
   * @param ip - IP del cliente (req.ip)
   * @returns Date de fin de ban, o null si la IP no está baneada
   */
  private async resolveBannedUntil(ip: string): Promise<Date | null> {
    const now = Date.now();
    const cached = this.cache.get(ip);
    if (cached !== undefined && now - cached.cachedAt < this.getCacheTtlMs()) {
      return cached.bannedUntil;
    }

    // FAIL-OPEN: el ban por IP es una capa best-effort anti-scraping, NO un gate
    // de seguridad crítico. Si la DB no responde (timeout del pool de conexiones,
    // Supabase frío), NO debe tumbar toda la API con un 500 en un guard global.
    // Se registra el fallo y se deja pasar; las demás capas (throttler, cuota,
    // ban por cuenta) siguen protegiendo. NO se cachea el resultado del fallo para
    // reintentar en la próxima request (podría ser un hipo transitorio).
    try {
      const row = await this.prisma.bannedIp.findUnique({
        where: { ip },
        select: { banned_until: true },
      });
      const bannedUntil = row?.banned_until ?? null;
      this.cache.set(ip, { bannedUntil, cachedAt: now });
      return bannedUntil;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`IpBanGuard: no se pudo resolver el ban de IP (fail-open): ${msg}`);
      Sentry.captureException(err, { level: "warning", tags: { guard: "ip-ban" } });
      return null;
    }
  }

  /**
   * Rechaza la petición si la IP de origen tiene un ban temporal vigente.
   *
   * @param context - contexto de ejecución de NestJS
   * @returns `true` si la IP no está baneada (o no se puede resolver)
   * @throws ForbiddenException (403) si banned_until está en el futuro
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Rutas exentas (@SkipIpBan): health checks / liveness que NO deben tocar la DB.
    // Koyeb pinguea /api/health con frecuencia; una query por ping agota el pool.
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_IP_BAN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip === true) return true;

    // Defensa por IP DESARMADA (TRUST_PROXY=false, default en prod): `banned_ips`
    // nunca se escribe → consultarla es inútil. Se salta la DB por completo para no
    // gastar conexiones del pool en cada request. Al ARMARLA, esta capa se reactiva.
    if (!this.isIpDefenseArmed()) return true;

    const req = context.switchToHttp().getRequest<IpRequest>();
    const ip = req.ip;

    // Sin IP resolvible: no romper el producto; otras capas siguen protegiendo.
    if (typeof ip !== "string" || ip.length === 0) return true;

    const bannedUntil = await this.resolveBannedUntil(ip);
    if (bannedUntil !== null && bannedUntil > new Date()) {
      throw new ForbiddenException(
        "Acceso temporalmente bloqueado por actividad inusual. Inténtalo más tarde.",
      );
    }

    return true;
  }
}
