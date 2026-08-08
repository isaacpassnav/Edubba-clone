/**
 * Header fino para las páginas de autenticación (`/login`, `/registro`).
 *
 * Server Component: lee la sesión de Supabase en el servidor para decidir el
 * destino del wordmark Edubba:
 *   - Sin sesión → landing de marketing (`/`).
 *   - Con sesión → la app/diccionario (`/app`). Si el usuario ya está en `/app`,
 *     Next.js simplemente recarga la ruta (no hay navegación externa).
 *
 * Replica el estilo del header de la landing ("Clinical Minimal": sticky,
 * border inferior, fondo translúcido con blur). Incluye un enlace "Conocer más"
 * que apunta a la sección de features de la landing.
 */

import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

/**
 * Header de las páginas de auth con el wordmark Edubba y "Conocer más".
 *
 * El destino del wordmark depende de si hay una sesión activa: a `/app` cuando
 * el usuario está autenticado (tiene acceso al diccionario), o a `/` (landing)
 * cuando no lo está.
 *
 * @returns el header de las páginas de autenticación
 */
export async function AuthHeader(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Usuario logueado → diccionario; anónimo → landing de marketing.
  const homeHref = user ? "/app" : "/";

  return (
    <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Link
          href={homeHref}
          className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Edubba
        </Link>
        <nav aria-label="Acciones principales" className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/#features"
            className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Conocer más
          </Link>
        </nav>
      </div>
    </header>
  );
}
