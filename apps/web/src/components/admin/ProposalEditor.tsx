"use client";

/**
 * ProposalEditor — editor de propuestas del revisor sobre fármacos.
 *
 * Edita en el MISMO formato que ve producción (modelo CIMA estructurado):
 *   - Efectos adversos agrupados por sistema/órgano (frecuencia + grave).
 *   - Posología por población.
 *   - Embarazo y Lactancia separados.
 * Mecanismo, indicaciones, contraindicaciones e interacciones siguen como texto
 * (campos planos). Combina ambos al enviar a `POST /api/admin/proposals`.
 *
 * Soporta `edit` (fármaco en producción) y `new` (proponer uno nuevo).
 */

import { useCallback, useMemo, useReducer, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Eye, Loader2, Pencil, Send } from "lucide-react";
import type { CreateDrugProposalRequest, DrugFichaContent } from "@medex/types";
import { createDrugProposal } from "@/lib/admin-api";
import { FichaPreview } from "@/components/admin/FichaPreview";
import {
  ArrayField,
  editorReducer,
  initEditorState,
  stateToFichaContent,
  TextField,
} from "@/components/admin/ficha-form";
import {
  AdverseGroupsEditor,
  initStructuredState,
  PosologySectionsEditor,
  PregnancyLactationEditor,
  structuredReducer,
  structuredToContent,
} from "@/components/admin/structured-ficha-form";

/** Props del editor de propuestas. */
interface ProposalEditorProps {
  /** Modo: editar un fármaco existente o proponer uno nuevo. */
  mode: "edit" | "new";
  /** Id del fármaco objetivo (modo edit). Null en modo new. */
  drugId: string | null;
  /** Contenido inicial del formulario. */
  initialContent: DrugFichaContent;
  /** Nombre genérico inicial (solo modo new). */
  initialName?: string;
  /** Nota inicial del revisor (si reabre una propuesta pendiente). */
  initialNote?: string | null;
}

/** Estado del proceso de envío. */
type SubmitState = "idle" | "saving" | "success" | "error";

/**
 * Editor de propuestas del revisor.
 *
 * @param props modo, drugId, contenido inicial y nota
 * @returns el formulario de propuesta
 */
export function ProposalEditor({
  mode,
  drugId,
  initialContent,
  initialName = "",
  initialNote = null,
}: ProposalEditorProps): JSX.Element {
  const router = useRouter();
  // Reducer PLANO: mechanism, indications, contraindications, interactions_text.
  const [flat, flatDispatch] = useReducer(
    editorReducer,
    initialContent,
    initEditorState,
  );
  // Reducer ESTRUCTURADO: grupos de efectos, posología por población, embarazo/lactancia.
  const [structured, structuredDispatch] = useReducer(
    structuredReducer,
    initialContent,
    initStructuredState,
  );
  const [name, setName] = useState<string>(initialName);
  const [note, setNote] = useState<string>(initialNote ?? "");
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [showPreview, setShowPreview] = useState<boolean>(false);

  /** Contenido actual (plano + estructurado) — para la vista previa con diff. */
  const currentContent: DrugFichaContent = {
    ...stateToFichaContent(flat),
    ...structuredToContent(structured),
  };

  /**
   * Base del diff = el contenido inicial NORMALIZADO igual que el editor (sembrado).
   * Sin ediciones, base == current → no se pinta nada.
   */
  const baseContent = useMemo<DrugFichaContent>(
    () => ({
      ...stateToFichaContent(initEditorState(initialContent)),
      ...structuredToContent(initStructuredState(initialContent)),
    }),
    [initialContent],
  );

  /**
   * Envía la propuesta al backend, combinando los campos planos y estructurados.
   */
  const handleSubmit = useCallback(async (): Promise<void> => {
    if (mode === "new" && name.trim().length === 0) {
      setSubmitState("error");
      setErrorMsg("Indica el nombre genérico del fármaco nuevo.");
      return;
    }

    setSubmitState("saving");
    setErrorMsg("");

    // Campos planos (mechanism/indications/contraindications/interactions_text;
    // los demás planos pasan a través de su valor inicial) + estructurados.
    const content: DrugFichaContent = {
      ...stateToFichaContent(flat),
      ...structuredToContent(structured),
    };

    const payload: CreateDrugProposalRequest = {
      kind: mode === "new" ? "new_drug" : "edit",
      drug_id: mode === "edit" ? drugId : null,
      proposed_generic_name: mode === "new" ? name.trim() : null,
      content,
      reviewer_note: note.trim() || null,
    };

    try {
      await createDrugProposal(payload);
      setSubmitState("success");
      router.refresh();
    } catch (error) {
      setSubmitState("error");
      setErrorMsg(
        error instanceof Error ? error.message : "Error al enviar la propuesta.",
      );
    }
  }, [mode, name, drugId, flat, structured, note, router]);

  return (
    <div className="space-y-6">
      {/* Aviso + botón de vista previa */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="note"
          className="flex-1 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-400"
        >
          Tu propuesta se envía al administrador como un cambio sugerido (no se
          publica directamente). Él la revisa y la aprueba o rechaza.
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          aria-pressed={showPreview}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {showPreview ? <Pencil aria-hidden={true} className="h-4 w-4" /> : <Eye aria-hidden={true} className="h-4 w-4" />}
          {showPreview ? "Volver a editar" : "Vista previa"}
        </button>
      </div>

      {/* Panel de vista previa (cómo se verá + diff de colores vs lo actual) */}
      {showPreview && (
        <div className="rounded-2xl border border-primary/30 bg-surface-elevated/40 p-4">
          <p className="mb-3 text-xs text-text-muted">
            Así se verá la ficha. <span className="text-emerald-400">Verde</span> = lo que agregaste,{" "}
            <span className="text-red-400">rojo</span> = lo que quitaste respecto a la versión actual.
          </p>
          <FichaPreview base={baseContent} current={currentContent} />
        </div>
      )}

      {/* Nombre genérico — solo en modo new (oculto en vista previa) */}
      {mode === "new" && !showPreview && (
        <div className="space-y-1.5">
          <label
            htmlFor="proposed-generic-name"
            className="block text-xs font-medium uppercase tracking-wider text-text-muted"
          >
            Nombre genérico del fármaco nuevo
          </label>
          <input
            id="proposed-generic-name"
            type="text"
            value={name}
            onChange={(e) => { setName(e.target.value); }}
            placeholder="Ej. Dapagliflozina"
            maxLength={200}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      )}

      {/* Formulario — se OCULTA en vista previa. Orden = ficha:
          Dosis → Mecanismo → Indicaciones → Contraindicaciones → Efectos →
          Embarazo/Lactancia → Interacciones. */}
      {!showPreview && (
        <div className="space-y-4">
          {/* Posología por población */}
          <PosologySectionsEditor sections={structured.sections} dispatch={structuredDispatch} />

          {/* Mecanismo */}
          <TextField
            label="Mecanismo de Accion"
            id="mechanism"
            value={flat.mechanism}
            onChange={(v) => { flatDispatch({ type: "SET_TEXT", field: "mechanism", value: v }); }}
            rows={4}
          />

          {/* Indicaciones / contraindicaciones */}
          <ArrayField label="Indicaciones" items={flat.indications} fieldKey="indications" dispatch={flatDispatch} />
          <ArrayField label="Contraindicaciones" items={flat.contraindications} fieldKey="contraindications" dispatch={flatDispatch} />

          {/* Efectos adversos por sistema/órgano */}
          <AdverseGroupsEditor groups={structured.groups} dispatch={structuredDispatch} />

          {/* Embarazo / lactancia */}
          <PregnancyLactationEditor pregnancy={structured.pregnancy} lactation={structured.lactation} dispatch={structuredDispatch} />

          {/* Interacciones */}
          <TextField
            label="Interacciones (texto)"
            id="interactions_text"
            value={flat.interactions_text}
            onChange={(v) => { flatDispatch({ type: "SET_TEXT", field: "interactions_text", value: v }); }}
            rows={4}
          />
        </div>
      )}

      {/* Nota del revisor */}
      <div className="space-y-1.5 rounded-xl border border-border bg-surface p-4">
        <label
          htmlFor="proposal-note"
          className="block text-xs font-medium uppercase tracking-wider text-text-muted"
        >
          Nota para el administrador (opcional)
        </label>
        <textarea
          id="proposal-note"
          value={note}
          onChange={(e) => { setNote(e.target.value); }}
          rows={2}
          placeholder="Explica el motivo de tu cambio o la fuente que respalda la corrección..."
          className="w-full resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          aria-label="Nota para el administrador"
        />
      </div>

      {/* Estado */}
      {submitState === "error" && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          <AlertTriangle aria-hidden={true} className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}
      {submitState === "success" && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400"
        >
          <Check aria-hidden={true} className="h-4 w-4 shrink-0" />
          Propuesta enviada. El administrador la revisará. Puedes seguir editando
          y reenviar para actualizarla.
        </div>
      )}

      {/* Acción */}
      <div>
        <button
          type="button"
          onClick={() => { void handleSubmit(); }}
          disabled={submitState === "saving"}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
          aria-label="Enviar propuesta"
          aria-busy={submitState === "saving"}
        >
          {submitState === "saving" ? (
            <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
          ) : (
            <Send aria-hidden={true} className="h-4 w-4" />
          )}
          {submitState === "saving" ? "Enviando..." : "Enviar propuesta"}
        </button>
      </div>
    </div>
  );
}
