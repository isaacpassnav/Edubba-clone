import { z } from "zod";

/**
 * Variables de entorno de la API NestJS. Validadas al arrancar (ver CLAUDE.md).
 *
 * SUPABASE_URL: URL base del proyecto (https://xxx.supabase.co). Requerida: el
 * SupabaseAuthGuard verifica los JWT contra el JWKS del proyecto
 * (`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`), porque Supabase firma los
 * access tokens con claves asimétricas ES256.
 *
 * Variables de Culqi (REQUERIDAS para el módulo de pagos):
 *   - CULQI_SECRET_KEY: clave secreta de Culqi (sk_test_... / sk_live_...).
 *     NUNCA debe exponerse al cliente. Usada en todas las llamadas a la API Culqi.
 *   - CULQI_PLAN_ID_<TIER>_<INTERVAL>: IDs de los planes en el panel Culqi,
 *     uno por cada combinación de tier × intervalo (6 en total).
 *   - PRICE_CENTS_<TIER>_<INTERVAL>: precios correspondientes en céntimos PEN
 *     (entero positivo). El monto se fija SIEMPRE server-side — NUNCA del cliente.
 *   - CULQI_WEBHOOK_SECRET: secreto arbitrario incluido en la URL del webhook
 *     (POST /api/billing/webhook/:secret). Primera línea de defensa contra
 *     webhooks falsificados (Culqi v2 no expone HMAC verificable).
 *   - CULQI_API_BASE: base URL de la API Culqi v2. Default: https://api.culqi.com/v2.
 */
const apiEnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  // Supabase — SUPABASE_URL es requerida para verificar JWT vía JWKS.
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  /**
   * (Legacy) Secreto HS256 de Supabase. Ya NO se usa para verificar tokens
   * (ahora se usa el JWKS asimétrico). Se deja opcional por compatibilidad y
   * por si se necesita un fallback HS256 en el futuro.
   */
  SUPABASE_JWT_SECRET: z.string().min(1).optional(),

  // ── Culqi — plan IDs (6 planes: 3 tiers × 2 intervalos) ─────────────────
  // Cada ID corresponde a un plan creado en el panel Culqi. Se usan al crear
  // suscripciones recurrentes con tarjeta. Yape usa precio mensual sin plan ID.

  /** Plan "Estudiante" mensual (pln_...). */
  CULQI_PLAN_ID_ESTUDIANTE_MONTHLY: z.string().min(1),
  /** Plan "Estudiante" anual (pln_...). */
  CULQI_PLAN_ID_ESTUDIANTE_ANNUAL: z.string().min(1),
  /** Plan "Profesional" mensual (pln_...). */
  CULQI_PLAN_ID_PROFESIONAL_MONTHLY: z.string().min(1),
  /** Plan "Profesional" anual (pln_...). */
  CULQI_PLAN_ID_PROFESIONAL_ANNUAL: z.string().min(1),
  /** Plan "Ilimitado" mensual (pln_...). */
  CULQI_PLAN_ID_ILIMITADO_MONTHLY: z.string().min(1),
  /** Plan "Ilimitado" anual (pln_...). */
  CULQI_PLAN_ID_ILIMITADO_ANNUAL: z.string().min(1),

  // ── Culqi — precios en céntimos PEN (entero positivo) ────────────────────
  // Fijados server-side; NUNCA provienen del cliente.
  // Tabla de precios:
  //   Estudiante:   mensual S/ 29.90 (2990) / anual S/ 299.00 (29900)
  //   Profesional:  mensual S/ 49.90 (4990) / anual S/ 499.00 (49900)
  //   Ilimitado:    mensual S/ 89.90 (8990) / anual S/ 899.00 (89900)

  /** Precio Estudiante mensual en céntimos PEN. Default: 2990. */
  PRICE_CENTS_ESTUDIANTE_MONTHLY: z.coerce.number().int().positive().default(2990),
  /** Precio Estudiante anual en céntimos PEN. Default: 29900. */
  PRICE_CENTS_ESTUDIANTE_ANNUAL: z.coerce.number().int().positive().default(29900),
  /** Precio Profesional mensual en céntimos PEN. Default: 4990. */
  PRICE_CENTS_PROFESIONAL_MONTHLY: z.coerce.number().int().positive().default(4990),
  /** Precio Profesional anual en céntimos PEN. Default: 49900. */
  PRICE_CENTS_PROFESIONAL_ANNUAL: z.coerce.number().int().positive().default(49900),
  /** Precio Ilimitado mensual en céntimos PEN. Default: 8990. */
  PRICE_CENTS_ILIMITADO_MONTHLY: z.coerce.number().int().positive().default(8990),
  /** Precio Ilimitado anual en céntimos PEN. Default: 89900. */
  PRICE_CENTS_ILIMITADO_ANNUAL: z.coerce.number().int().positive().default(89900),

  // ── Culqi — configuración general ────────────────────────────────────────
  /** Clave secreta Culqi (sk_test_... o sk_live_...). Requerida. */
  CULQI_SECRET_KEY: z.string().min(1),
  /**
   * Secreto en la URL del webhook (/api/billing/webhook/:secret).
   * Primera defensa contra webhooks no autorizados (Culqi v2 sin HMAC). Requerido.
   */
  CULQI_WEBHOOK_SECRET: z.string().min(1),
  /**
   * Base URL de la API Culqi v2.
   * Default: https://api.culqi.com/v2
   */
  CULQI_API_BASE: z.string().url().default("https://api.culqi.com/v2"),

  // ── Trial / cuota — límites diarios de búsqueda por plan (anti-scraping) ──────────────────────
  //
  // Todos los planes tienen un techo diario. "Ilimitado" refiere al acceso a módulos,
  // no a volumen de requests sin techo. Los límites frenan scraping automatizado sin
  // afectar el uso clínico real. Son ajustables vía env sin redespliegue completo.
  //
  // Orden de prioridad en la resolución del límite (ver resolveSearchLimit en users.service.ts):
  //   1. Email en DEMO_EMAILS → DEMO_SEARCH_DAILY_LIMIT (prioridad absoluta)
  //   2. plan=trial activo    → TRIAL_ACTIVE_DAILY_LIMIT
  //   3. plan=trial expirado  → TRIAL_EXPIRED_DAILY_LIMIT
  //   4. plan pagado          → ESTUDIANTE / PROFESIONAL / ILIMITADO _DAILY_LIMIT

  /**
   * Límite diario de búsquedas para usuarios con trial EXPIRADO (plan='trial' sin acceso activo).
   * Default: 10. Experiencia degradada intencional para incentivar la conversión.
   */
  TRIAL_EXPIRED_DAILY_LIMIT: z.coerce.number().int().positive().default(10),

  /**
   * Límite diario de búsquedas para usuarios con trial ACTIVO (vigente).
   * El trial simula acceso total (plan efectivo = ilimitado), por lo que el techo
   * es el mismo que el del plan ilimitado — frena scraping sin afectar la evaluación.
   * Default: 1000.
   */
  TRIAL_ACTIVE_DAILY_LIMIT: z.coerce.number().int().positive().default(1000),

  /**
   * Límite diario de búsquedas para el plan "estudiante".
   * ~12 búsquedas/hora en una jornada de 12h: cubre uso académico intensivo.
   * Default: 150.
   */
  ESTUDIANTE_DAILY_LIMIT: z.coerce.number().int().positive().default(150),

  /**
   * Límite diario de búsquedas para el plan "profesional".
   * Cubre consultorios de alta rotación (>30 pacientes/día) sin habilitar scraping.
   * Default: 400.
   */
  PROFESIONAL_DAILY_LIMIT: z.coerce.number().int().positive().default(400),

  /**
   * Límite diario de búsquedas para el plan "ilimitado" (techo anti-abuso).
   * "Ilimitado" refiere al acceso a módulos, no a requests sin techo.
   * Ningún profesional alcanza 1000 búsquedas en una jornada clínica real.
   * Default: 1000.
   */
  ILIMITADO_DAILY_LIMIT: z.coerce.number().int().positive().default(1000),

  /**
   * CSV de emails de cuentas demo compartidas públicamente (demos, presentaciones).
   * Los emails se normalizan a lowercase/trim antes de comparar.
   * Estas cuentas reciben DEMO_SEARCH_DAILY_LIMIT independientemente de su plan,
   * porque cualquier persona puede usarlas para enumerar el catálogo.
   * Default: "demo@gmail.com,demopro@gmail.com".
   */
  DEMO_EMAILS: z.string().default("demo@gmail.com,demopro@gmail.com"),

  /**
   * Límite diario de búsquedas para cuentas demo (DEMO_EMAILS).
   * Prioridad absoluta sobre el plan del usuario.
   * 80 queries × LIMIT 8 = 640 fichas máximo → insuficiente para enumerar
   * el catálogo completo (~1098 fármacos). Default: 80.
   */
  DEMO_SEARCH_DAILY_LIMIT: z.coerce.number().int().positive().default(80),

  // ── Feedback / Soporte in-app — notificación por correo (best-effort) ─────
  //
  // El envío de correo al recibir un nuevo feedback es COMPLETAMENTE OPCIONAL.
  // Si RESEND_API_KEY o FEEDBACK_NOTIFY_EMAIL no están definidos, el sistema
  // omite el envío silenciosamente (log debug) y el POST /api/feedback sigue
  // respondiendo 201. Un fallo de correo nunca debe romper el flujo principal.
  //
  // CONFIGURACIÓN RECOMENDADA EN PRODUCCIÓN:
  //   RESEND_API_KEY=re_xxxxx          (clave API de Resend)
  //   FEEDBACK_NOTIFY_EMAIL=admin@medex.io
  //   RESEND_FROM=Edubba <onboarding@resend.dev>  (o dominio verificado en Resend)

  /** Clave API de Resend para enviar el correo de notificación de nuevo feedback. */
  RESEND_API_KEY: z.string().min(1).optional(),

  /** Dirección de destino de las notificaciones de feedback (ej. admin@medex.io). */
  FEEDBACK_NOTIFY_EMAIL: z.string().email().optional(),

  /**
   * Dirección remitente del correo de notificación de feedback.
   * Default: "Edubba <onboarding@resend.dev>" (dominio sandbox de Resend —
   * válido sin verificación de dominio propio en entornos de desarrollo/staging).
   */
  RESEND_FROM: z.string().min(1).default("Edubba <onboarding@resend.dev>"),

  // ── CIE-11 / ICD-11 (OMS) — módulo Diagnósticos ─────────────────────────────
  // Credenciales OAuth2 (client_credentials) de la API ICD-11 de la OMS.
  // Registro GRATIS en https://icd.who.int/icdapi. OPCIONALES: sin ellas el
  // endpoint /api/diagnoses responde 503 (no configurado) sin romper el arranque.
  /** Client ID de la API ICD-11. SECRET — solo backend. */
  ICD_CLIENT_ID: z.string().min(1).optional(),
  /** Client Secret de la API ICD-11. SECRET — solo backend. */
  ICD_CLIENT_SECRET: z.string().min(1).optional(),
  /** Endpoint OAuth2 de la OMS para obtener el token. Default oficial. */
  ICD_TOKEN_URL: z
    .string()
    .url()
    .default("https://icdaccessmanagement.who.int/connect/token"),
  /** Base de la API ICD de la OMS. Default oficial. */
  ICD_API_BASE: z.string().url().default("https://id.who.int"),
  /** Release de la linearización MMS de CIE-11 (ej. "2024-01"). */
  ICD_RELEASE_ID: z.string().min(1).default("2024-01"),

  // ── EHR-lite — cifrado de datos de paciente (AES-256, Ley N° 29733) ─────────
  // Clave de 32 bytes en HEX (64 caracteres) para cifrar los campos sensibles
  // del paciente (AES-256-GCM). Generar con: openssl rand -hex 32
  // OPCIONAL en el schema para no romper el arranque si el módulo aún no se usa;
  // el módulo de pacientes valida su presencia y responde 503 si falta.
  // SECRET — solo backend, nunca en el repo. En prod: secret en Koyeb.
  // Si se PIERDE (y no hay respaldo), los datos cifrados son irrecuperables:
  // respaldar la clave fuera de Koyeb (ver docs/cifrado-pacientes.md).
  //
  // Esta es la clave de la VERSIÓN 1 (enc_version=1). Para ROTAR a una nueva
  // clave sin perder datos, ver PATIENT_ENCRYPTION_KEYS abajo.
  PATIENT_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "PATIENT_ENCRYPTION_KEY debe ser 32 bytes en hex (64 chars).")
    .optional(),

  // ── Sentry — monitoreo de errores en producción ──────────────────────────────
  //
  // El DSN de Sentry es PÚBLICO (se puede incluir en el cliente sin riesgo):
  // solo identifica el proyecto destino; la seguridad real la da el rate-limit
  // de ingestión configurado en el panel de Sentry.
  // OPCIONALES: sin ellas el SDK se desactiva silenciosamente (no-op).
  // NOTA: instrument.ts lee estas vars directo de process.env (no via loadApiEnv)
  // porque debe inicializarse antes del .env loader; aquí se documentan para
  // validación y tipado del resto de la app.

  /** DSN de Sentry (Data Source Name). Público, no es un secreto. Sin él, SDK desactivado. */
  SENTRY_DSN: z.string().optional(),
  /**
   * Entorno de Sentry (ej. "production", "staging", "development").
   * Default: "production".
   */
  SENTRY_ENVIRONMENT: z.string().optional(),
  /** Release de Sentry (ej. hash del commit o tag semver). Opcional. */
  SENTRY_RELEASE: z.string().optional(),

  // ── Anti-scraping: ban temporal por cuenta ───────────────────────────────────
  //
  // Cuando un usuario está sobre la cuota diaria (allowed=false), cada intento
  // extra incrementa `daily_usage.over_limit_attempts`. Si cruza ABUSE_BAN_THRESHOLD,
  // se activa un ban temporal de ABUSE_BAN_HOURS horas en `users.banned_until`.
  // Un humano se detiene al ver el 429; un bot sigue hasta ser baneado.

  /**
   * Número de intentos sobre el límite diario para activar el ban temporal.
   * Default: 30. (Ningún profesional legítimo hace 30 intentos extra en un día.)
   */
  ABUSE_BAN_THRESHOLD: z.coerce.number().int().positive().default(30),
  /**
   * Duración del ban temporal en horas.
   * Default: 2. Suficiente para detener un scraper; no perjudica al usuario legítimo.
   */
  ABUSE_BAN_HOURS: z.coerce.number().int().positive().default(2),

  // ── Throttle — ventanas cortas anti-ráfaga y anti-scraping ──────────────────
  //
  // DOS conjuntos de límites:
  //   a) GLOBALES (THROTTLE_GLOBAL_*): aplican a TODOS los endpoints como baseline
  //      (incluyendo auth, billing, feedback). Más permisivos; frenan solo abuso
  //      absoluto (bots de fuerza bruta sin lógica de backoff).
  //   b) SENSIBLES (THROTTLE_BURST/MINUTE/HOUR_LIMIT): aplican a endpoints que
  //      exponen datos farmacológicos (search, interactions, psychotropics, findById,
  //      diagnoses search/getById). Más estrictos; el frontend usa debounce ~350ms.
  //
  // RAZONAMIENTO DE LOS DEFAULTS SENSIBLES:
  //   burst (6 req/s):
  //     Con debounce 350ms la tasa máxima real es ~3 req/s. 6 es el doble:
  //     cubre typing veloz con múltiples tabs abiertos. Un bot a 20+ req/s
  //     es bloqueado en el primer segundo sin impactar al clínico.
  //
  //   minute (40 req/min ≈ 0.67 req/s):
  //     Una jornada clínica de alta intensidad genera ~10-20 búsquedas/min.
  //     40/min deja margen 2-4x. Un scraper sostenido (>100/min) queda bloqueado
  //     antes de enumerar el catálogo completo (~1098 fármacos).
  //
  //   hour (600 req/hr = 10/min promedio):
  //     Ningún profesional real busca más de 200-300 veces en una hora de trabajo.
  //     600/hr es el doble del uso intensivo estimado. Un bot sostenido (miles/hr)
  //     cae en la primera ventana de minutos. El techo diario de la BD es la barrera
  //     definitiva (tryConsumeSearch).
  //
  // NOTA SOBRE STORAGE:
  //   En Fase 1 el storage es in-memory (por proceso). En un escenario de múltiples
  //   instancias (Koyeb escalado horizontal o multi-región), las ventanas no se
  //   comparten entre pods. FASE 2: migrar a Upstash Redis via
  //   @nestjs-throttler-storage-redis para ventanas globales y persistentes que
  //   sobrevivan cold-starts.
  //
  // NOTA SOBRE TRUST PROXY:
  //   El fallback a IP (rutas públicas) usa req.ip. Koyeb añade X-Forwarded-For
  //   pero `app.set('trust proxy', ...)` aún NO está configurado en main.ts.
  //   Mientras tanto, el fallback de IP podría apuntar al edge de Koyeb para
  //   rutas públicas. Los endpoints autenticados no sufren esto: se keyea por
  //   userId (extraído del JWT), no por IP.
  //   TODO Fase 2: activar trust proxy en main.ts + verificar cadena de Koyeb.

  /**
   * Límite de requests por SEGUNDO para endpoints sensibles (burst).
   * Default: 6. Detiene bots de alta velocidad sin afectar al clínico real.
   */
  THROTTLE_BURST_LIMIT: z.coerce.number().int().positive().default(6),

  /**
   * Límite de requests por MINUTO para endpoints sensibles.
   * Default: 40. Cubre sesiones de búsqueda intensiva con margen 2-4x.
   */
  THROTTLE_MINUTE_LIMIT: z.coerce.number().int().positive().default(40),

  /**
   * Límite de requests por HORA para endpoints sensibles.
   * Default: 600. Ningún clínico real alcanza 600 búsquedas en una hora.
   */
  THROTTLE_HOUR_LIMIT: z.coerce.number().int().positive().default(600),

  /**
   * Límite global de requests por SEGUNDO (todos los endpoints).
   * Default: 30. Más permisivo; protege endpoints de auth y billing de bots.
   */
  THROTTLE_GLOBAL_BURST_LIMIT: z.coerce.number().int().positive().default(30),

  /**
   * Límite global de requests por MINUTO (todos los endpoints).
   * Default: 200. Frena bots de enumeración pero no interfiere con uso normal.
   */
  THROTTLE_GLOBAL_MINUTE_LIMIT: z.coerce.number().int().positive().default(200),

  /**
   * Límite global de requests por HORA (todos los endpoints).
   * Default: 2000. Anti-abuso absoluto; ningún flujo legítimo lo alcanza.
   */
  THROTTLE_GLOBAL_HOUR_LIMIT: z.coerce.number().int().positive().default(2_000),

  // ── Trust proxy + defensa anti-scraping POR IP (cuenta demo compartida) ──────
  //
  // CONTEXTO: la API corre detrás del edge/Cloudflare de Koyeb. Sin `trust proxy`
  // configurado, Express devuelve en `req.ip` la IP del PROXY (edge de Koyeb), no
  // la del cliente real → CUALQUIER defensa por IP sería inútil (todos comparten la
  // IP del edge) o peligrosa (un ban afectaría a TODOS los clientes tras ese edge).
  //
  // ⚠️ ADVERTENCIA DE SEGURIDAD (spoofing de X-Forwarded-For):
  //   `trust proxy` mal configurado deja que un atacante falsifique el header
  //   X-Forwarded-For y (a) evada el rate-limit/ban presentándose con IPs falsas,
  //   o (b) incrimine IPs de terceros para que sean baneadas. Express resuelve la
  //   IP del cliente tomando el N-ésimo valor desde la DERECHA de X-Forwarded-For,
  //   donde N = número de proxies de confianza. Por eso el valor correcto depende
  //   de CUÁNTOS proxies hay realmente entre el cliente y la app en Koyeb, y SOLO
  //   se confirma midiéndolo en producción (ver GET /api/debug/ip más abajo).
  //
  // VALOR: se acepta "false"/"true"/"0"/"1"/"2"... (número de hops de confianza).
  //   - "false" (DEFAULT CONSERVADOR): NO se confía en ningún proxy. `req.ip` será
  //     la IP del socket (edge de Koyeb). En este modo la cuota/ban por IP agrupa a
  //     TODOS los usuarios demo bajo la misma IP del edge → es el modo SEGURO pero
  //     INERTE: no bloquea a un scraper individual, solo replica el límite por cuenta.
  //   - número de hops (ej. "1"): confía en N proxies; `req.ip` = cliente real SI N
  //     coincide con la topología real de Koyeb. ESTE es el valor a usar en prod una
  //     vez verificado con /api/debug/ip. NO asumir N=1 sin medir.
  // El parseo a boolean|number ocurre en common/trust-proxy.util.ts (parseTrustProxy).
  //
  // INTERRUPTOR DE LA DEFENSA POR IP: TRUST_PROXY actúa además como gate. Mientras
  // sea "false" (default), la cuota demo por IP y el ban de IP NO se activan
  // (se usa la cuota por cuenta, comportamiento actual y seguro). Esto evita el
  // auto-DoS de banear la IP del edge compartida. Al ponerlo en "1"/"N" (tras
  // verificar), se ARMA toda la defensa por IP. Ver isIpDefenseArmed.
  TRUST_PROXY: z.string().default("false"),

  /**
   * Habilita el endpoint TEMPORAL de diagnóstico GET /api/debug/ip (deny-by-default).
   * Sirve para que el DUEÑO verifique en prod qué IP ve la app (req.ip), el contenido
   * de X-Forwarded-For / X-Real-IP y el efecto de TRUST_PROXY, ANTES de confiar en la
   * defensa por IP. Apagado ("false") el endpoint responde 404 (no revela su existencia).
   * Activar solo el tiempo necesario para medir y volver a apagar. Default: "false".
   */
  IP_DEBUG_ENABLED: z.string().default("false"),

  /**
   * Intentos SOBRE la cuota diaria por IP (cuenta demo) para EMITIR ADVERTENCIA
   * (log + Sentry, sin banear todavía). Etapa "advertir" del flujo advertir→bloquear.
   * Default: 10.
   */
  ABUSE_IP_WARN_THRESHOLD: z.coerce.number().int().positive().default(10),

  /**
   * Intentos SOBRE la cuota diaria por IP para BANEAR la IP (escribir banned_ips).
   * Etapa "bloquear". Debe ser > ABUSE_IP_WARN_THRESHOLD. Default: 30.
   * Un humano se detiene al ver el 429; un bot sigue hasta cruzar este umbral.
   */
  ABUSE_IP_BAN_THRESHOLD: z.coerce.number().int().positive().default(30),

  /**
   * Duración del ban de IP en horas. Default: 6. Más largo que el ban por cuenta
   * (2h) porque rotar de IP es más costoso para el atacante que cambiar de cuenta.
   */
  ABUSE_IP_BAN_HOURS: z.coerce.number().int().positive().default(6),

  /**
   * TTL (ms) del caché en memoria del IpBanGuard. Evita una query a banned_ips en
   * CADA request (importante en la Nano de Koyeb). El caché es por proceso y se
   * pierde en cold start → la fuente de verdad es la DB. Default: 30000 (30 s).
   */
  IP_BAN_CACHE_TTL_MS: z.coerce.number().int().positive().default(30_000),

  // ── CAPTCHA step-up: renovación de cuota con Cloudflare Turnstile ─────────────
  //
  // En vez de cortar con 429 al agotar la cuota diaria de búsqueda, el frontend
  // muestra un desafío Turnstile y llama a POST /api/quota/verify-captcha. Si el
  // token es válido, se RENUEVA la cuota: el techo efectivo sube un bloque
  // (= límite base del usuario) hasta CAPTCHA_RENEWAL_MAX veces por día.
  // Un humano resuelve el desafío y sigue; un bot que no pasa Turnstile queda topado.

  /**
   * Secret key de Cloudflare Turnstile (del panel, junto a la site key pública).
   * SECRET — solo backend, nunca al cliente. Se usa en el siteverify server-side.
   * OPCIONAL: si falta, POST /api/quota/verify-captcha responde 503 (no configurado)
   * y el frontend simplemente no ofrece el step-up (el 429 sigue cortando como hoy).
   */
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),

  /**
   * Endpoint de verificación de Turnstile (siteverify). Default oficial de Cloudflare.
   */
  TURNSTILE_VERIFY_URL: z
    .string()
    .url()
    .default("https://challenges.cloudflare.com/turnstile/v0/siteverify"),

  /**
   * Máximo de renovaciones de cuota por CAPTCHA en un día (por cuenta, o por
   * cuenta+IP en demo con defensa por IP armada). Default: 5.
   * Con base demo 80: hasta 80×(1+5)=480 búsquedas/día resolviendo CAPTCHAs.
   * Un bot que automatizara Turnstile seguiría topado en este múltiplo.
   */
  CAPTCHA_RENEWAL_MAX: z.coerce.number().int().positive().default(5),

  // ── EHR-lite — KEYRING multi-clave para ROTACIÓN (opcional) ─────────────────
  // Permite tener varias claves a la vez para rotar SIN perder datos: la clave
  // de mayor versión es la ACTIVA (cifra lo nuevo); todas se usan para descifrar
  // según el `enc_version` de cada registro.
  // FORMATO: lista separada por comas de "version:hexkey", ej.:
  //   "1:aaaa...(64),2:bbbb...(64)"
  // Si se define, TIENE PRECEDENCIA sobre PATIENT_ENCRYPTION_KEY (que equivale a
  // la versión 1). Para una rotación: añade la v2 aquí, corre el script de
  // rotación, y opcionalmente retira la v1 cuando ya no queden registros en v1.
  PATIENT_ENCRYPTION_KEYS: z
    .string()
    .regex(
      /^\d+:[0-9a-fA-F]{64}(,\d+:[0-9a-fA-F]{64})*$/,
      "PATIENT_ENCRYPTION_KEYS debe ser una lista 'version:hexkey' separada por comas (cada clave 64 chars hex).",
    )
    .optional(),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/**
 * Parsea y valida las variables de entorno de la API.
 * @returns variables validadas y tipadas
 * @throws ZodError si alguna variable requerida es inválida o falta (ej. SUPABASE_URL, CULQI_SECRET_KEY)
 */
export function loadApiEnv(): ApiEnv {
  return apiEnvSchema.parse(process.env);
}
