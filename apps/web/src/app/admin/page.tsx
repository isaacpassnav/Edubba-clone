/**
 * Dashboard del panel de administración de Edubba (hub de revisión).
 *
 * Server Component dropdown-first: NO muestra módulos hasta que el revisor/admin
 * elige uno en el desplegable (HubModulePicker), que navega a su hub dentro de
 * /admin (mantiene el header admin).
 *
 * Excepción: el super admin ve un acceso a su "Cola de propuestas" (su flujo de
 * trabajo, no un módulo a revisar).
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, ClipboardList, GitPullRequestArrow, MessageSquare, MousePointerClick, Syringe } from "lucide-react";
import type { MeResponse, DrugProposalItem } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";
import { listDrugProposals } from "@/lib/admin-api";
import { HubModulePicker } from "@/components/admin/HubModulePicker";

/**
 * Obtiene el perfil del usuario autenticado desde el servidor.
 *
 * @param token token de acceso de Supabase
 * @returns perfil del usuario o null
 */
async function fetchMe(token: string): Promise<MeResponse | null> {
  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as MeResponse;
  } catch {
    return null;
  }
}

/**
 * Página principal del panel de administración (hub de revisión).
 *
 * @returns el dashboard con el selector de módulo
 */
export default async function AdminPage(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  const profile = await fetchMe(session.access_token);
  const isAdmin = profile?.is_admin ?? false;
  const isReviewer = profile?.is_reviewer ?? false;
  const userName = profile?.full_name?.split(" ")[0] ?? "Admin";

  // Propuestas pendientes — solo relevante para el super admin (AdminGuard).
  let pendingProposals: DrugProposalItem[] = [];
  if (isAdmin) {
    pendingProposals = await listDrugProposals(
      session.access_token,
      "pending",
    ).catch(() => []);
  }
  const pendingCount = pendingProposals.length;

  const greeting = isAdmin
    ? `Bienvenido, ${userName}. Elige un módulo para revisar.`
    : isReviewer
      ? `Hola, ${userName}. Elige un módulo y propón tus cambios; el administrador los revisa.`
      : `Hola, ${userName}.`;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      {/* Encabezado */}
      <div className="mb-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Panel de Revisión
        </h1>
        <p className="mt-1 text-sm text-text-muted">{greeting}</p>
      </div>

      {/* Selector de módulo — punto de entrada único */}
      <div className="flex flex-col items-start gap-4 rounded-2xl border border-border bg-surface p-6">
        {(isAdmin || isReviewer) && <HubModulePicker />}
        <p className="flex items-center gap-2 text-sm text-text-muted">
          <MousePointerClick aria-hidden={true} className="h-4 w-4 shrink-0" />
          Selecciona un módulo del desplegable para empezar a revisar.
        </p>
      </div>

      {/* Acceso a la revisión del calendario de vacunación — admin y revisor */}
      {(isAdmin || isReviewer) && (
        <Link
          href="/admin/vacunacion"
          className="group mt-4 flex items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Calendario de vacunación — revisión de entradas y notas internas"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <Syringe aria-hidden={true} className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1">
            <h2 className="font-display text-base font-semibold text-text">
              Calendario de vacunación
            </h2>
            <p className="mt-0.5 text-sm text-text-muted">
              Revisa las entradas del esquema con sus notas internas y banderas de
              curación (no visibles al usuario).
            </p>
          </div>
          <ChevronRight
            aria-hidden={true}
            className="h-5 w-5 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      )}

      {/* Acceso del super admin a su cola de propuestas */}
      {isAdmin && (
        <>
        <Link
          href="/admin/proposals"
          className="group mt-4 flex items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={`Cola de propuestas — ${pendingCount} pendientes`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <GitPullRequestArrow aria-hidden={true} className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-text">
                Cola de Propuestas
              </h2>
              {pendingCount > 0 && (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-400">
                  {pendingCount} pendiente{pendingCount !== 1 ? "s" : ""}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-text-muted">
              Revisa las propuestas de los revisores: apruébalas (se aplican al
              fármaco) o recházalas.
            </p>
          </div>
          <ChevronRight
            aria-hidden={true}
            className="h-5 w-5 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5"
          />
        </Link>

        {/* Acceso al panel de feedback y soporte */}
        <Link
          href="/admin/feedback"
          className="group mt-4 flex items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Feedback y soporte — comentarios y reportes de usuarios"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <MessageSquare aria-hidden={true} className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1">
            <h2 className="font-display text-base font-semibold text-text">
              Feedback y soporte
            </h2>
            <p className="mt-0.5 text-sm text-text-muted">
              Revisa los bugs, sugerencias y calificaciones enviadas por los usuarios.
            </p>
          </div>
          <ChevronRight
            aria-hidden={true}
            className="h-5 w-5 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5"
          />
        </Link>

        {/* Acceso al panel de solicitudes de prueba */}
        <Link
          href="/admin/solicitudes"
          className="group mt-4 flex items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Solicitudes de prueba — accesos individuales solicitados vía formulario público"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <ClipboardList aria-hidden={true} className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1">
            <h2 className="font-display text-base font-semibold text-text">
              Solicitudes de prueba
            </h2>
            <p className="mt-0.5 text-sm text-text-muted">
              Gestiona los accesos de prueba individuales solicitados desde la web.
            </p>
          </div>
          <ChevronRight
            aria-hidden={true}
            className="h-5 w-5 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5"
          />
        </Link>
        </>
      )}
    </div>
  );
}
