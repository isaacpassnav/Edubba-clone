"use client";

/**
 * FichaEditor — editor del médico revisor para el flujo ENG→ESP (`/admin/revision`).
 *
 * Edita en el MISMO formato ESTRUCTURADO que producción (efectos por sistema/órgano,
 * posología por población, embarazo/lactancia separados) + texto para mecanismo,
 * indicaciones, contraindicaciones e interacciones. Precarga con `suggestion ?? proposed`.
 *
 * Al guardar llama a `saveSuggestion` (borrador, no publica) con su veredicto y nota.
 * Botón "Revertir" elimina la sugerencia y restaura la propuesta.
 */

import { useCallback, useMemo, useReducer, useState } from "react";
import { AlertTriangle, Check, Eye, Loader2, Pencil, RotateCcw } from "lucide-react";
import type {
  DrugFichaContent,
  ReviewerAction,
  ReviewerSuggestionRequest,
} from "@medex/types";
import { revertSuggestion, saveSuggestion } from "@/lib/admin-api";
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

/** Props del componente FichaEditor. */
interface FichaEditorProps {
  /** Identificador del farmaco. */
  drugId: string;
  /** Contenido inicial del editor (suggestion ?? proposed). */
  initialContent: DrugFichaContent;
  /** Contenido de la propuesta original (para resetear al revertir). */
  proposedContent: DrugFichaContent;
  /** Indica si ya existe una sugerencia guardada en el servidor. */
  hasSavedSuggestion: boolean;
  /** Veredicto inicial del revisor (si ya guardó uno antes). */
  initialAction: "approved" | "changes" | "rejected" | null;
  /** Nota inicial del revisor. */
  initialNote: string | null;
  /** Callback cuando se guarda con exito (para que el padre refresque). */
  onSaved?: () => void;
}

/** Estado del proceso de guardado. */
type SaveState = "idle" | "saving" | "success" | "error";

/** Estado del proceso de revertir. */
type RevertState = "idle" | "reverting" | "error";

/**
 * Editor estructurado de ficha para el medico revisor (flujo ENG→ESP).
 *
 * @param props drugId, contenido inicial, propuesta, accion, nota y onSaved
 * @returns el formulario de edicion estructurado
 */
export function FichaEditor(props: FichaEditorProps): JSX.Element {
  const { drugId, initialContent, proposedContent, hasSavedSuggestion, initialAction, initialNote, onSaved } = props;

  // Reducer PLANO: mechanism, indications, contraindications, interactions_text.
  const [flat, flatDispatch] = useReducer(editorReducer, initialContent, initEditorState);
  // Reducer ESTRUCTURADO: grupos de efectos, posología por población, embarazo/lactancia.
  const [structured, structuredDispatch] = useReducer(
    structuredReducer,
    initialContent,
    initStructuredState,
  );

  const [action, setAction] = useState<ReviewerAction>(initialAction ?? "approved");
  const [note, setNote] = useState<string>(initialNote ?? "");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [revertState, setRevertState] = useState<RevertState>("idle");
  const [revertError, setRevertError] = useState<string>("");
  const [hasLocalEdits, setHasLocalEdits] = useState<boolean>(false);
  const [showPreview, setShowPreview] = useState<boolean>(false);

  /** Contenido actual (plano + estructurado) — para la vista previa con diff. */
  const currentContent: DrugFichaContent = {
    ...stateToFichaContent(flat),
    ...structuredToContent(structured),
  };

  /**
   * Base del diff = la propuesta NORMALIZADA igual que el editor (sembrada).
   * Así, sin ediciones, base == current → NO se pinta nada de verde/rojo.
   */
  const baseContent = useMemo<DrugFichaContent>(
    () => ({
      ...stateToFichaContent(initEditorState(proposedContent)),
      ...structuredToContent(initStructuredState(proposedContent)),
    }),
    [proposedContent],
  );

  /** Guarda la sugerencia del revisor (borrador). */
  const handleSave = useCallback(async (): Promise<void> => {
    setSaveState("saving");
    setErrorMsg("");

    const suggestion: DrugFichaContent = {
      ...stateToFichaContent(flat),
      ...structuredToContent(structured),
    };
    const payload: ReviewerSuggestionRequest = {
      suggestion,
      action,
      note: note.trim() || null,
    };

    try {
      await saveSuggestion(drugId, payload);
      setSaveState("success");
      setHasLocalEdits(false);
      onSaved?.();
      setTimeout(() => { setSaveState("idle"); }, 3000);
    } catch (error) {
      setSaveState("error");
      setErrorMsg(error instanceof Error ? error.message : "Error al guardar la sugerencia.");
    }
  }, [drugId, flat, structured, action, note, onSaved]);

  /** Revierte la sugerencia y recarga la página. */
  const handleRevert = useCallback(async (): Promise<void> => {
    const confirmed = window.confirm(
      "¿Revertir cambios?\n\nVuelve la ficha a su estado original, sin tu sugerencia. Esta accion no se puede deshacer.",
    );
    if (!confirmed) return;

    setRevertState("reverting");
    setRevertError("");
    try {
      await revertSuggestion(drugId);
      window.location.reload();
    } catch (error) {
      setRevertState("error");
      setRevertError(error instanceof Error ? error.message : "Error al revertir la sugerencia.");
    }
  }, [drugId]);

  /** Despacha al reducer plano marcando edición local. */
  const flatEdit = useCallback(
    (a: Parameters<typeof flatDispatch>[0]) => {
      flatDispatch(a);
      setHasLocalEdits(true);
    },
    [],
  );
  /** Despacha al reducer estructurado marcando edición local. */
  const structEdit = useCallback(
    (a: Parameters<typeof structuredDispatch>[0]) => {
      structuredDispatch(a);
      setHasLocalEdits(true);
    },
    [],
  );

  const showRevertButton = hasSavedSuggestion || hasLocalEdits;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="note"
          className="flex-1 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-400"
        >
          Tu edicion se guarda como borrador y no se publica. El administrador
          revisara tu sugerencia y decidira que publicar.
        </div>
        {/* Botón de Vista previa: muestra cómo se verá la ficha + diff de colores. */}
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

      {/* Panel de vista previa (cómo se verá la ficha publicada, con diff de colores) */}
      {showPreview && (
        <div className="rounded-2xl border border-primary/30 bg-surface-elevated/40 p-4">
          <p className="mb-3 text-xs text-text-muted">
            Así se verá la ficha publicada. <span className="text-emerald-400">Verde</span> = lo que agregaste,{" "}
            <span className="text-red-400">rojo</span> = lo que quitaste respecto a la propuesta original.
          </p>
          <FichaPreview base={baseContent} current={currentContent} />
        </div>
      )}

      {/* Formulario de edición — se OCULTA en modo vista previa. Orden = ficha:
          Dosis → Mecanismo → Indicaciones → Contraindicaciones → Efectos →
          Embarazo/Lactancia → Interacciones. */}
      {!showPreview && (
        <div className="space-y-4">
          {/* Posología por población */}
          <PosologySectionsEditor sections={structured.sections} dispatch={structEdit} />

          {/* Mecanismo */}
          <TextField
            label="Mecanismo de Accion"
            id="mechanism"
            value={flat.mechanism}
            onChange={(v) => flatEdit({ type: "SET_TEXT", field: "mechanism", value: v })}
            rows={4}
          />

          {/* Indicaciones / contraindicaciones */}
          <ArrayField label="Indicaciones" items={flat.indications} fieldKey="indications" dispatch={flatEdit} />
          <ArrayField label="Contraindicaciones" items={flat.contraindications} fieldKey="contraindications" dispatch={flatEdit} />

          {/* Efectos adversos por sistema/órgano */}
          <AdverseGroupsEditor groups={structured.groups} dispatch={structEdit} />

          {/* Embarazo / lactancia */}
          <PregnancyLactationEditor pregnancy={structured.pregnancy} lactation={structured.lactation} dispatch={structEdit} />

          {/* Interacciones */}
          <TextField
            label="Interacciones (texto)"
            id="interactions_text"
            value={flat.interactions_text}
            onChange={(v) => flatEdit({ type: "SET_TEXT", field: "interactions_text", value: v })}
            rows={4}
          />
        </div>
      )}

      {/* Veredicto y nota */}
      <div className="space-y-4 rounded-xl border border-border bg-surface p-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
            Veredicto del revisor
          </p>
          <div role="group" aria-label="Seleccionar veredicto" className="flex flex-wrap gap-2">
            {(
              [
                { value: "approved", label: "Aprobado", classes: "border-emerald-500/50 bg-emerald-500/10 text-emerald-400" },
                { value: "changes", label: "Con cambios", classes: "border-blue-500/50 bg-blue-500/10 text-blue-400" },
                { value: "rejected", label: "Rechazar", classes: "border-red-500/50 bg-red-500/10 text-red-400" },
              ] as const
            ).map(({ value, label, classes }) => (
              <button
                key={value}
                type="button"
                onClick={() => { setAction(value); }}
                aria-pressed={action === value}
                className={`rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  action === value ? classes : "border-border text-text-muted hover:text-text"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reviewer-note" className="block text-xs font-medium uppercase tracking-wider text-text-muted">
            Nota para el administrador (opcional)
          </label>
          <textarea
            id="reviewer-note"
            value={note}
            onChange={(e) => { setNote(e.target.value); }}
            rows={2}
            placeholder="Agrega contexto o comentarios sobre tus cambios..."
            className="w-full resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            aria-label="Nota para el administrador"
          />
        </div>
      </div>

      {/* Estados */}
      {saveState === "error" && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          <AlertTriangle aria-hidden={true} className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}
      {saveState === "success" && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          <Check aria-hidden={true} className="h-4 w-4 shrink-0" />
          Sugerencia guardada. El administrador revisara tus cambios.
        </div>
      )}
      {revertState === "error" && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          <AlertTriangle aria-hidden={true} className="h-4 w-4 shrink-0" />
          {revertError}
        </div>
      )}

      {/* Acciones */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => { void handleSave(); }}
          disabled={saveState === "saving" || revertState === "reverting"}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
          aria-label="Guardar sugerencia"
          aria-busy={saveState === "saving"}
        >
          {saveState === "saving" ? <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" /> : <Check aria-hidden={true} className="h-4 w-4" />}
          {saveState === "saving" ? "Guardando..." : "Guardar sugerencia"}
        </button>

        {showRevertButton && (
          <button
            type="button"
            onClick={() => { void handleRevert(); }}
            disabled={saveState === "saving" || revertState === "reverting"}
            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold text-text-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50"
            aria-label="Revertir cambios"
            aria-busy={revertState === "reverting"}
          >
            {revertState === "reverting" ? <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden={true} className="h-4 w-4" />}
            {revertState === "reverting" ? "Revirtiendo..." : "Revertir cambios"}
          </button>
        )}
      </div>
    </div>
  );
}
