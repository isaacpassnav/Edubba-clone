/**
 * Layout de la sección Psicofármacos de Edubba.
 *
 * Server Component: aplica el gate de acceso al módulo `mental_health` mediante
 * `requireModuleAccess`. Si el usuario no tiene acceso, redirige a `/app`; sin
 * sesión, redirige a `/login`.
 *
 * Header: `AppHeader` unificado (wordmark + accesos a módulos + usuario). La
 * navegación "hacia atrás" vive en el `main` de cada página de detalle.
 */

import type { ReactNode } from "react";
import { requireModuleAccess } from "@/lib/module-gate";
import { AppHeader } from "@/components/layout/AppHeader";

/** Props del layout. */
interface PsicofarmacosLayoutProps {
  children: ReactNode;
}

/**
 * Layout con gate de acceso para la sección Psicofármacos.
 *
 * @param props nodo hijo del árbol React (páginas de psicofármacos)
 * @returns el layout con header propio, o redirige si sin acceso
 */
export default async function PsicofarmacosLayout({
  children,
}: PsicofarmacosLayoutProps): Promise<JSX.Element> {
  // Gate de acceso — redirige si sin sesión o sin módulo.
  await requireModuleAccess("mental_health");

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      {/* Contenido de la sección */}
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
