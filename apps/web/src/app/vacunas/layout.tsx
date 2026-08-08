/**
 * Layout de la sección Fichas de Vacunas de Edubba.
 *
 * Server Component: gate de SESIÓN únicamente — accesible a TODO usuario
 * autenticado sin requisito de plan de pago (módulo baseline, igual que
 * el Calendario de Vacunación en /vacunacion).
 *
 * Patrón idéntico al de /vacunacion: sin sesión → redirige a /login;
 * con sesión → renderiza el layout con AppHeader unificado.
 */

import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/layout/AppHeader";

/** Props del layout de Fichas de Vacunas. */
interface VacunasLayoutProps {
  children: ReactNode;
}

/**
 * Layout de la sección Vacunas — accesible a todos los usuarios autenticados.
 *
 * @param props nodo hijo del árbol React (páginas del módulo vacunas)
 * @returns el layout con header propio, o redirige a /login si no hay sesión
 */
export default async function VacunasLayout({
  children,
}: VacunasLayoutProps): Promise<JSX.Element> {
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
