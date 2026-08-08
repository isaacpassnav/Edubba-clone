/**
 * Layout de la sección Pacientes (EHR-lite) de Edubba.
 *
 * Server Component: aplica el gate de acceso al módulo `mental_health` mediante
 * `requireModuleAccess`. Si el usuario no tiene acceso, redirige a `/app`; sin
 * sesión, redirige a `/login`.
 *
 * Los datos de esta sección son de categoría especial (salud, Ley N° 29733);
 * el gate impide que usuarios sin el módulo clínico correspondiente accedan.
 */

import type { ReactNode } from "react";
import { requireStaffAccess } from "@/lib/module-gate";
import { AppHeader } from "@/components/layout/AppHeader";

/** Props del layout. */
interface PacientesLayoutProps {
  children: ReactNode;
}

/**
 * Layout con gate de acceso para la sección Pacientes (EHR-lite).
 *
 * @param props nodo hijo del árbol React (páginas de pacientes)
 * @returns el layout con header propio, o redirige si sin acceso
 */
export default async function PacientesLayout({
  children,
}: PacientesLayoutProps): Promise<JSX.Element> {
  // BETA INTERNA: solo admin/revisor mientras el módulo está en implementación.
  await requireStaffAccess();

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      {/* Contenido de la sección */}
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
