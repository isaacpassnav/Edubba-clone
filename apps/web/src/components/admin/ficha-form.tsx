"use client";

/**
 * ficha-form — primitivas compartidas para editar un `DrugFichaContent`.
 *
 * Extraídas de FichaEditor para que tanto el editor ENG→ESP (FichaEditor) como el
 * editor de propuestas sobre fármacos en producción (ProposalEditor) reusen el
 * mismo reducer y los mismos campos sin duplicar lógica.
 *
 * Exporta:
 *   - Estado + reducer del formulario (EditorState, editorReducer, initEditorState).
 *   - Conversión a `DrugFichaContent` (stateToFichaContent).
 *   - Subcomponentes de campo: TextField, ArrayField, AdverseEffectsField.
 */

import { Minus, Plus } from "lucide-react";
import type {
  AdverseEffect,
  AdverseEffectClass,
  DrugFichaContent,
} from "@medex/types";

// ---------------------------------------------------------------------------
// Estado y reducer
// ---------------------------------------------------------------------------

/** Estado interno del formulario de edición. */
export interface EditorState {
  mechanism: string;
  posology: string;
  interactions_text: string;
  pregnancy_category: string;
  lactation_safety: string;
  indications: string[];
  contraindications: string[];
  adverse_effects: AdverseEffect[];
}

/** Acciones del reducer del editor. */
export type EditorAction =
  | { type: "SET_TEXT"; field: keyof Pick<EditorState, "mechanism" | "posology" | "interactions_text" | "pregnancy_category" | "lactation_safety">; value: string }
  | { type: "SET_ARRAY_ITEM"; field: "indications" | "contraindications"; index: number; value: string }
  | { type: "ADD_ARRAY_ITEM"; field: "indications" | "contraindications" }
  | { type: "REMOVE_ARRAY_ITEM"; field: "indications" | "contraindications"; index: number }
  | { type: "SET_ADVERSE_EFFECT"; index: number; description: string; classification: AdverseEffectClass }
  | { type: "ADD_ADVERSE_EFFECT" }
  | { type: "REMOVE_ADVERSE_EFFECT"; index: number };

/**
 * Inicializa el estado del editor a partir del contenido de la ficha.
 *
 * @param content contenido de la ficha
 * @returns estado inicial del editor (arrays con al menos un campo vacío)
 */
export function initEditorState(content: DrugFichaContent): EditorState {
  return {
    mechanism: content.mechanism ?? "",
    posology: content.posology ?? "",
    interactions_text: content.interactions_text ?? "",
    pregnancy_category: content.pregnancy_category ?? "",
    lactation_safety: content.lactation_safety ?? "",
    indications: content.indications.length > 0 ? content.indications : [""],
    contraindications: content.contraindications.length > 0 ? content.contraindications : [""],
    adverse_effects:
      content.adverse_effects.length > 0
        ? content.adverse_effects
        : [{ description: "", classification: "common" }],
  };
}

/**
 * Reducer del formulario de edición de ficha.
 *
 * @param state estado actual
 * @param action acción a aplicar
 * @returns nuevo estado
 */
export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "SET_TEXT":
      return { ...state, [action.field]: action.value };

    case "SET_ARRAY_ITEM": {
      const arr = [...state[action.field]];
      arr[action.index] = action.value;
      return { ...state, [action.field]: arr };
    }

    case "ADD_ARRAY_ITEM":
      return { ...state, [action.field]: [...state[action.field], ""] };

    case "REMOVE_ARRAY_ITEM": {
      const arr = state[action.field].filter((_, i) => i !== action.index);
      return {
        ...state,
        [action.field]: arr.length > 0 ? arr : [""],
      };
    }

    case "SET_ADVERSE_EFFECT": {
      const effects = state.adverse_effects.map((e, i) =>
        i === action.index
          ? { description: action.description, classification: action.classification }
          : e,
      );
      return { ...state, adverse_effects: effects };
    }

    case "ADD_ADVERSE_EFFECT":
      return {
        ...state,
        adverse_effects: [
          ...state.adverse_effects,
          { description: "", classification: "common" as AdverseEffectClass },
        ],
      };

    case "REMOVE_ADVERSE_EFFECT": {
      const effects = state.adverse_effects.filter((_, i) => i !== action.index);
      return {
        ...state,
        adverse_effects:
          effects.length > 0
            ? effects
            : [{ description: "", classification: "common" }],
      };
    }
  }
}

/**
 * Convierte el estado del editor a un `DrugFichaContent`, limpiando strings vacíos.
 *
 * @param state estado actual del editor
 * @returns contenido de la ficha listo para enviar a la API
 */
export function stateToFichaContent(state: EditorState): DrugFichaContent {
  return {
    mechanism: state.mechanism.trim() || null,
    posology: state.posology.trim() || null,
    interactions_text: state.interactions_text.trim() || null,
    pregnancy_category: state.pregnancy_category.trim() || null,
    lactation_safety: state.lactation_safety.trim() || null,
    indications: state.indications.map((s) => s.trim()).filter(Boolean),
    contraindications: state.contraindications.map((s) => s.trim()).filter(Boolean),
    adverse_effects: state.adverse_effects.filter((e) => e.description.trim()),
  };
}

// ---------------------------------------------------------------------------
// Subcomponentes de campo
// ---------------------------------------------------------------------------

/** Props del campo de texto del editor. */
interface TextFieldProps {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  rows?: number;
}

/**
 * Campo de texto simple o multilínea.
 *
 * @param props label, id, valor y callback de cambio
 * @returns el campo de texto accesible
 */
export function TextField({
  label,
  id,
  value,
  onChange,
  multiline = true,
  rows = 3,
}: TextFieldProps): JSX.Element {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          value={value}
          onChange={(e) => { onChange(e.target.value); }}
          rows={rows}
          className="w-full resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          aria-label={label}
        />
      ) : (
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => { onChange(e.target.value); }}
          className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          aria-label={label}
        />
      )}
    </div>
  );
}

/** Props del campo de array de strings del editor. */
interface ArrayFieldProps {
  label: string;
  items: string[];
  fieldKey: "indications" | "contraindications";
  dispatch: React.Dispatch<EditorAction>;
}

/**
 * Campo para editar un array de strings con textareas, botón de eliminar por
 * ítem y un botón de agregar.
 *
 * @param props label, items, fieldKey y dispatch del reducer
 * @returns el campo de array accesible
 */
export function ArrayField({
  label,
  items,
  fieldKey,
  dispatch,
}: ArrayFieldProps): JSX.Element {
  return (
    <fieldset className="space-y-1.5">
      <legend className="block text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
      </legend>
      <div className="space-y-2">
        {items.map((item, index) => (
          <div key={index} className="flex items-start gap-2">
            <textarea
              value={item}
              rows={2}
              onChange={(e) => {
                dispatch({
                  type: "SET_ARRAY_ITEM",
                  field: fieldKey,
                  index,
                  value: e.target.value,
                });
              }}
              className="flex-1 resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              aria-label={`${label} — ítem ${index + 1}`}
              placeholder={`Escribe ${label.toLowerCase()}...`}
            />
            <button
              type="button"
              onClick={() => {
                dispatch({ type: "REMOVE_ARRAY_ITEM", field: fieldKey, index });
              }}
              className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-text-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              aria-label={`Eliminar ${label.toLowerCase()} ${index + 1}`}
            >
              <Minus aria-hidden={true} className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => { dispatch({ type: "ADD_ARRAY_ITEM", field: fieldKey }); }}
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-4 py-2 text-sm font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`Agregar ${label.toLowerCase()}`}
      >
        <Plus aria-hidden={true} className="h-4 w-4" />
        + Agregar {label.toLowerCase()}
      </button>
    </fieldset>
  );
}

/** Props del campo de efectos adversos del editor. */
interface AdverseEffectsFieldProps {
  effects: AdverseEffect[];
  dispatch: React.Dispatch<EditorAction>;
}

/** Opciones de clasificación para el select. */
const CLASSIFICATION_OPTIONS: Array<{
  value: AdverseEffectClass;
  label: string;
}> = [
  { value: "common", label: "Frecuente" },
  { value: "rare", label: "Poco frecuente" },
  { value: "serious", label: "Grave" },
];

/**
 * Campo para editar el array de efectos adversos (descripción + clasificación).
 *
 * @param props efectos adversos actuales y dispatch del reducer
 * @returns el campo de efectos adversos accesible
 */
export function AdverseEffectsField({
  effects,
  dispatch,
}: AdverseEffectsFieldProps): JSX.Element {
  return (
    <fieldset className="space-y-1.5">
      <legend className="block text-xs font-medium uppercase tracking-wider text-text-muted">
        Efectos Adversos
      </legend>
      <div className="space-y-3">
        {effects.map((effect, index) => (
          <div
            key={index}
            className="rounded-xl border border-border bg-surface-elevated p-3"
            role="group"
            aria-label={`Efecto adverso ${index + 1}`}
          >
            <div className="flex items-start gap-2">
              <textarea
                value={effect.description}
                rows={2}
                onChange={(e) => {
                  dispatch({
                    type: "SET_ADVERSE_EFFECT",
                    index,
                    description: e.target.value,
                    classification: effect.classification,
                  });
                }}
                className="flex-1 resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                aria-label={`Efecto adverso ${index + 1} — descripcion`}
                placeholder="Descripcion del efecto adverso..."
              />
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: "REMOVE_ADVERSE_EFFECT", index });
                }}
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-text-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                aria-label={`Eliminar efecto adverso ${index + 1}`}
              >
                <Minus aria-hidden={true} className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <label
                htmlFor={`adverse-class-${index}`}
                className="text-xs text-text-muted"
              >
                Clasificacion:
              </label>
              <select
                id={`adverse-class-${index}`}
                value={effect.classification}
                onChange={(e) => {
                  dispatch({
                    type: "SET_ADVERSE_EFFECT",
                    index,
                    description: effect.description,
                    classification: e.target.value as AdverseEffectClass,
                  });
                }}
                className="rounded-lg border border-border bg-surface px-2 py-1 text-xs text-text focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                aria-label={`Efecto adverso ${index + 1} — clasificacion`}
              >
                {CLASSIFICATION_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => { dispatch({ type: "ADD_ADVERSE_EFFECT" }); }}
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-4 py-2 text-sm font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="Agregar efecto adverso"
      >
        <Plus aria-hidden={true} className="h-4 w-4" />
        + Agregar efecto adverso
      </button>
    </fieldset>
  );
}
