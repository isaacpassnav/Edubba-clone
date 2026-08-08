/**
 * Layout del panel de administración de Edubba.
 *
 * Server Component con gate de roles: verifica sesión Supabase y llama a
 * `/api/me` para confirmar `is_admin` o `is_reviewer`. Sin ninguno de los dos
 * redirige a `/app`; sin sesión redirige a `/login`.
 *
 * No reutiliza `AppHeader` (navegación clínica) para mantener el contexto visual
 * del panel separado. Muestra un header administrativo simple.
 */

import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Shield } from "lucide-react";
import type { MeResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";

/** Props del layout de administración. */
interface AdminLayoutProps {
  children: ReactNode;
}

/**
 * Obtiene el perfil completo del usuario autenticado desde el servidor.
 * Devuelve null si no hay sesión o si el fetch a /api/me falla.
 *
 * @param token token de acceso de Supabase
 * @returns perfil del usuario o null
 */
async function fetchMe(token: string): Promise<MeResponse | null> {
  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as MeResponse;
  } catch {
    return null;
  }
}

/**
 * Layout protegido del panel de administración.
 *
 * @param props nodo hijo del árbol React (páginas del admin)
 * @returns el layout con header de admin, o redirige si sin acceso
 */
export default async function AdminLayout({
  children,
}: AdminLayoutProps): Promise<JSX.Element> {
  // 1. Verificar sesión activa.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Obtener perfil y verificar roles.
  const profile = await fetchMe(session.access_token);

  const hasAccess =
    profile !== null && (profile.is_admin || profile.is_reviewer);

  if (!hasAccess) {
    redirect("/app");
  }

  // 3. Determinar etiqueta del rol para el header.
  const roleLabel =
    profile?.is_admin === true ? "Super Admin" : "Médico Revisor";

  const userName = profile?.full_name ?? profile?.email ?? "Admin";

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Header administrativo — más compacto que el header clínico. */}
      <header
        className="flex items-center justify-between gap-4 border-b border-border bg-surface px-4 py-3 sm:px-6"
        role="banner"
      >
        {/* Wordmark del panel */}
        <div className="flex items-center gap-3">
          <Shield
            aria-hidden={true}
            className="h-5 w-5 text-primary"
          />
          <span className="font-display text-base font-semibold tracking-tight text-text">
            Edubba{" "}
            <span className="text-text-muted">· Admin</span>
          </span>
        </div>

        {/* Acciones del header */}
        <div className="flex items-center gap-3">
          {/* Volver a la app clínica */}
          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Volver a la aplicación clínica"
          >
            <ArrowLeft aria-hidden={true} className="h-4 w-4" />
            Volver a la app
          </Link>

          {/* Información del usuario y su rol */}
          <div
            className="hidden items-center gap-2 sm:flex"
            aria-label={`Usuario: ${userName}, rol: ${roleLabel}`}
          >
            <span className="text-sm text-text-muted">{userName}</span>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {roleLabel}
            </span>
          </div>
        </div>
      </header>

      {/* Contenido de las páginas de admin */}
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
