/**
 * Cola de propuestas de fármaco para el super admin.
 *
 * Server Component: verifica que el usuario sea super admin (los revisores no
 * acceden a la cola) y carga las propuestas pendientes. La interacción de
 * aprobar/rechazar la maneja el Client Component ProposalsQueue.
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import type { MeResponse, DrugProposalItem } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";
import { listDrugProposals } from "@/lib/admin-api";
import { ProposalsQueue } from "@/components/admin/ProposalsQueue";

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
 * Página de la cola de propuestas.
 *
 * @returns la lista de propuestas pendientes con acciones de resolución
 */
export default async function ProposalsPage(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // Solo el super admin gestiona la cola.
  const profile = await fetchMe(session.access_token);
  if (!profile?.is_admin) {
    redirect("/admin");
  }

  let proposals: DrugProposalItem[] = [];
  let loadError = false;
  try {
    proposals = await listDrugProposals(session.access_token, "pending");
  } catch {
    loadError = true;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      {/* Encabezado con navegación hacia atrás */}
      <div className="mb-6 flex items-center gap-3">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Volver al panel"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            Cola de Propuestas
          </h1>
          <p className="text-sm text-text-muted">
            {proposals.length > 0
              ? `${proposals.length} propuesta${proposals.length !== 1 ? "s" : ""} pendiente${proposals.length !== 1 ? "s" : ""}`
              : "Propuestas de los revisores sobre fármacos"}
          </p>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          <AlertTriangle aria-hidden={true} className="h-4 w-4 shrink-0" />
          Error al cargar las propuestas. Intenta recargar la página.
        </div>
      )}

      {!loadError && <ProposalsQueue initialProposals={proposals} />}
    </div>
  );
}
