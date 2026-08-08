/**
 * Layout de la sección Diagnósticos de Edubba.
 *
 * Server Component: aplica el gate de acceso de pago (`requirePaidAccess`).
 * Diagnósticos es un módulo de PAGO — solo plan profesional/ilimitado, trial
 * activo o staff (admin/revisor). Plan básico (estudiante/trial expirado) se
 * redirige a `/app`; sin sesión, a `/login`.
 *
 * El gating fino DENTRO del módulo (lente Salud mental por `mental_health`) se
 * aplica en la página cliente.
 *
 * Header: `AppHeader` unificado (wordmark + accesos a módulos + usuario).
 */

import type { ReactNode } from "react";
import { requirePaidAccess } from "@/lib/module-gate";
import { AppHeader } from "@/components/layout/AppHeader";

/** Props del layout de Diagnósticos. */
interface DiagnosticosLayoutProps {
  children: ReactNode;
}

/**
 * Layout de la sección Diagnósticos — solo planes de pago / staff.
 *
 * @param props nodo hijo del árbol React (páginas de diagnósticos)
 * @returns el layout con header propio, o redirige si sin acceso
 */
export default async function DiagnosticosLayout({
  children,
}: DiagnosticosLayoutProps): Promise<JSX.Element> {
  // Gate de pago — redirige si plan básico, sin acceso o sin sesión.
  await requirePaidAccess();

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      {/* Contenido de la sección */}
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
