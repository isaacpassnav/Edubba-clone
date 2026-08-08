/**
 * Proponer un fármaco nuevo.
 *
 * Server Component mínimo: verifica sesión y delega al ProposalEditor en modo
 * "new" (envía a POST /api/admin/proposals con kind=new_drug). El admin lo
 * revisa y, al aprobar, se crea el fármaco.
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { DrugFichaContent } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { ProposalEditor } from "@/components/admin/ProposalEditor";

/** Ficha vacía inicial para un fármaco nuevo. */
const EMPTY_FICHA: DrugFichaContent = {
  mechanism: null,
  indications: [],
  contraindications: [],
  adverse_effects: [],
  posology: null,
  interactions_text: null,
  pregnancy_category: null,
  lactation_safety: null,
};

/**
 * Página de propuesta de fármaco nuevo.
 *
 * @returns el editor de propuesta en modo nuevo
 */
export default async function NewDrugProposalPage(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      {/* Navegación hacia atrás */}
      <div className="mb-6 flex items-center gap-3">
        <Link
          href="/admin/farmacos"
          className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Volver al hub de fármacos"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            Agregar fármaco
          </h1>
          <p className="text-sm text-text-muted">
            Propón un fármaco nuevo. El administrador lo revisa y, al aprobarlo, se
            crea en el catálogo.
          </p>
        </div>
      </div>

      <ProposalEditor mode="new" drugId={null} initialContent={EMPTY_FICHA} />
    </div>
  );
}
