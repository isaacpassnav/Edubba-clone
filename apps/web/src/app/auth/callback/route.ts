/**
 * Route Handler `/auth/callback` — canje del código de verificación de Supabase.
 *
 * Supabase Auth envía al usuario un email con un enlace que incluye un
 * parámetro `?code=<code>`. Este handler:
 *   1. Extrae el `code` de la query string.
 *   2. Lo canjea por una sesión válida con `exchangeCodeForSession`.
 *   3. Redirige a la URL indicada en `?next=` (o a `/app` por defecto).
 *   4. En caso de error (código inválido / expirado), redirige a `/login`
 *      con `?error=verification_failed` para mostrar el mensaje apropiado.
 *
 * Compatible con verificación de email al registrarse, restablecimiento de
 * contraseña y "magic link" (si se activa en el futuro).
 */

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeRelativePath } from "@/lib/validation";

/**
 * Maneja el callback de Supabase Auth (GET).
 *
 * @param request solicitud entrante con los parámetros `code` y opcionalmente `next`
 * @returns redirección a `/app` si el canje fue exitoso, o a `/login?error=...`
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // `next` permite redirigir al destino original tras la verificación.
  // Se pasa crudo a `safeRelativePath`; el fallback lo aplica ella.
  const next = searchParams.get("next");

  // Si no hay código, redirigimos al login con error.
  if (!code) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", "verification_failed");
    return NextResponse.redirect(loginUrl);
  }

  const supabase = createClient();

  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    // Código inválido o expirado: redirigir al login con error visible.
    console.error("[Edubba] exchangeCodeForSession falló:", error.message);
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", "verification_failed");
    return NextResponse.redirect(loginUrl);
  }

  // Canje exitoso: redirigir al destino.
  // `safeRelativePath` rechaza URLs protocol-relative (//evil.com) y escapes
  // de barra (/\evil.com) que burlarían un simple `startsWith("/")`.
  const safeNext = safeRelativePath(next);
  return NextResponse.redirect(new URL(safeNext, origin));
}
