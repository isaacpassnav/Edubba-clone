import withPWAInit from "@ducanh2912/next-pwa";
import { withSentryConfig } from "@sentry/nextjs";

/**
 * Inicializador del plugin PWA (@ducanh2912/next-pwa, fork mantenido con
 * soporte para App Router de Next.js 14).
 *
 * - `dest: "public"`        → genera el service worker en /public (sw.js).
 * - `disable` en desarrollo → el SW SOLO corre en build de producción, así no
 *   interfiere con `next dev` (HMR) ni cachea chunks de desarrollo.
 * - `register: true`        → registra el SW automáticamente en el cliente.
 * - `cacheOnFrontEndNav`    → cachea recursos al navegar entre rutas (App Router).
 *
 * `workboxOptions.runtimeCaching`: además del precache del app shell, se define
 * una estrategia para las respuestas de la API de fármacos. La API vive en OTRO
 * origen (Koyeb en prod, localhost:3001 en dev), por eso el patrón matchea por
 * PATH (`/api/drugs/...`) sin atar el origen: cualquier host cuyo pathname
 * empiece por `/api/drugs/` cae en NetworkFirst, de modo que lo último buscado
 * (search y ficha por id) queda disponible offline.
 */
const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  cacheOnFrontEndNav: true,
  workboxOptions: {
    runtimeCaching: [
      {
        // Respuestas de GET /api/drugs/search y GET /api/drugs/:id.
        // urlPattern recibe la URL; matcheamos por pathname para ser
        // independientes del origen (Koyeb / localhost).
        urlPattern: ({ url }) => /\/api\/drugs\//.test(url.pathname),
        handler: "NetworkFirst",
        method: "GET",
        options: {
          cacheName: "medex-api-drugs",
          networkTimeoutSeconds: 5,
          expiration: {
            // Hasta 200 entradas de fármacos buscados, 7 días de validez.
            maxEntries: 200,
            maxAgeSeconds: 60 * 60 * 24 * 7,
          },
          cacheableResponse: {
            statuses: [0, 200],
          },
        },
      },
    ],
  },
});

/**
 * Content-Security-Policy (M2) — se introduce en modo **Report-Only** primero:
 * NO bloquea nada, solo reporta violaciones en la consola del navegador. Es la
 * forma segura de meter CSP a una app de pagos en vivo sin arriesgar romper
 * Supabase/Culqi. Cuando se confirme que no hay violaciones en prod, cambiar la
 * key del header a "Content-Security-Policy" (enforcing).
 *
 * Orígenes permitidos:
 * - script: self + inline/eval (Next hidrata con inline scripts) + Culqi Checkout V4.
 * - connect: self + Supabase (REST/auth/realtime wss) + API Koyeb + tokenización Culqi.
 * - frame: el iframe de Culqi Checkout.
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: https:",
  "font-src 'self' data: https:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.culqi.com https://challenges.cloudflare.com",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.koyeb.app https://api.culqi.com https://secure.culqi.com https://challenges.cloudflare.com",
  "frame-src https://checkout.culqi.com https://*.culqi.com https://challenges.cloudflare.com",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Paquetes internos del monorepo que Next transpila desde su código fuente TS.
  transpilePackages: ["@medex/ui", "@medex/types", "@medex/db"],

  /**
   * Headers de seguridad HTTP aplicados a todas las rutas.
   *
   * - X-Frame-Options: previene clickjacking embebiendo la app en un iframe externo.
   * - X-Content-Type-Options: impide que el navegador infiera el MIME type (MIME sniffing).
   * - Referrer-Policy: envía el origen solo a HTTPS del mismo origen; omite la URL
   *   completa en requests cross-origin (protege URLs que puedan contener tokens).
   * - Strict-Transport-Security: fuerza HTTPS por 2 años con preload (solo efecto en prod).
   * - Permissions-Policy: la app usa cámara (barcode) y micrófono (voz); geolocation no.
   *
   * @returns lista de reglas de headers para Next.js
   */
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=()",
          },
          {
            // M2: CSP en Report-Only (no bloquea; reporta violaciones a la
            // consola). Pasar a "Content-Security-Policy" cuando se verifique
            // que login (Supabase) y checkout (Culqi) no generan violaciones.
            key: "Content-Security-Policy-Report-Only",
            value: CSP_REPORT_ONLY,
          },
        ],
      },
    ];
  },
};

/**
 * Configuración de Sentry para el plugin de webpack.
 *
 * Funciona SIN org/project/authToken (sin subida de source maps); la captura de
 * errores en runtime es independiente de la subida de source maps.
 *
 * - `silent`              → silencia logs de build fuera de CI para no ensuciar
 *                           la salida de `next dev` / `next build` local.
 * - `widenClientFileUpload` → incluye archivos del directorio `.next/static` en la
 *                             subida de source maps (mejora stack traces en Sentry).
 * - `tunnelRoute`         → las peticiones del SDK al ingest de Sentry se tunelean
 *                           vía `/monitoring` (mismo origen), evitando que
 *                           ad-blockers descarten los eventos de error.
 *                           No requiere cambiar el CSP: connect-src 'self' ya cubre `/monitoring`.
 *
 * `org`, `project` y `authToken` son opcionales: si no están definidos, el plugin
 * no intenta subir source maps y no falla el build.
 *
 * @see https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/
 */
export default withSentryConfig(withPWA(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Solo se usa en CI para subir source maps; no requerido para captura en runtime.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Silencia logs de Sentry en builds locales; los muestra en CI.
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // Tuneliza eventos de Sentry a través de nuestra propia ruta /monitoring.
  tunnelRoute: "/monitoring",
});
