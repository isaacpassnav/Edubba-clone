/**
 * Layout de la sección Escalas de Edubba.
 *
 * Server Component: verifica que exista sesión activa (el middleware ya protege
 * las rutas autenticadas, pero el layout lo confirma explícitamente).
 *
 * Escalas es un módulo BASELINE: accesible a todos los planes pagados y a
 * usuarios en trial. NO requiere el módulo `mental_health` (cambio Fase 1).
 * Psicofármacos sigue gateado por `mental_health` en su propio layout.
 *
 * Header: `AppHeader` unificado (wordmark + accesos a módulos + usuario). La
 * navegación "hacia atrás" vive en el `main` de cada página de detalle.
 */

import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/layout/AppHeader";

/** Props del layout. */
interface EscalasLayoutProps {
  children: ReactNode;
}

/**
 * Layout de la sección Escalas — accesible a todos los planes.
 *
 * @param props nodo hijo del árbol React (páginas de escalas)
 * @returns el layout con header propio, o redirige a login si no hay sesión
 */
export default async function EscalasLayout({
  children,
}: EscalasLayoutProps): Promise<JSX.Element> {
  // Verificar sesión: sin sesión, redirigir al login.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      {/* Contenido de la sección */}
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
