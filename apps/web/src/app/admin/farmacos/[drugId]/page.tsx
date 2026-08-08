/**
 * Proponer cambios a un fármaco en producción.
 *
 * Server Component: carga la ficha actual del fármaco y, si el revisor ya tiene
 * una propuesta PENDIENTE sobre él, precarga su contenido. Delega la edición al
 * Client Component ProposalEditor (envía a POST /api/admin/proposals).
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { Drug, DrugFichaContent } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { getDrugById } from "@/lib/drug-api";
import { listMyDrugProposals } from "@/lib/admin-api";
import { ProposalEditor } from "@/components/admin/ProposalEditor";

/** Props de la página de propuesta sobre un fármaco. */
interface ProposeDrugPageProps {
  params: { drugId: string };
}

/**
 * Extrae el contenido editable (DrugFichaContent) de un fármaco.
 *
 * @param drug fármaco cargado desde la API
 * @returns el contenido de ficha con arrays garantizados
 */
function drugToFichaContent(drug: Drug): DrugFichaContent {
  return {
    mechanism: drug.mechanism ?? null,
    indications: Array.isArray(drug.indications) ? drug.indications : [],
    contraindications: Array.isArray(drug.contraindications)
      ? drug.contraindications
      : [],
    adverse_effects: Array.isArray(drug.adverse_effects)
      ? drug.adverse_effects
      : [],
    posology: drug.posology ?? null,
    interactions_text: drug.interactions_text ?? null,
    pregnancy_category: drug.pregnancy_category ?? null,
    lactation_safety: drug.lactation_safety ?? null,
    // Estructurado (CIMA) — se precarga para que el revisor edite ese modelo.
    adverse_effect_groups: drug.adverse_effect_groups,
    posology_sections: drug.posology_sections,
    pregnancy: drug.pregnancy,
    lactation: drug.lactation,
  };
}

/**
 * Página de propuesta de cambios sobre un fármaco en producción.
 *
 * @param props params con el drugId
 * @returns el editor de propuesta precargado
 */
export default async function ProposeDrugPage({
  params,
}: ProposeDrugPageProps): Promise<JSX.Element> {
  const { drugId } = params;

  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // Carga la ficha actual y las propuestas propias en paralelo.
  const [drug, myProposals] = await Promise.all([
    getDrugById(drugId, session.access_token),
    listMyDrugProposals(session.access_token).catch(() => []),
  ]);

  if (!drug) {
    notFound();
  }

  // Si el revisor ya tiene una propuesta PENDIENTE sobre este fármaco, precarga
  // su contenido y nota; si no, parte de la ficha actual en producción.
  const existing = myProposals.find(
    (p) => p.drug_id === drug.id && p.status === "pending",
  );
  const initialContent = existing
    ? existing.content
    : drugToFichaContent(drug);
  const initialNote = existing?.reviewer_note ?? null;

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
            {drug.generic_name}
          </h1>
          <p className="text-sm text-text-muted">
            {existing
              ? "Tienes una propuesta pendiente sobre este fármaco — edítala y reenvía."
              : "Propón cambios a la ficha de este fármaco en producción."}
          </p>
        </div>
      </div>

      <ProposalEditor
        mode="edit"
        drugId={drug.id}
        initialContent={initialContent}
        initialNote={initialNote}
      />
    </div>
  );
}
