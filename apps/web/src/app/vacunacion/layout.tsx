/**
 * Layout de la sección Calendario de Vacunación de Edubba.
 *
 * Server Component: gate de SESIÓN únicamente — accesible a TODO usuario
 * autenticado sin requisito de plan de pago (módulo baseline).
 *
 * Patrón idéntico al de /escalas: sin sesión → redirige a /login; con sesión →
 * renderiza el layout con AppHeader unificado.
 *
 * Segmento core: Enfermeros. También accesible a Farmacéuticos y Estudiantes.
 */

import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/layout/AppHeader";

/** Props del layout de Vacunación. */
interface VacunacionLayoutProps {
  children: ReactNode;
}

/**
 * Layout de la sección Vacunación — accesible a todos los usuarios autenticados.
 *
 * @param props nodo hijo del árbol React (páginas de vacunación)
 * @returns el layout con header propio, o redirige a /login si no hay sesión
 */
export default async function VacunacionLayout({
  children,
}: VacunacionLayoutProps): Promise<JSX.Element> {
  // Verificar sesión: sin sesión → redirigir al login.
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
