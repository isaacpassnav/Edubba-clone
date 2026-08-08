"use client";

/**
 * ProposalsQueue — cola interactiva de propuestas de fármaco para el super admin.
 *
 * Muestra cada propuesta (edit o new_drug) con su contenido propuesto, el revisor
 * autor y su nota, y permite Aprobar (aplica al fármaco / lo crea) o Rechazar.
 * Las propuestas resueltas se retiran de la lista de forma optimista.
 */

import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  GitPullRequestArrow,
  Loader2,
  Pill,
  Trash2,
} from "lucide-react";
import type { DrugFichaContent, DrugProposalItem } from "@medex/types";
import { resolveDrugProposal } from "@/lib/admin-api";

/** Props de la cola de propuestas. */
interface ProposalsQueueProps {
  /** Propuestas pendientes iniciales (cargadas en el servidor). */
  initialProposals: DrugProposalItem[];
}

/**
 * Vista compacta del contenido propuesto de una ficha.
 *
 * @param props el contenido propuesto
 * @returns el detalle del contenido
 */
function ProposedContent({ content }: { content: DrugFichaContent }): JSX.Element {
  const groups = content.adverse_effect_groups ?? null;
  const sections = content.posology_sections ?? null;

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border bg-surface-elevated p-4 text-sm">
      {content.mechanism && <Field label="Mecanismo" value={content.mechanism} />}

      {/* Posología: estructurada por población si existe, si no la plana. */}
      {sections && sections.length > 0 ? (
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
            Posología (por población)
          </p>
          <div className="mt-0.5 space-y-1">
            {sections.map((s, i) => (
              <p key={i} className="text-text">
                <span className="font-medium">{s.population}:</span> {s.text}
              </p>
            ))}
          </div>
        </div>
      ) : (
        content.posology && <Field label="Posología" value={content.posology} />
      )}

      {content.interactions_text && (
        <Field label="Interacciones" value={content.interactions_text} />
      )}

      {content.indications.length > 0 && (
        <ListField label="Indicaciones" items={content.indications} />
      )}
      {content.contraindications.length > 0 && (
        <ListField label="Contraindicaciones" items={content.contraindications} />
      )}

      {/* Efectos adversos: agrupados si existe estructura, si no la lista plana. */}
      {groups && groups.length > 0 ? (
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
            Efectos adversos (por sistema)
          </p>
          <div className="mt-0.5 space-y-2">
            {groups.map((g, gi) => (
              <div key={gi}>
                <p className="font-medium text-text">{g.system}</p>
                <ul className="ml-4 list-disc space-y-0.5 text-text">
                  {g.effects.map((e, ei) => (
                    <li key={ei}>
                      {e.description}{" "}
                      <span className="text-text-muted">
                        ({e.frequency.replace(/_/g, " ")}
                        {e.serious ? ", grave" : ""})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ) : (
        content.adverse_effects.length > 0 && (
          <ListField
            label="Efectos adversos"
            items={content.adverse_effects.map(
              (e) => `${e.description} (${e.classification})`,
            )}
          />
        )
      )}

      {/* Embarazo/lactancia: estructurados si existen, si no los planos. */}
      {content.pregnancy || content.lactation ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {content.pregnancy && <Field label="Embarazo" value={content.pregnancy} />}
          {content.lactation && <Field label="Lactancia" value={content.lactation} />}
        </div>
      ) : (
        (content.pregnancy_category || content.lactation_safety) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {content.pregnancy_category && (
              <Field label="Embarazo" value={content.pregnancy_category} />
            )}
            {content.lactation_safety && (
              <Field label="Lactancia" value={content.lactation_safety} />
            )}
          </div>
        )
      )}
    </div>
  );
}

/** Campo de texto del detalle. */
function Field({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <p className="mt-0.5 whitespace-pre-wrap text-text">{value}</p>
    </div>
  );
}

/** Campo de lista del detalle. */
function ListField({
  label,
  items,
}: {
  label: string;
  items: string[];
}): JSX.Element {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <ul className="mt-0.5 list-inside list-disc space-y-0.5 text-text">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Cola de propuestas con acciones de resolución.
 *
 * @param props propuestas iniciales
 * @returns la cola interactiva
 */
export function ProposalsQueue({
  initialProposals,
}: ProposalsQueueProps): JSX.Element {
  const [proposals, setProposals] =
    useState<DrugProposalItem[]>(initialProposals);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  /**
   * Resuelve una propuesta (aprobar o rechazar) con retirada optimista.
   *
   * @param proposal la propuesta
   * @param status decisión
   */
  async function handleResolve(
    proposal: DrugProposalItem,
    status: "approved" | "rejected",
  ): Promise<void> {
    if (status === "approved") {
      const ok = window.confirm(
        proposal.kind === "new_drug"
          ? `¿Aprobar y crear el fármaco "${proposal.drug_name ?? ""}"?`
          : `¿Aprobar? Se aplicarán los cambios a "${proposal.drug_name ?? "el fármaco"}".`,
      );
      if (!ok) return;
    }
    setBusyId(proposal.id);
    setErrors((prev) => {
      const next = { ...prev };
      delete next[proposal.id];
      return next;
    });
    try {
      await resolveDrugProposal(proposal.id, { status, admin_note: null });
      setProposals((prev) => prev.filter((p) => p.id !== proposal.id));
    } catch {
      setErrors((prev) => ({
        ...prev,
        [proposal.id]: "No se pudo resolver la propuesta. Inténtalo de nuevo.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  if (proposals.length === 0) {
    return (
      <div
        className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface px-6 py-16 text-center"
        role="status"
      >
        <Check aria-hidden={true} className="h-10 w-10 text-text-muted" />
        <div>
          <p className="font-medium text-text">Cola vacía</p>
          <p className="mt-1 text-sm text-text-muted">
            No hay propuestas pendientes en este momento.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ul className="space-y-3" aria-label="Propuestas pendientes">
      {proposals.map((p) => {
        const busy = busyId === p.id;
        const open = openId === p.id;
        const isNew = p.kind === "new_drug";
        return (
          <li
            key={p.id}
            className="rounded-2xl border border-border bg-surface p-5"
          >
            {/* Cabecera */}
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${
                  isNew
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-blue-500/15 text-blue-400"
                }`}
              >
                {isNew ? (
                  <Pill aria-hidden={true} className="h-3 w-3" />
                ) : (
                  <GitPullRequestArrow aria-hidden={true} className="h-3 w-3" />
                )}
                {isNew ? "Fármaco nuevo" : "Editar"}
              </span>
              <span className="font-medium text-text">
                {p.drug_name ?? "—"}
              </span>
              {p.reviewer_label && (
                <span className="text-xs text-text-muted">
                  por {p.reviewer_label}
                </span>
              )}
            </div>

            {/* Nota del revisor */}
            {p.reviewer_note && (
              <p className="mt-2 rounded-lg border border-blue-500/20 bg-blue-500/10 px-3 py-2 text-sm text-text">
                {p.reviewer_note}
              </p>
            )}

            {/* Toggle de detalle */}
            <button
              type="button"
              onClick={() => setOpenId(open ? null : p.id)}
              className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-expanded={open}
            >
              {open ? (
                <ChevronUp aria-hidden={true} className="h-4 w-4" />
              ) : (
                <ChevronDown aria-hidden={true} className="h-4 w-4" />
              )}
              {open ? "Ocultar contenido propuesto" : "Ver contenido propuesto"}
            </button>

            {open && <ProposedContent content={p.content} />}

            {/* Error */}
            {errors[p.id] && (
              <p role="alert" className="mt-2 text-sm text-red-400">
                {errors[p.id]}
              </p>
            )}

            {/* Acciones */}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleResolve(p, "rejected")}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-medium text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 aria-hidden={true} className="h-4 w-4" />
                )}
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => handleResolve(p, "approved")}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
                ) : (
                  <Check aria-hidden={true} className="h-4 w-4" />
                )}
                Aprobar
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
