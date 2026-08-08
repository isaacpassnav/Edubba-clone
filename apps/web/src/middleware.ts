/**
 * Middleware de Next.js para gestión de sesión y protección de rutas.
 *
 * Responsabilidades:
 *   1. Refresca el token de acceso de Supabase en cada solicitud protegida.
 *   2. Redirige a `/login` si se accede a una ruta protegida sin sesión.
 *   3. Redirige a `/app` si se accede a `/login` o `/registro` con sesión activa.
 *
 * La landing `/` queda PÚBLICA y no requiere autenticación.
 * Los assets estáticos, chunks de Next.js y las rutas de API se excluyen
 * del matcher para no interferir con el pipeline de archivos estáticos.
 */

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

/**
 * Rutas que requieren sesión activa. Si el usuario no está autenticado se le
 * redirige a `/login` preservando la URL de destino en `?next=`.
 */
const PROTECTED_PATHS: readonly string[] = [
  "/app",
  "/interacciones",
  "/calculadoras",
  "/medicamento",
  "/config",
  "/escalas",
  "/psicofarmacos",
  "/casos",
  // Panel de administración — el chequeo de rol (is_admin | is_reviewer) lo aplica
  // el layout server de /admin; el middleware solo verifica que haya sesión activa.
  "/admin",
];

/**
 * Rutas de autenticación. Si el usuario YA tiene sesión se le redirige a
 * `/app` para evitar que acceda al login/registro innecesariamente.
 */
const AUTH_PATHS: readonly string[] = ["/login", "/registro"];

/**
 * Comprueba si el pathname comienza por alguno de los prefijos de la lista.
 *
 * @param pathname ruta de la solicitud
 * @param paths lista de prefijos a comprobar
 * @returns `true` si el pathname coincide con algún prefijo
 */
function matchesPaths(pathname: string, paths: readonly string[]): boolean {
  return paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/**
 * Middleware principal. Refresca la sesión y aplica las reglas de redirección.
 *
 * @param request solicitud entrante de Next.js
 * @returns la respuesta con sesión actualizada, o una redirección
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  // Refresca la sesión en cada solicitud que pase por el matcher.
  const { response, user } = await updateSession(request);

  const isAuthenticated = user !== null;

  // Ruta protegida sin sesión → redirige a /login con destino para volver.
  if (matchesPaths(pathname, PROTECTED_PATHS) && !isAuthenticated) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Ruta de auth con sesión activa → redirige a /app directamente.
  if (matchesPaths(pathname, AUTH_PATHS) && isAuthenticated) {
    return NextResponse.redirect(new URL("/app", request.url));
  }

  return response;
}

/**
 * Configuración del matcher.
 *
 * Excluye:
 *   - `_next/static` y `_next/image`: assets generados por Next.js.
 *   - `favicon.ico`, `icon.svg`, `manifest.webmanifest`: archivos estáticos raíz.
 *   - Archivos con extensión (imágenes, fuentes, etc.) en la raíz o sub-rutas.
 *
 * Incluye (implícitamente) todas las rutas de páginas y la ruta `/api/*`
 * de route handlers que deban conocer la sesión.
 */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|otf|eot)).*)",
  ],
};
