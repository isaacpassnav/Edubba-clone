import { z } from "zod";

/**
 * Variables de entorno públicas de la app web (expuestas al cliente).
 * Solo claves NEXT_PUBLIC_*; nunca secrets server-side aquí.
 *
 * NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY son requeridas
 * desde que se activó Auth con Supabase (Fase 1 — Auth + Planes).
 *
 * NEXT_PUBLIC_CULQI_PUBLIC_KEY: clave pública de Culqi (pk_test_... / pk_live_...).
 * Es seguro exponerla en el cliente (por diseño de Culqi Checkout) — solo se usa
 * para tokenizar la tarjeta; NUNCA incluir la secret key aquí.
 *
 * Precios por tier e intervalo (solo display — el backend fija el monto real del cobro):
 * - NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_MONTHLY / _ANNUAL
 * - NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_MONTHLY / _ANNUAL
 * - NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_MONTHLY   / _ANNUAL
 * Todos en céntimos de PEN (ej. 2990 = S/ 29.90).
 */
const webEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:3001"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL debe ser una URL válida"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY es requerida"),
  /**
   * Clave pública de Culqi Checkout V4 (pk_test_... en sandbox, pk_live_... en producción).
   * Requerida para montar el widget de pago. Solo se usa en el cliente para tokenizar.
   */
  NEXT_PUBLIC_CULQI_PUBLIC_KEY: z.string().min(1, "NEXT_PUBLIC_CULQI_PUBLIC_KEY es requerida"),

  /**
   * DSN público de Sentry para captura de errores en el cliente (browser).
   * Es seguro exponerlo: solo identifica el proyecto en Sentry, no es un secret.
   *
   * OPCIONAL: si está ausente o vacío, el SDK de Sentry opera en modo no-op
   * (no captura ni envía nada). Esto permite desarrollar sin necesitar una cuenta
   * Sentry configurada.
   *
   * PII-SAFE: el SDK se inicializa con `sendDefaultPii: false`; este DSN no
   * otorga acceso a los datos de Sentry, solo permite ingestar eventos nuevos.
   *
   * @example "https://abc123@o0.ingest.sentry.io/000000"
   */
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),

  /**
   * Site key pública de Cloudflare Turnstile (CAPTCHA anti-bots).
   * Se obtiene en Cloudflare Dashboard → Turnstile → Add site (plan gratis disponible).
   *
   * OPCIONAL: si está ausente, el widget CAPTCHA no se renderiza y los formularios
   * de registro y login funcionan sin protección anti-bots. Útil en desarrollo o
   * antes de configurar Turnstile.
   *
   * SEGURIDAD: esta clave es pública por diseño (va en el HTML); la secret key
   * asociada NUNCA va aquí — se configura en Supabase Auth Settings:
   * Auth → Settings → Enable CAPTCHA protection → Provider: Turnstile → Secret key.
   *
   * @example "0x4AAAAAAA..."
   */
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),

  // --- Precios de display por tier × intervalo (céntimos PEN) ---
  // Los montos reales del cobro los fija el backend; estos son SOLO para mostrar en la UI.

  /** Plan Estudiante — mensual (2990 = S/ 29.90). */
  NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_MONTHLY: z.coerce
    .number()
    .int()
    .positive()
    .default(2990),
  /** Plan Estudiante — anual (29900 = S/ 299.00). */
  NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_ANNUAL: z.coerce
    .number()
    .int()
    .positive()
    .default(29900),
  /** Plan Profesional — mensual (4990 = S/ 49.90). */
  NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_MONTHLY: z.coerce
    .number()
    .int()
    .positive()
    .default(4990),
  /** Plan Profesional — anual (49900 = S/ 499.00). */
  NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_ANNUAL: z.coerce
    .number()
    .int()
    .positive()
    .default(49900),
  /** Plan Ilimitado — mensual (8990 = S/ 89.90). */
  NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_MONTHLY: z.coerce
    .number()
    .int()
    .positive()
    .default(8990),
  /** Plan Ilimitado — anual (89900 = S/ 899.00). */
  NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_ANNUAL: z.coerce
    .number()
    .int()
    .positive()
    .default(89900),
});

export type WebEnv = z.infer<typeof webEnvSchema>;

/**
 * Valida las variables de entorno públicas de la web.
 *
 * Usa `safeParse` para emitir un mensaje legible (qué variable falta y por qué)
 * en lugar del `ZodError` críptico que aparece como `at get error chunks/...`
 * durante el build de Vercel. Recordar: al ser `NEXT_PUBLIC_*`, estas variables
 * se incrustan en BUILD-TIME, por lo que deben existir en el entorno de build
 * (Vercel → Settings → Environment Variables), no solo en runtime.
 *
 * @returns variables validadas y tipadas
 * @throws Error con detalle de las variables inválidas/faltantes
 */
function loadWebEnv(): WebEnv {
  const parsed = webEnvSchema.safeParse({
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_CULQI_PUBLIC_KEY: process.env.NEXT_PUBLIC_CULQI_PUBLIC_KEY,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_MONTHLY: process.env.NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_MONTHLY,
    NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_ANNUAL: process.env.NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_ANNUAL,
    NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_MONTHLY: process.env.NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_MONTHLY,
    NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_ANNUAL: process.env.NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_ANNUAL,
    NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_MONTHLY: process.env.NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_MONTHLY,
    NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_ANNUAL: process.env.NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_ANNUAL,
  });

  if (!parsed.success) {
    const detalle = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(
      `[Edubba] Variables de entorno de la web inválidas o faltantes:\n${detalle}\n` +
        "Configurá NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY y " +
        "NEXT_PUBLIC_CULQI_PUBLIC_KEY en " +
        "Vercel → Settings → Environment Variables (Production, Preview y Development).",
    );
  }

  return parsed.data;
}

export const env: WebEnv = loadWebEnv();
