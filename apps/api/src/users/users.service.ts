/**
 * Servicio de usuarios: provisioning y cuota de búsquedas.
 *
 * Responsabilidades:
 * 1. `ensureUser` — crea o sincroniza la fila del usuario en `users` usando el
 *    id proveniente de Supabase Auth (auth.uid). Primera vez: INSERT; siguientes:
 *    UPDATE de email/full_name si cambiaron.
 *    TRIAL LÓGICA: al crear una cuenta nueva, comprueba `trial_redemptions` para
 *    decidir si el email tiene derecho a trial (solo una vez por email, para siempre).
 * 2. `tryConsumeSearch` — incrementa la cuota de forma ATÓMICA (sin TOCTOU).
 *    TODOS los planes tienen un techo diario configurable. Cuentas demo (DEMO_EMAILS)
 *    reciben un tope independiente del plan (DEMO_SEARCH_DAILY_LIMIT). El límite se
 *    resuelve con `resolveSearchLimit` y se pasa al UPDATE atómico (ON CONFLICT + WHERE).
 * 3. `getUsageToday` / `buildUsageResponse` — lectura del contador (para /api/me).
 * 4. `incrementUsage` — incremento best-effort (mantenido para compatibilidad interna).
 *
 * Decisiones de diseño:
 * - El upsert de usuario usa Prisma `update` + `create` (upsert nativo) para atomicidad.
 * - `day` se normaliza a medianoche UTC para que el índice UNIQUE sea efectivo.
 * - `tryConsumeSearch` usa $queryRaw con parámetros posicionales para
 *   evitar SQL injection; los valores son tipados y nunca provienen del cliente.
 * - Trial anti-abuso: al crear usuario, la verificación + INSERT en `trial_redemptions`
 *   se hacen en una transacción Prisma para garantizar atomicidad. Si dos requests
 *   concurrentes intentan crear el mismo usuario, el UNIQUE en `trial_redemptions.email_normalized`
 *   hace que uno falle → el ganador obtiene el trial; el otro crea sin trial.
 *   DECISIÓN DE "EXPIRADO POR SENTINEL": cuando el email YA está en trial_redemptions
 *   (ya usó su trial), el usuario se crea con `plan='trial'` y `trial_ends_at` igual
 *   a epoch (1970-01-01). Esto simplifica el gating: `effectivePlan` ve trial_ends_at
 *   en el pasado → plan efectivo = 'trial' → solo core + cuota. No se usa null porque
 *   null significaría "nunca tuvo trial" (ambiguo); el sentinel fecha-pasada es explícito.
 * - DECISIÓN TRIAL ACTIVO: recibe TRIAL_ACTIVE_DAILY_LIMIT (default 1000 = igual que
 *   ilimitado). El trial simula acceso total; el techo solo frena scraping automatizado
 *   (ningún evaluador legítimo llega a 1000 queries en una jornada).
 * - CUENTAS DEMO: emails en DEMO_EMAILS tienen prioridad absoluta sobre el plan.
 *   Son cuentas compartidas públicamente y deben impedirse de enumerar el catálogo.
 */

import * as Sentry from "@sentry/nestjs";
import { Injectable, Logger } from "@nestjs/common";
import { Profession, UserRole, type Plan, type User } from "@prisma/client";
import { effectivePlan, isTrialActive } from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import { loadApiEnv, type ApiEnv } from "../env";
import { parseTrustProxy } from "../common/trust-proxy.util";
import { verifyTurnstileToken } from "../common/turnstile.util";
import type { MedexAuthClaims } from "../auth/jwt.util";

/**
 * Indica si la defensa POR IP está ARMADA (cuota demo por IP + ban de IP).
 *
 * SEGURIDAD (anti-footgun): con TRUST_PROXY=false (default conservador), `req.ip`
 * es la IP del edge de Koyeb COMPARTIDA por todos los clientes. Si activáramos la
 * cuota/ban por IP en ese estado, todos los usuarios demo caerían bajo la misma IP
 * del edge y un ban la bloquearía a TODOS (auto-DoS). Por eso la defensa por IP solo
 * se ACTIVA cuando el dueño ha configurado TRUST_PROXY (≠ false) — lo que hace SOLO
 * tras verificar la IP real con GET /api/debug/ip. Mientras tanto, las cuentas demo
 * usan la cuota por cuenta (comportamiento actual, seguro y sin cambios).
 *
 * @returns true si TRUST_PROXY indica confianza en el proxy (req.ip es el cliente real)
 */
function isIpDefenseArmed(): boolean {
  try {
    return parseTrustProxy(loadApiEnv().TRUST_PROXY) !== false;
  } catch {
    return false;
  }
}

// ── Configuración de límites de búsqueda ─────────────────────────────────────────

/**
 * Subconjunto de ApiEnv con los parámetros de cuota diaria.
 * Se pasa explícitamente a `resolveSearchLimit` para facilitar los tests
 * (sin necesitar un env real).
 */
export interface SearchLimitConfig {
  readonly DEMO_EMAILS: string;
  readonly DEMO_SEARCH_DAILY_LIMIT: number;
  readonly TRIAL_ACTIVE_DAILY_LIMIT: number;
  readonly TRIAL_EXPIRED_DAILY_LIMIT: number;
  readonly ESTUDIANTE_DAILY_LIMIT: number;
  readonly PROFESIONAL_DAILY_LIMIT: number;
  readonly ILIMITADO_DAILY_LIMIT: number;
}

/**
 * Configuración del ban temporal por abuso de cuota (anti-scraping).
 * Exportada para usarla en tests sin necesidad de un env real.
 */
export interface BanConfig {
  /** Intentos sobre el límite diario antes de activar el ban POR CUENTA. Default 30. */
  readonly ABUSE_BAN_THRESHOLD: number;
  /** Duración del ban por cuenta en horas. Default 2. */
  readonly ABUSE_BAN_HOURS: number;
  /** Intentos sobre el cap POR IP (demo) para EMITIR ADVERTENCIA (sin banear). Default 10. */
  readonly ABUSE_IP_WARN_THRESHOLD: number;
  /** Intentos sobre el cap POR IP (demo) para BANEAR la IP (banned_ips). Default 30. */
  readonly ABUSE_IP_BAN_THRESHOLD: number;
  /** Duración del ban de IP en horas. Default 6. */
  readonly ABUSE_IP_BAN_HOURS: number;
}

/** Valores por defecto de BanConfig (espejo de los defaults del schema zod). */
const DEFAULT_BAN_CONFIG: BanConfig = {
  ABUSE_BAN_THRESHOLD: 30,
  ABUSE_BAN_HOURS: 2,
  ABUSE_IP_WARN_THRESHOLD: 10,
  ABUSE_IP_BAN_THRESHOLD: 30,
  ABUSE_IP_BAN_HOURS: 6,
};

/**
 * Configuración del "CAPTCHA step-up" (renovación de cuota con Turnstile).
 * Exportada para tests sin necesidad de un env real.
 */
export interface CaptchaConfig {
  /** Secret key de Turnstile. `undefined` → step-up no configurado (endpoint 503). */
  readonly TURNSTILE_SECRET_KEY: string | undefined;
  /** Endpoint siteverify de Cloudflare. */
  readonly TURNSTILE_VERIFY_URL: string;
  /** Máximo de renovaciones por CAPTCHA en un día. Default 5. */
  readonly CAPTCHA_RENEWAL_MAX: number;
}

/** Valores por defecto de CaptchaConfig (espejo de los defaults del schema zod). */
const DEFAULT_CAPTCHA_CONFIG: CaptchaConfig = {
  TURNSTILE_SECRET_KEY: undefined,
  TURNSTILE_VERIFY_URL:
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  CAPTCHA_RENEWAL_MAX: 5,
};

/** Caché de módulo para la config de CAPTCHA. Mismo patrón que _cachedLimitConfig. */
let _cachedCaptchaConfig: CaptchaConfig | null = null;

/**
 * Devuelve la configuración de CAPTCHA, cargándola del env la primera vez.
 * En tests sin env real, cae al DEFAULT_CAPTCHA_CONFIG.
 */
function getCaptchaConfig(): CaptchaConfig {
  if (_cachedCaptchaConfig !== null) return _cachedCaptchaConfig;
  try {
    const env = loadApiEnv();
    _cachedCaptchaConfig = {
      TURNSTILE_SECRET_KEY: env.TURNSTILE_SECRET_KEY,
      TURNSTILE_VERIFY_URL: env.TURNSTILE_VERIFY_URL,
      CAPTCHA_RENEWAL_MAX: env.CAPTCHA_RENEWAL_MAX,
    };
    return _cachedCaptchaConfig;
  } catch {
    return DEFAULT_CAPTCHA_CONFIG;
  }
}

/** Caché de módulo para la config de ban. Mismo patrón que _cachedLimitConfig. */
let _cachedBanConfig: BanConfig | null = null;

/**
 * Devuelve la configuración de ban, cargándola del env la primera vez.
 * En tests sin env real, cae al DEFAULT_BAN_CONFIG.
 */
function getBanConfig(): BanConfig {
  if (_cachedBanConfig !== null) return _cachedBanConfig;
  try {
    const env = loadApiEnv();
    _cachedBanConfig = {
      ABUSE_BAN_THRESHOLD: env.ABUSE_BAN_THRESHOLD,
      ABUSE_BAN_HOURS: env.ABUSE_BAN_HOURS,
      ABUSE_IP_WARN_THRESHOLD: env.ABUSE_IP_WARN_THRESHOLD,
      ABUSE_IP_BAN_THRESHOLD: env.ABUSE_IP_BAN_THRESHOLD,
      ABUSE_IP_BAN_HOURS: env.ABUSE_IP_BAN_HOURS,
    };
    return _cachedBanConfig;
  } catch {
    // Entorno de test sin variables de entorno configuradas.
    return DEFAULT_BAN_CONFIG;
  }
}

/** Valores por defecto de SearchLimitConfig (espejo de los defaults del schema zod). */
const DEFAULT_LIMIT_CONFIG: SearchLimitConfig = {
  DEMO_EMAILS: "demo@gmail.com,demopro@gmail.com",
  DEMO_SEARCH_DAILY_LIMIT: 80,
  TRIAL_ACTIVE_DAILY_LIMIT: 1000,
  TRIAL_EXPIRED_DAILY_LIMIT: 10,
  ESTUDIANTE_DAILY_LIMIT: 150,
  PROFESIONAL_DAILY_LIMIT: 400,
  ILIMITADO_DAILY_LIMIT: 1000,
};

/**
 * Extrae los campos de cuota de un ApiEnv validado.
 *
 * @param env variables de entorno validadas
 * @returns configuración de límites de búsqueda
 */
function extractLimitConfig(env: ApiEnv): SearchLimitConfig {
  return {
    DEMO_EMAILS: env.DEMO_EMAILS,
    DEMO_SEARCH_DAILY_LIMIT: env.DEMO_SEARCH_DAILY_LIMIT,
    TRIAL_ACTIVE_DAILY_LIMIT: env.TRIAL_ACTIVE_DAILY_LIMIT,
    TRIAL_EXPIRED_DAILY_LIMIT: env.TRIAL_EXPIRED_DAILY_LIMIT,
    ESTUDIANTE_DAILY_LIMIT: env.ESTUDIANTE_DAILY_LIMIT,
    PROFESIONAL_DAILY_LIMIT: env.PROFESIONAL_DAILY_LIMIT,
    ILIMITADO_DAILY_LIMIT: env.ILIMITADO_DAILY_LIMIT,
  };
}

/**
 * Caché de módulo para no parsear zod en cada request de búsqueda.
 * Se inicializa en el primer uso; los tests usan `resolveSearchLimit` directamente
 * pasando su propia config, por lo que este cache no interfiere con ellos.
 */
let _cachedLimitConfig: SearchLimitConfig | null = null;

/**
 * Devuelve la configuración de límites, cargándola del env la primera vez.
 * En tests sin env real, cae al DEFAULT_LIMIT_CONFIG.
 */
function getLimitConfig(): SearchLimitConfig {
  if (_cachedLimitConfig !== null) return _cachedLimitConfig;
  try {
    _cachedLimitConfig = extractLimitConfig(loadApiEnv());
    return _cachedLimitConfig;
  } catch {
    // Entorno de test sin variables de entorno configuradas.
    return DEFAULT_LIMIT_CONFIG;
  }
}

/**
 * Parsea el CSV de emails demo en un Set<string> normalizado (lowercase + trim).
 * Un Set permite búsqueda O(1) aunque la lista sea larga.
 *
 * @param csv string CSV de emails (ej. "demo@gmail.com,demopro@gmail.com")
 * @returns Set de emails normalizados
 */
export function parseDemoEmailSet(csv: string): Set<string> {
  return new Set(
    csv
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 0),
  );
}

/**
 * Resuelve el límite diario de búsquedas para un usuario dado su plan y email.
 *
 * Orden de prioridad (primero que aplique gana):
 * 1. Email en DEMO_EMAILS → DEMO_SEARCH_DAILY_LIMIT (prioridad absoluta sobre el plan).
 * 2. plan='trial' activo  → TRIAL_ACTIVE_DAILY_LIMIT (generoso, frena solo scraping).
 * 3. plan='trial' expirado → TRIAL_EXPIRED_DAILY_LIMIT (restrictivo, incentiva conversión).
 * 4. Plan pagado          → límite por tier (ESTUDIANTE / PROFESIONAL / ILIMITADO).
 *
 * SEGURIDAD: todos los valores provienen del env (nunca del cliente). El parámetro
 * `nowMs` es inyectable para tests deterministas.
 *
 * @param plan plan almacenado del usuario (de BD, nunca del cliente)
 * @param trialEndsAt fecha de fin del trial o null
 * @param emailNormalized email ya normalizado (lowercase/trim)
 * @param config configuración de límites por plan
 * @param nowMs timestamp actual en ms; inyectable para tests (default: Date.now())
 * @returns límite diario de búsquedas aplicable
 */
export function resolveSearchLimit(
  plan: Plan,
  trialEndsAt: Date | null,
  emailNormalized: string,
  config: SearchLimitConfig,
  nowMs: number = Date.now(),
): number {
  // 1. Cuentas demo: prioridad absoluta (son cuentas compartidas públicamente).
  if (parseDemoEmailSet(config.DEMO_EMAILS).has(emailNormalized)) {
    return config.DEMO_SEARCH_DAILY_LIMIT;
  }

  // 2. Plan trial: distinguir activo (efectivo='ilimitado') vs expirado (efectivo='trial').
  if (plan === "trial") {
    const trialEndsAtIso = trialEndsAt?.toISOString() ?? null;
    const effective = effectivePlan(
      plan as import("@medex/types").Plan,
      trialEndsAtIso,
      nowMs,
    );
    return effective === "ilimitado"
      ? config.TRIAL_ACTIVE_DAILY_LIMIT
      : config.TRIAL_EXPIRED_DAILY_LIMIT;
  }

  // 3. Planes pagados — if-else explícito para exhaustividad sin default inalcanzable.
  if (plan === "estudiante") return config.ESTUDIANTE_DAILY_LIMIT;
  if (plan === "profesional") return config.PROFESIONAL_DAILY_LIMIT;
  // plan === "ilimitado" (único caso restante; TypeScript lo infiere).
  return config.ILIMITADO_DAILY_LIMIT;
}

// ── Constante de compatibilidad backward ────────────────────────────────────────

/**
 * Límite diario de búsquedas para usuarios con trial EXPIRADO.
 * Configurable vía env TRIAL_EXPIRED_DAILY_LIMIT (default 10). Se carga lazy para
 * evitar fallos al importar el módulo sin las variables de entorno presentes (tests).
 *
 * @deprecated Para nuevas referencias, usar `resolveSearchLimit` que generaliza
 *   el límite a todos los planes. Esta constante se mantiene por compatibilidad.
 */
export const TRIAL_EXPIRED_DAILY_LIMIT: number = (() => {
  try {
    return loadApiEnv().TRIAL_EXPIRED_DAILY_LIMIT;
  } catch {
    return 10;
  }
})();

/**
 * @deprecated Usar TRIAL_EXPIRED_DAILY_LIMIT.
 */
export const DEMO_DAILY_SEARCH_LIMIT = TRIAL_EXPIRED_DAILY_LIMIT;

/**
 * @deprecated Usar TRIAL_EXPIRED_DAILY_LIMIT.
 */
export const FREE_DAILY_SEARCH_LIMIT = TRIAL_EXPIRED_DAILY_LIMIT;

/** Duración del trial en días. */
const TRIAL_DURATION_DAYS = 7;

/**
 * Sentinel de trial expirado: usuario ya usó su trial pero se crea de nuevo.
 * Se usa `trial_ends_at = epoch` en lugar de null para distinguir:
 *   - null → cuenta recién creada sin trial asignado (nunca debería ocurrir en el flujo normal)
 *   - epoch → email ya usó su trial (no tiene derecho a días nuevos)
 *   - fecha futura → trial activo
 *   - fecha pasada (no epoch) → trial expirado normalmente
 */
const TRIAL_EXPIRED_SENTINEL = new Date(0); // 1970-01-01T00:00:00.000Z

/**
 * Resultado de un intento atómico de consumir una búsqueda de la cuota diaria.
 * Devuelto por `tryConsumeSearch`.
 */
export interface ConsumeSearchResult {
  /** `true` si la búsqueda está permitida (cuota no superada). */
  allowed: boolean;
  /** Número de búsquedas usadas hoy DESPUÉS del intento (o el actual si allowed=false). */
  used: number;
  /**
   * Límite EFECTIVO aplicado en este request = límite base × (1 + renewals).
   * Necesario para que el controlador devuelva el límite REAL en el body del 429.
   * Con CAPTCHA step-up el techo sube por bloque (= límite base) por cada renovación.
   */
  limit: number;
  /** Renovaciones por CAPTCHA ya concedidas hoy (captcha_renewals). */
  renewals: number;
  /** Tope de renovaciones por CAPTCHA al día (CAPTCHA_RENEWAL_MAX). */
  renewalsMax: number;
}

/**
 * Resultado de un intento de renovar la cuota vía CAPTCHA (Turnstile).
 * Devuelto por `verifyCaptchaAndRenew`.
 */
export interface CaptchaRenewalResult {
  /**
   * Estado del intento:
   * - "renewed": CAPTCHA válido y cuota renovada (techo subió un bloque).
   * - "not_configured": el backend no tiene TURNSTILE_SECRET_KEY (endpoint 503).
   * - "captcha_failed": Turnstile rechazó el token.
   * - "cap_reached": ya se alcanzó CAPTCHA_RENEWAL_MAX hoy (no se renueva más).
   * - "not_needed": no había cuota consumida hoy (nada que renovar; reintenta directo).
   */
  status: "renewed" | "not_configured" | "captcha_failed" | "cap_reached" | "not_needed";
  /** Búsquedas usadas hoy (tras el intento). */
  used: number;
  /** Límite efectivo tras la renovación (base × (1 + renewals)). */
  limit: number;
  /** Renovaciones concedidas hoy tras el intento. */
  renewals: number;
  /** Tope de renovaciones por día. */
  renewalsMax: number;
}

/** Subconjunto de la fila User devuelta por ensureUser. */
export type ProvisionedUser = Pick<
  User,
  | "id"
  | "email"
  | "full_name"
  | "role"
  | "profession"
  | "university"
  | "country"
  | "plan"
  | "trial_ends_at"
  | "trial_used"
  | "is_admin"
  | "is_reviewer"
  | "banned_until"
>;

/**
 * Resultado del sanitizado de campos de perfil provenientes de user_metadata.
 * Todos los valores son seguros para persistir directamente en la BD.
 */
interface SanitizedProfile {
  /** Nombre completo saneado (trim + cap de longitud). */
  full_name: string | null;
  role: UserRole;
  profession: Profession | null;
  university: string | null;
}

/** Longitud máxima persistida de un nombre completo (defensa anti-payload). */
const MAX_FULL_NAME_LENGTH = 100;

/** Resultado del uso del día actual. */
export interface DailyUsageResult {
  /** Búsquedas realizadas hoy. */
  used: number;
  /**
   * Límite diario VISIBLE para el usuario (en /api/me).
   * Solo se expone en el plan trial EXPIRADO (la "capa free" de cara al producto).
   * Para planes pagados, trial activo y cuentas demo → null: el front no muestra
   * barra de cuota, preservando la promesa de marca "búsqueda ilimitada".
   *
   * SEPARACIÓN DE CONCEPTOS:
   * - Techo de ENFORCEMENT (resolveSearchLimit): todos los planes tienen uno; lo usa
   *   `tryConsumeSearch`. Un scraper con plan ilimitado recibe 429 al llegar a 1000.
   * - Límite MOSTRADO (este campo): solo trial expirado. Invisible para planes pagados.
   */
  limit: number | null;
  /** Búsquedas restantes. null cuando limit es null ("ilimitado" de cara al usuario). */
  remaining: number | null;
}

/** Valores de Profession admitidos, sincronizados con el enum Prisma. */
const VALID_PROFESSIONS = new Set<string>(
  Object.values(Profession),
);

/**
 * Sanitiza los campos de perfil que vienen del cliente vía user_metadata.
 *
 * TRUST BOUNDARY — POR QUÉ es necesario este sanitizado:
 * Supabase permite que el cliente incluya valores arbitrarios en
 * `user_metadata` durante el signUp (campo no validado por Supabase).
 * Si confiáramos ciegamente en esos valores, un atacante podría enviarse
 * `role: 'admin'` en el payload de registro y escalar privilegios. Por eso:
 *
 * - `role`: SOLO se aceptan 'professional' y 'student'. Cualquier otro valor
 *   (incluido 'admin') se ignora y se asigna el default 'professional'.
 *   El rol 'admin' SOLO puede asignarse mediante operaciones privilegiadas
 *   en la BD (backoffice / script de migración manual).
 *
 * - `profession`: solo se persiste si el role resultante es 'professional' Y
 *   el valor pertenece al enum Profession. En otro caso, null.
 *
 * - `university`: solo se persiste si el role resultante es 'student'.
 *   Se aplica trim y se trunca a 200 caracteres para evitar abuso de longitud.
 *
 * @param claims - claims crudos extraídos del JWT (sin sanitizar)
 * @returns perfil saneado listo para persistir
 */
function sanitizeProfile(claims: MedexAuthClaims): SanitizedProfile {
  // full_name viene del cliente (user_metadata): trim + cap de longitud para
  // recibir datos limpios y evitar payloads abusivos en la DB.
  const full_name: string | null =
    claims.full_name && claims.full_name.trim().length > 0
      ? claims.full_name.trim().slice(0, MAX_FULL_NAME_LENGTH)
      : null;

  // Solo se aceptan 'professional' y 'student' como valores válidos del cliente.
  // 'admin' NUNCA puede asignarse desde el registro; sería una escalación de privilegios.
  const rawRole = claims.role;
  const role: UserRole =
    rawRole === "student" ? UserRole.student : UserRole.professional;

  // La profesión solo aplica a roles profesionales y debe ser un valor conocido.
  const profession: Profession | null =
    role === UserRole.professional &&
    claims.profession !== null &&
    VALID_PROFESSIONS.has(claims.profession ?? "")
      ? (claims.profession as Profession)
      : null;

  // La universidad solo aplica a estudiantes; se limita a 200 chars para evitar abuso.
  const university: string | null =
    role === UserRole.student && claims.university
      ? claims.university.trim().slice(0, 200)
      : null;

  return { full_name, role, profession, university };
}

/**
 * Normaliza un email para uso en `trial_redemptions`.
 * lowercase + trim garantiza que "User@Gmail.com" y "user@gmail.com" sean iguales.
 *
 * @param email email crudo
 * @returns email normalizado
 */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Devuelve la fecha actual truncada a medianoche UTC (solo la parte de fecha).
 * Garantiza que el campo `day` (DATE) sea consistente entre zonas horarias.
 */
function todayUtc(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Aprovisiona (upsert) la fila del usuario en la BD usando el auth.uid de
   * Supabase como PK. Si el usuario no existe, se crea con los datos del JWT.
   * Si ya existe, se sincronizan email, full_name, role, profession y university.
   *
   * LÓGICA DE TRIAL (solo aplica en la CREACIÓN — primera vez):
   * 1. Se normaliza el email (lowercase + trim).
   * 2. Se consulta `trial_redemptions` por ese email.
   * 3. Si NO existe → el usuario tiene derecho al trial:
   *      - plan = 'trial', trial_ends_at = now + 7 días, trial_used = true.
   *      - Se inserta el email en `trial_redemptions` en la misma transacción.
   * 4. Si YA existe → el email ya consumió su trial:
   *      - plan = 'trial', trial_ends_at = EPOCH (sentinel de "expirado desde el inicio").
   *      - trial_used = true (marca visual, la fuente autoritativa es trial_redemptions).
   *      - NO se inserta nada en trial_redemptions.
   *
   * En actualizaciones (UPDATE) el plan y trial_ends_at NO se modifican: evita
   * que un re-login pise cambios de plan hechos por el billing service.
   *
   * El upsert es idempotente: cada request trae el mismo user_metadata, por lo
   * que actualizar en cada llamada no genera inconsistencias.
   *
   * Seguridad: los campos de perfil pasan por `sanitizeProfile` antes de
   * persistirse. Ver JSDoc de esa función para el detalle del trust boundary.
   *
   * @param auth - claims extraídos del JWT de Supabase (crudos, sin sanitizar)
   * @returns fila del usuario persistida con todos los campos de perfil
   */
  async ensureUser(auth: MedexAuthClaims): Promise<ProvisionedUser> {
    const profile = sanitizeProfile(auth);

    // Comprobar si el usuario ya existe en BD.
    const existing = await this.prisma.user.findUnique({
      where: { id: auth.id },
      select: {
        id: true,
        email: true,
        full_name: true,
        role: true,
        profession: true,
        university: true,
        country: true,
        plan: true,
        trial_ends_at: true,
        trial_used: true,
        is_admin: true,
        is_reviewer: true,
        banned_until: true,
      },
    });

    if (existing !== null) {
      // Usuario ya existe: sincronizar solo los campos de perfil (no el plan ni trial).
      const updated = await this.prisma.user.update({
        where: { id: auth.id },
        data: {
          email: auth.email,
          full_name: profile.full_name,
          role: profile.role,
          profession: profile.profession,
          university: profile.university,
        },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          profession: true,
          university: true,
          country: true,
          plan: true,
          trial_ends_at: true,
          trial_used: true,
          is_admin: true,
          is_reviewer: true,
          banned_until: true,
        },
      });
      return updated;
    }

    // Usuario NUEVO: determinar si tiene derecho al trial.
    const emailNormalized = normalizeEmail(auth.email);

    // Buscar si el email ya consumió su trial alguna vez.
    const existingRedemption = await this.prisma.trialRedemption.findUnique({
      where: { email_normalized: emailNormalized },
    });

    if (existingRedemption === null) {
      // TIENE derecho al trial: plan='trial', trial_ends_at = now + 7 días.
      // Transacción: INSERT usuario + INSERT trial_redemption (atómico para evitar
      // doble-trial ante requests concurrentes del mismo usuario nuevo).
      const trialEndsAt = new Date(
        Date.now() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000,
      );

      const [user] = await this.prisma.$transaction([
        this.prisma.user.create({
          data: {
            id: auth.id,
            email: auth.email,
            full_name: profile.full_name,
            role: profile.role,
            profession: profile.profession,
            university: profile.university,
            plan: "trial",
            trial_ends_at: trialEndsAt,
            trial_used: true,
          },
          select: {
            id: true,
            email: true,
            full_name: true,
            role: true,
            profession: true,
            university: true,
            country: true,
            plan: true,
            trial_ends_at: true,
            trial_used: true,
            is_admin: true,
            is_reviewer: true,
            banned_until: true,
          },
        }),
        this.prisma.trialRedemption.create({
          data: { email_normalized: emailNormalized },
        }),
      ]);

      this.logger.log(
        `Usuario nuevo con trial activo: ${auth.id} (trial_ends_at=${trialEndsAt.toISOString()})`,
      );

      return user;
    } else {
      // YA USÓ su trial: se crea con plan='trial' y trial_ends_at = EPOCH (expirado).
      // Decisión: EPOCH (no null) para que effectivePlan detecte correctamente el
      // estado expirado sin ambigüedad. null significaría "no tuvo trial nunca".
      const user = await this.prisma.user.create({
        data: {
          id: auth.id,
          email: auth.email,
          full_name: profile.full_name,
          role: profile.role,
          profession: profile.profession,
          university: profile.university,
          plan: "trial",
          trial_ends_at: TRIAL_EXPIRED_SENTINEL,
          trial_used: true,
        },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          profession: true,
          university: true,
          country: true,
          plan: true,
          trial_ends_at: true,
          trial_used: true,
          is_admin: true,
          is_reviewer: true,
          banned_until: true,
        },
      });

      this.logger.log(
        `Usuario nuevo sin derecho a trial (email ya usado): ${auth.id}`,
      );

      return user;
    }
  }

  /**
   * Intenta consumir una búsqueda de la cuota diaria de forma ATÓMICA.
   *
   * CUOTA — TODOS los planes tienen un techo configurable:
   * - Cuentas demo (DEMO_EMAILS): DEMO_SEARCH_DAILY_LIMIT (prioridad absoluta).
   * - trial activo: TRIAL_ACTIVE_DAILY_LIMIT (generoso, solo frena scraping).
   * - trial expirado: TRIAL_EXPIRED_DAILY_LIMIT (restrictivo, incentiva conversión).
   * - estudiante / profesional / ilimitado: según su tier.
   *
   * SEGURIDAD — elimina la race condition TOCTOU del patrón check-then-act:
   * Ejecuta un único statement SQL atómico en Postgres:
   *   - Intenta INSERT con search_count=1. Si la fila ya existe (ON CONFLICT),
   *     incrementa SOLO si search_count < límite (WHERE del UPDATE).
   *   - Si el WHERE falla (límite alcanzado), Postgres no devuelve fila → `allowed: false`.
   *   - Si el INSERT es nuevo → `allowed: true`, used=1.
   *   - Si el UPDATE tiene éxito → `allowed: true`, used=nuevo valor.
   *
   * El límite se pasa como parámetro posicional ($queryRaw), nunca interpolado.
   * El userId proviene del JWT verificado (nunca del cliente).
   *
   * LOG ANTI-ABUSO: emite logger.warn cuando el usuario cruza el 80% del tope
   * (señal temprana para Sentry / detección futura). Sin PII innecesaria.
   *
   * CUENTAS DEMO + IP (anti-scraping de la demo compartida):
   *   Si el email está en DEMO_EMAILS y se recibe una `ip` no vacía, la cuota se
   *   contabiliza POR (cuenta demo + IP) en `ip_daily_usage`, no por cuenta. Así
   *   cada IP recibe su propio cap (DEMO_SEARCH_DAILY_LIMIT): 10 personas en 10 IPs
   *   no chocan entre sí, y un scraper en 1 IP se topa solo. Si no hay IP (trust
   *   proxy sin configurar → ip indeterminada) se cae a la cuota por cuenta (modo
   *   seguro: nunca menos restrictivo que hoy).
   *
   * @param userId - auth.uid del usuario (PK de `users`, UUID de Supabase)
   * @param plan - plan almacenado del usuario (de BD, nunca del cliente)
   * @param trialEndsAt - fecha de fin del trial (Date o null)
   * @param email - email del usuario (para resolver demo allowlist)
   * @param ip - IP del cliente (req.ip con trust proxy). Solo se usa para cuentas demo.
   * @returns resultado con `allowed`, `used` y `limit` aplicado
   */
  async tryConsumeSearch(
    userId: string,
    plan: Plan,
    trialEndsAt: Date | null,
    email: string,
    ip?: string,
  ): Promise<ConsumeSearchResult> {
    const today = todayUtc();

    // Resolver el límite según plan y demo allowlist.
    // El email se normaliza aquí (lowercase + trim) para que la comparación
    // sea consistente sin importar cómo llegó al registro del usuario.
    const emailNormalized = email.trim().toLowerCase();
    const config = getLimitConfig();
    const limit = resolveSearchLimit(plan, trialEndsAt, emailNormalized, config);

    // Cuenta demo CON IP resolvible Y defensa por IP ARMADA → cuota POR (cuenta demo + IP).
    // Si trust proxy no está configurado (default), req.ip = edge de Koyeb compartido:
    // se cae a la cuota por cuenta para no banear esa IP y tumbar a todos (ver isIpDefenseArmed).
    const isDemo = parseDemoEmailSet(config.DEMO_EMAILS).has(emailNormalized);
    if (isDemo && typeof ip === "string" && ip.length > 0 && isIpDefenseArmed()) {
      return this.consumeForDemoIp(userId, ip, limit, today, plan);
    }

    const renewalsMax = getCaptchaConfig().CAPTCHA_RENEWAL_MAX;

    // Incremento atómico con verificación del TECHO EFECTIVO en un solo statement SQL.
    // El techo efectivo = límite base × (1 + captcha_renewals): cada renovación por
    // CAPTCHA sube el cupo en un bloque. En un INSERT nuevo captcha_renewals=0 → techo=base.
    // ON CONFLICT: si la fila ya existe, incrementa SOLO si search_count < techo efectivo.
    // Si el WHERE del UPDATE falla (ya en el techo), Postgres no devuelve fila.
    type RawRow = { search_count: number; captcha_renewals: number };
    const rows = await this.prisma.$queryRaw<RawRow[]>`
      INSERT INTO "daily_usage" (id, user_id, day, search_count)
      VALUES (gen_random_uuid(), ${userId}, ${today}::date, 1)
      ON CONFLICT (user_id, day) DO UPDATE
        SET search_count = "daily_usage".search_count + 1
        WHERE "daily_usage".search_count < ${limit} * (1 + "daily_usage".captcha_renewals)
      RETURNING search_count, captcha_renewals
    `;

    if (rows.length === 0) {
      // El WHERE del UPDATE falló: el usuario ya alcanzó su techo efectivo de hoy.
      // Registrar el intento sobre el límite y aplicar ban temporal si cruza el umbral.
      await this.handleOverLimitAttempt(userId, plan, today);
      const { used, renewals } = await this.getDailyUsageState(userId);
      return {
        allowed: false,
        used,
        limit: limit * (1 + renewals),
        renewals,
        renewalsMax,
      };
    }

    // Postgres puede devolver BigInt en algunos drivers; normalizamos a number.
    const used = Number(rows[0]!.search_count);
    const renewals = Number(rows[0]!.captcha_renewals ?? 0);
    const effectiveLimit = limit * (1 + renewals);

    // Log anti-abuso: advertencia temprana al cruzar el 80% del techo efectivo.
    // No se loguea el término buscado ni el email completo (sin PII innecesaria).
    const warningThreshold = Math.ceil(effectiveLimit * 0.8);
    if (used >= warningThreshold) {
      this.logger.warn({
        msg: "cuota_cerca_del_limite",
        userId,
        plan,
        used,
        limit: effectiveLimit,
        renewals,
      });
    }

    return { allowed: true, used, limit: effectiveLimit, renewals, renewalsMax };
  }

  /**
   * Incrementa `over_limit_attempts` y, si cruza el umbral de abuso, activa el ban
   * temporal en `users.banned_until`.
   *
   * DISEÑO ANTI-ABUSO:
   * Un bot no se detiene al recibir un 429: sigue enviando requests. `over_limit_attempts`
   * cuenta esos intentos extras (por encima del límite diario). Cuando cruza
   * ABUSE_BAN_THRESHOLD, se interpreta como actividad automatizada y se suspende la cuenta.
   * Un humano legítimo raramente llega a 30 intentos rechazados consecutivos en un día.
   *
   * IDEMPOTENCIA:
   * Si `banned_until` ya está en el futuro, el UPDATE se omite para no extender el ban
   * indefinidamente (un bot que sigue intentando no debería alargar el castigo ad-infinitum;
   * la duración fija es predecible y auditable).
   *
   * SIN PII EN SENTRY:
   * El `captureMessage` solo incluye {userId, plan, over_limit_attempts}. El email y el
   * término de búsqueda NO se envían (datos médicos potenciales en el término).
   *
   * @param userId - auth.uid del usuario
   * @param plan - plan actual (para incluirlo en la alerta de Sentry sin PII)
   * @param today - fecha UTC truncada a medianoche (para el WHERE del UPDATE)
   */
  private async handleOverLimitAttempt(
    userId: string,
    plan: Plan,
    today: Date,
  ): Promise<void> {
    const banConfig = getBanConfig();

    // Incremento atómico del contador de intentos sobre el límite.
    // El row DEBE existir porque si rows.length === 0 es porque el INSERT falló
    // en el ON CONFLICT del query principal → la fila ya tiene search_count ≥ límite.
    type OverLimitRow = { over_limit_attempts: number };
    const overLimitRows = await this.prisma.$queryRaw<OverLimitRow[]>`
      UPDATE "daily_usage"
      SET over_limit_attempts = over_limit_attempts + 1
      WHERE user_id = ${userId} AND day = ${today}::date
      RETURNING over_limit_attempts
    `;

    const overLimitAttempts = Number(overLimitRows[0]?.over_limit_attempts ?? 0);

    // Umbral no cruzado: registramos el intento pero no hay ban aún.
    if (overLimitAttempts <= banConfig.ABUSE_BAN_THRESHOLD) {
      return;
    }

    // Verificar idempotencia: no re-banear si ya hay un ban activo.
    const userRow = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { banned_until: true },
    });

    const now = new Date();
    if (
      userRow?.banned_until !== null &&
      userRow?.banned_until !== undefined &&
      userRow.banned_until > now
    ) {
      // Ya baneado con ban vigente: no extender.
      return;
    }

    // Aplicar ban temporal.
    const bannedUntil = new Date(
      now.getTime() + banConfig.ABUSE_BAN_HOURS * 60 * 60 * 1000,
    );
    await this.prisma.user.update({
      where: { id: userId },
      data: { banned_until: bannedUntil },
    });

    // Alerta a Sentry — solo metadata sin PII (email ni término de búsqueda).
    Sentry.captureMessage("cuenta_baneada_por_abuso", {
      level: "warning",
      extra: {
        userId,
        plan,
        over_limit_attempts: overLimitAttempts,
        banned_until_iso: bannedUntil.toISOString(),
      },
    });

    this.logger.warn({
      msg: "cuenta_baneada_por_abuso",
      userId,
      plan,
      over_limit_attempts: overLimitAttempts,
      banned_until: bannedUntil.toISOString(),
    });
  }

  /**
   * Consume una búsqueda de la cuota diaria POR (cuenta demo + IP) de forma ATÓMICA.
   *
   * Espejo de la lógica por cuenta de `tryConsumeSearch`, pero sobre `ip_daily_usage`
   * con clave (user_id, ip, day). Un único statement SQL (INSERT ... ON CONFLICT ...
   * WHERE search_count < limit) evita la race condition TOCTOU. Cada IP que usa la
   * cuenta demo recibe su propio cap; un scraper en una IP se topa sin afectar al resto.
   *
   * @param userId - auth.uid de la cuenta demo
   * @param ip - IP del cliente (req.ip con trust proxy aplicado)
   * @param limit - cap diario por IP (DEMO_SEARCH_DAILY_LIMIT, resuelto por el llamador)
   * @param today - fecha UTC truncada a medianoche
   * @param plan - plan del usuario (solo para metadata de alertas, sin PII)
   * @returns resultado con `allowed`, `used` y `limit`
   */
  private async consumeForDemoIp(
    userId: string,
    ip: string,
    limit: number,
    today: Date,
    plan: Plan,
  ): Promise<ConsumeSearchResult> {
    const renewalsMax = getCaptchaConfig().CAPTCHA_RENEWAL_MAX;

    // Techo efectivo por IP = cap base × (1 + captcha_renewals de esta IP).
    type RawRow = { search_count: number; captcha_renewals: number };
    const rows = await this.prisma.$queryRaw<RawRow[]>`
      INSERT INTO "ip_daily_usage" (id, user_id, ip, day, search_count)
      VALUES (gen_random_uuid(), ${userId}, ${ip}, ${today}::date, 1)
      ON CONFLICT (user_id, ip, day) DO UPDATE
        SET search_count = "ip_daily_usage".search_count + 1
        WHERE "ip_daily_usage".search_count < ${limit} * (1 + "ip_daily_usage".captcha_renewals)
      RETURNING search_count, captcha_renewals
    `;

    if (rows.length === 0) {
      // Cap por IP alcanzado: registrar el intento y, si persiste, advertir/banear la IP.
      await this.handleIpOverLimitAttempt(userId, ip, today, plan);
      const { used, renewals } = await this.getIpUsageState(userId, ip);
      return {
        allowed: false,
        used,
        limit: limit * (1 + renewals),
        renewals,
        renewalsMax,
      };
    }

    const used = Number(rows[0]!.search_count);
    const renewals = Number(rows[0]!.captcha_renewals ?? 0);
    const effectiveLimit = limit * (1 + renewals);

    const warningThreshold = Math.ceil(effectiveLimit * 0.8);
    if (used >= warningThreshold) {
      // Advertencia temprana (sin PII): IP demo cerca de su techo diario.
      this.logger.warn({
        msg: "cuota_ip_cerca_del_limite",
        userId,
        used,
        limit: effectiveLimit,
        renewals,
      });
    }

    return { allowed: true, used, limit: effectiveLimit, renewals, renewalsMax };
  }

  /**
   * Incrementa `over_limit_attempts` por (cuenta demo + IP) y aplica el flujo
   * ADVERTIR → BLOQUEAR sobre la IP.
   *
   * ETAPAS (umbrales por env, ver BanConfig):
   *   - == ABUSE_IP_WARN_THRESHOLD → ADVERTENCIA (log + Sentry warning) sin banear.
   *   - >  ABUSE_IP_BAN_THRESHOLD  → BAN: upsert idempotente en `banned_ips` con
   *     banned_until = now + ABUSE_IP_BAN_HOURS. El IpBanGuard rechaza con 403.
   *
   * IDEMPOTENCIA del ban: el upsert solo (re)arma el ban si la IP no tenía ban o si
   * el anterior ya venció (WHERE banned_until IS NULL OR banned_until < NOW()). Un
   * bot que sigue intentando no extiende el castigo (duración fija, auditable).
   *
   * SIN PII: ni email ni término de búsqueda llegan a logs o Sentry. La IP NO es un
   * dato de paciente; es necesaria para la defensa y se trata como metadato de red.
   *
   * @param userId - auth.uid de la cuenta demo
   * @param ip - IP del cliente
   * @param today - fecha UTC truncada a medianoche
   * @param plan - plan del usuario (metadata de alerta)
   */
  private async handleIpOverLimitAttempt(
    userId: string,
    ip: string,
    today: Date,
    plan: Plan,
  ): Promise<void> {
    const banConfig = getBanConfig();

    type OverLimitRow = { over_limit_attempts: number };
    const overLimitRows = await this.prisma.$queryRaw<OverLimitRow[]>`
      UPDATE "ip_daily_usage"
      SET over_limit_attempts = over_limit_attempts + 1
      WHERE user_id = ${userId} AND ip = ${ip} AND day = ${today}::date
      RETURNING over_limit_attempts
    `;

    const attempts = Number(overLimitRows[0]?.over_limit_attempts ?? 0);

    // Etapa ADVERTIR: exactamente al cruzar el umbral de advertencia (una sola vez).
    if (attempts === banConfig.ABUSE_IP_WARN_THRESHOLD) {
      Sentry.captureMessage("ip_advertida_por_abuso", {
        level: "warning",
        extra: { userId, plan, ip, over_limit_attempts: attempts },
      });
      this.logger.warn({ msg: "ip_advertida_por_abuso", userId, plan, ip, attempts });
    }

    // Etapa BLOQUEAR: solo por encima del umbral de ban.
    if (attempts <= banConfig.ABUSE_IP_BAN_THRESHOLD) {
      return;
    }

    const bannedUntil = new Date(
      Date.now() + banConfig.ABUSE_IP_BAN_HOURS * 60 * 60 * 1000,
    );
    const reason = "abuso_cuota_ip_demo";

    // Upsert idempotente: (re)arma el ban solo si no había uno vigente.
    // Si la fila ya tenía un ban activo, el WHERE no actualiza → RETURNING vacío.
    type BanRow = { ip: string };
    const banRows = await this.prisma.$queryRaw<BanRow[]>`
      INSERT INTO "banned_ips" (ip, banned_until, reason, created_at)
      VALUES (${ip}, ${bannedUntil}, ${reason}, NOW())
      ON CONFLICT (ip) DO UPDATE
        SET banned_until = ${bannedUntil}, reason = ${reason}
        WHERE "banned_ips".banned_until IS NULL
           OR "banned_ips".banned_until < NOW()
      RETURNING ip
    `;

    if (banRows.length === 0) {
      // Ya había un ban vigente para esta IP: no re-alertar (evita ruido en Sentry).
      return;
    }

    Sentry.captureMessage("ip_baneada_por_abuso", {
      level: "warning",
      extra: {
        userId,
        plan,
        ip,
        over_limit_attempts: attempts,
        banned_until_iso: bannedUntil.toISOString(),
      },
    });
    this.logger.warn({
      msg: "ip_baneada_por_abuso",
      userId,
      plan,
      ip,
      over_limit_attempts: attempts,
      banned_until: bannedUntil.toISOString(),
    });
  }

  /**
   * Devuelve el search_count de hoy (UTC) para una (cuenta demo + IP).
   *
   * @param userId - auth.uid de la cuenta demo
   * @param ip - IP del cliente
   * @returns búsquedas hechas hoy desde esa IP con esa cuenta; 0 si no hay fila
   */
  async getIpUsageToday(userId: string, ip: string): Promise<number> {
    const row = await this.prisma.ipDailyUsage.findUnique({
      where: {
        user_id_ip_day: {
          user_id: userId,
          ip,
          day: todayUtc(),
        },
      },
      select: { search_count: true },
    });
    return row?.search_count ?? 0;
  }

  /**
   * Devuelve búsquedas usadas y renovaciones por CAPTCHA de hoy para (cuenta demo + IP).
   *
   * @param userId - auth.uid de la cuenta demo
   * @param ip - IP del cliente
   * @returns `{ used, renewals }`; ambos 0 si no hay fila aún
   */
  async getIpUsageState(
    userId: string,
    ip: string,
  ): Promise<{ used: number; renewals: number }> {
    const row = await this.prisma.ipDailyUsage.findUnique({
      where: {
        user_id_ip_day: { user_id: userId, ip, day: todayUtc() },
      },
      select: { search_count: true, captcha_renewals: true },
    });
    return {
      used: row?.search_count ?? 0,
      renewals: row?.captcha_renewals ?? 0,
    };
  }

  /**
   * Devuelve el número de búsquedas realizadas por el usuario en el día actual (UTC).
   *
   * @param userId - auth.uid del usuario (PK de `users`)
   * @returns número de búsquedas del día; 0 si no hay registro aún
   */
  async getUsageToday(userId: string): Promise<number> {
    const row = await this.prisma.dailyUsage.findUnique({
      where: {
        user_id_day: {
          user_id: userId,
          day: todayUtc(),
        },
      },
      select: { search_count: true },
    });
    return row?.search_count ?? 0;
  }

  /**
   * Devuelve búsquedas usadas y renovaciones por CAPTCHA de hoy para una cuenta.
   *
   * @param userId - auth.uid del usuario
   * @returns `{ used, renewals }`; ambos 0 si no hay fila aún
   */
  async getDailyUsageState(
    userId: string,
  ): Promise<{ used: number; renewals: number }> {
    const row = await this.prisma.dailyUsage.findUnique({
      where: { user_id_day: { user_id: userId, day: todayUtc() } },
      select: { search_count: true, captcha_renewals: true },
    });
    return {
      used: row?.search_count ?? 0,
      renewals: row?.captcha_renewals ?? 0,
    };
  }

  /**
   * Indica si el "CAPTCHA step-up" está configurado en el backend
   * (existe TURNSTILE_SECRET_KEY). El controlador lo usa para informar al
   * frontend si debe ofrecer el desafío al recibir un 429.
   *
   * @returns true si la verificación server-side de Turnstile está disponible
   */
  isCaptchaConfigured(): boolean {
    return getCaptchaConfig().TURNSTILE_SECRET_KEY !== undefined;
  }

  /**
   * Verifica un token de Turnstile y, si es válido, RENUEVA la cuota diaria del
   * usuario (sube el techo efectivo un bloque = límite base) hasta CAPTCHA_RENEWAL_MAX.
   *
   * RUTA POR CUENTA vs POR IP: igual que `tryConsumeSearch`, si la cuenta es demo,
   * hay IP resolvible y la defensa por IP está ARMADA (TRUST_PROXY≠false), la
   * renovación aplica sobre `ip_daily_usage` (por cuenta+IP); en otro caso sobre
   * `daily_usage` (por cuenta).
   *
   * SEGURIDAD:
   *   - El token se valida SIEMPRE server-side con la secret key (verifyTurnstileToken).
   *     Un token inválido/duplicado/expirado → status "captcha_failed", sin renovar.
   *   - Al renovar se resetea `over_limit_attempts` a 0: quien resolvió un CAPTCHA es
   *     humano, no debe arrastrar el contador que dispara el ban temporal.
   *   - El tope (CAPTCHA_RENEWAL_MAX) se aplica en el WHERE atómico del UPDATE; un bot
   *     que automatizara Turnstile quedaría topado en base × (1 + max).
   *
   * @param userId - auth.uid del usuario (de ensureUser, no del cliente)
   * @param plan - plan del usuario (para resolver el límite base)
   * @param trialEndsAt - fin del trial (para resolver el límite base)
   * @param email - email del usuario (para demo allowlist y límite base)
   * @param token - token de Turnstile enviado por el cliente
   * @param ip - IP del cliente (req.ip con trust proxy). Usada en la ruta demo+IP.
   * @returns resultado con `status` y el estado de cuota resultante
   */
  async verifyCaptchaAndRenew(
    userId: string,
    plan: Plan,
    trialEndsAt: Date | null,
    email: string,
    token: string,
    ip?: string,
  ): Promise<CaptchaRenewalResult> {
    const captchaConfig = getCaptchaConfig();
    const limitConfig = getLimitConfig();
    const emailNormalized = email.trim().toLowerCase();
    const baseLimit = resolveSearchLimit(
      plan,
      trialEndsAt,
      emailNormalized,
      limitConfig,
    );
    const renewalsMax = captchaConfig.CAPTCHA_RENEWAL_MAX;
    const today = todayUtc();

    // Sin secret configurada: el step-up no está disponible (endpoint responde 503).
    if (captchaConfig.TURNSTILE_SECRET_KEY === undefined) {
      const { used, renewals } = await this.getDailyUsageState(userId);
      return {
        status: "not_configured",
        used,
        limit: baseLimit * (1 + renewals),
        renewals,
        renewalsMax,
      };
    }

    // Verificación server-side del token (NUNCA confiar en el cliente).
    const verdict = await verifyTurnstileToken(
      captchaConfig.TURNSTILE_SECRET_KEY,
      token,
      captchaConfig.TURNSTILE_VERIFY_URL,
      ip,
    );
    if (!verdict.success) {
      this.logger.warn({
        msg: "captcha_renovacion_fallida",
        userId,
        errorCodes: verdict.errorCodes,
      });
      const { used, renewals } = await this.getDailyUsageState(userId);
      return {
        status: "captcha_failed",
        used,
        limit: baseLimit * (1 + renewals),
        renewals,
        renewalsMax,
      };
    }

    // Decidir ruta (cuenta+IP en demo armada, o cuenta).
    const isDemo = parseDemoEmailSet(limitConfig.DEMO_EMAILS).has(emailNormalized);
    const useIpPath =
      isDemo && typeof ip === "string" && ip.length > 0 && isIpDefenseArmed();

    if (useIpPath) {
      return this.renewIpQuota(userId, ip!, baseLimit, renewalsMax, today);
    }
    return this.renewAccountQuota(userId, baseLimit, renewalsMax, today);
  }

  /**
   * Renueva la cuota POR CUENTA: incrementa `captcha_renewals` (hasta el tope) y
   * resetea `over_limit_attempts`. Atómico vía WHERE en el UPDATE.
   *
   * @param userId - auth.uid
   * @param baseLimit - límite base del usuario
   * @param renewalsMax - tope de renovaciones diarias
   * @param today - fecha UTC truncada
   * @returns resultado con status "renewed" / "cap_reached" / "not_needed"
   */
  private async renewAccountQuota(
    userId: string,
    baseLimit: number,
    renewalsMax: number,
    today: Date,
  ): Promise<CaptchaRenewalResult> {
    type Row = { search_count: number; captcha_renewals: number };
    const rows = await this.prisma.$queryRaw<Row[]>`
      UPDATE "daily_usage"
      SET captcha_renewals = captcha_renewals + 1, over_limit_attempts = 0
      WHERE user_id = ${userId} AND day = ${today}::date
        AND captcha_renewals < ${renewalsMax}
      RETURNING search_count, captcha_renewals
    `;

    if (rows.length === 0) {
      // No se actualizó: o no hay fila hoy (nada que renovar) o ya se alcanzó el tope.
      const { used, renewals } = await this.getDailyUsageState(userId);
      const status = renewals >= renewalsMax ? "cap_reached" : "not_needed";
      return { status, used, limit: baseLimit * (1 + renewals), renewals, renewalsMax };
    }

    const used = Number(rows[0]!.search_count);
    const renewals = Number(rows[0]!.captcha_renewals ?? 0);
    this.logger.log({ msg: "cuota_renovada_captcha", userId, renewals });
    return {
      status: "renewed",
      used,
      limit: baseLimit * (1 + renewals),
      renewals,
      renewalsMax,
    };
  }

  /**
   * Renueva la cuota POR (cuenta demo + IP). Espejo de `renewAccountQuota` sobre
   * `ip_daily_usage`.
   *
   * @param userId - auth.uid de la cuenta demo
   * @param ip - IP del cliente
   * @param baseLimit - cap base por IP (DEMO_SEARCH_DAILY_LIMIT)
   * @param renewalsMax - tope de renovaciones diarias
   * @param today - fecha UTC truncada
   * @returns resultado con status "renewed" / "cap_reached" / "not_needed"
   */
  private async renewIpQuota(
    userId: string,
    ip: string,
    baseLimit: number,
    renewalsMax: number,
    today: Date,
  ): Promise<CaptchaRenewalResult> {
    type Row = { search_count: number; captcha_renewals: number };
    const rows = await this.prisma.$queryRaw<Row[]>`
      UPDATE "ip_daily_usage"
      SET captcha_renewals = captcha_renewals + 1, over_limit_attempts = 0
      WHERE user_id = ${userId} AND ip = ${ip} AND day = ${today}::date
        AND captcha_renewals < ${renewalsMax}
      RETURNING search_count, captcha_renewals
    `;

    if (rows.length === 0) {
      const { used, renewals } = await this.getIpUsageState(userId, ip);
      const status = renewals >= renewalsMax ? "cap_reached" : "not_needed";
      return { status, used, limit: baseLimit * (1 + renewals), renewals, renewalsMax };
    }

    const used = Number(rows[0]!.search_count);
    const renewals = Number(rows[0]!.captcha_renewals ?? 0);
    this.logger.log({ msg: "cuota_ip_renovada_captcha", userId, renewals });
    return {
      status: "renewed",
      used,
      limit: baseLimit * (1 + renewals),
      renewals,
      renewalsMax,
    };
  }

  /**
   * Incrementa en 1 el contador de búsquedas del usuario para el día actual.
   *
   * Usa upsert para crear la fila si no existe. Un fallo (ej. constraint race)
   * se registra como warning y no interrumpe el flujo de búsqueda.
   *
   * @param userId - auth.uid del usuario
   */
  async incrementUsage(userId: string): Promise<void> {
    try {
      await this.prisma.dailyUsage.upsert({
        where: {
          user_id_day: {
            user_id: userId,
            day: todayUtc(),
          },
        },
        update: {
          search_count: { increment: 1 },
        },
        create: {
          user_id: userId,
          day: todayUtc(),
          search_count: 1,
        },
      });
    } catch (err) {
      this.logger.warn(
        `No se pudo incrementar el uso diario de ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Calcula el uso del día para incluirlo en la respuesta de `/api/me`.
   *
   * SEPARACIÓN DE CONCEPTOS (enforcement vs. visible):
   *
   * El techo de enforcement (resolveSearchLimit) aplica a TODOS los planes para
   * impedir scraping automatizado, pero es INVISIBLE para el usuario legítimo.
   * Solo se expone el límite visible al plan trial EXPIRADO, que es la única
   * "capa free" de cara al producto y cuyo tope (10/día) sí es parte de la UX.
   *
   * Plans pagados (estudiante, profesional, ilimitado), trial ACTIVO y cuentas demo
   * reciben `limit: null, remaining: null` → el front no muestra barra de cuota,
   * preservando la promesa de marca "búsqueda ilimitada".
   *
   * @param userId - auth.uid del usuario
   * @param plan - plan almacenado del usuario
   * @param trialEndsAt - fecha de fin del trial (Date o null)
   * @param _email - email del usuario (reservado para futuras métricas de uso por
   *   cuenta demo sin cambiar la firma; actualmente no se usa en el cálculo visible)
   * @returns objeto con used, limit visible y remaining visible
   */
  async buildUsageResponse(
    userId: string,
    plan: Plan,
    trialEndsAt: Date | null,
    _email: string,
  ): Promise<DailyUsageResult> {
    const used = await this.getUsageToday(userId);

    // El límite VISIBLE solo aplica cuando el plan es trial EXPIRADO.
    // effectivePlan devuelve 'trial' (no 'ilimitado') cuando el trial está vencido.
    const trialEndsAtIso = trialEndsAt?.toISOString() ?? null;
    const effective = effectivePlan(
      plan as import("@medex/types").Plan,
      trialEndsAtIso,
      Date.now(),
    );
    const isSurfaced = plan === "trial" && effective === "trial";

    if (!isSurfaced) {
      // Planes pagados, trial activo y demo: sin barra de cuota visible.
      return { used, limit: null, remaining: null };
    }

    // Trial expirado: exponer el tope real (configurable vía env).
    const config = getLimitConfig();
    const limit = config.TRIAL_EXPIRED_DAILY_LIMIT;
    const remaining = Math.max(0, limit - used);
    return { used, limit, remaining };
  }

  /**
   * Devuelve los campos de trial del usuario para incluirlos en `/api/me`.
   *
   * @param plan - plan almacenado del usuario
   * @param trialEndsAt - fecha de fin del trial (Date o null)
   * @returns trial_ends_at en ISO o null, y is_trial booleano
   */
  buildTrialFields(
    plan: Plan,
    trialEndsAt: Date | null,
  ): { trial_ends_at: string | null; is_trial: boolean } {
    const trialEndsAtIso = trialEndsAt?.toISOString() ?? null;
    const isTrial = isTrialActive(
      plan as import("@medex/types").Plan,
      trialEndsAtIso,
      Date.now(),
    );
    return {
      trial_ends_at: trialEndsAtIso,
      is_trial: isTrial,
    };
  }
}
