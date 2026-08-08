/**
 * Layout de gate para la ruta `/casos`.
 *
 * Server Component: verifica que el usuario tenga acceso al módulo Casos
 * antes de renderizar cualquier contenido. Redirige a `/app` si el plan
 * del usuario no incluye acceso (estudiante sin trial activo).
 *
 * Regla de acceso:
 *   - trial activo (`is_trial === true`) → permitido (acceso total durante el trial).
 *   - plan `profesional` o `ilimitado` → permitido.
 *   - plan `estudiante` o trial expirado → redirect a `/app`.
 *   - sin sesión → redirect a `/login`.
 *
 * La `casos/page.tsx` ya incluye su propio `AppHeader`; este layout solo gatea
 * y pasa `children` sin envolver con header adicional para evitar duplicados.
 */

import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import type { MeResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";

/** Props del layout de gate. */
interface CasosLayoutProps {
  /** Contenido de la ruta `/casos` o sus sub-rutas. */
  children: ReactNode;
}

/**
 * Layout server de la ruta `/casos`.
 *
 * Falla cerrado (fail-closed): cualquier error de red o de sesión
 * redirige al destino más seguro.
 *
 * @param props children de la ruta
 * @returns los children envueltos si el acceso está autorizado
 */
export default async function CasosLayout({
  children,
}: CasosLayoutProps): Promise<JSX.Element> {
  // 1. Obtener sesión desde las cookies del servidor.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Consultar /api/me para verificar plan e is_trial (fuente de verdad).
  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  let hasAccess = false;

  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Accept: "application/json",
      },
      // Sin caché: cambios de plan deben reflejarse de inmediato.
      cache: "no-store",
    });

    if (response.ok) {
      const me = (await response.json()) as MeResponse;
      // Acceso permitido: trial activo, profesional o ilimitado.
      // BYPASS de rol: revisores/admins acceden para inspeccionar en Modo revisión.
      hasAccess =
        me.is_trial === true ||
        me.plan === "profesional" ||
        me.plan === "ilimitado" ||
        me.is_admin === true ||
        me.is_reviewer === true;
    }
  } catch {
    // Error de red → denegar acceso (fail-closed).
    hasAccess = false;
  }

  if (!hasAccess) {
    // Sin acceso: volver a la app principal.
    redirect("/app");
  }

  // Acceso concedido: renderizar el contenido (page.tsx ya incluye AppHeader).
  return <>{children}</>;
}
