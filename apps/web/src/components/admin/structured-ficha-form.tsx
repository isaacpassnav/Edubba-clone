"use client";

/**
 * structured-ficha-form — editores del modelo ESTRUCTURADO (CIMA) para el revisor.
 *
 * Cubre las 3 secciones estructuradas de la ficha:
 *   - Efectos adversos: grupos por sistema/órgano → efectos {descripción, frecuencia, grave}.
 *   - Posología: secciones por población {población, texto}.
 *   - Embarazo / Lactancia: dos textos separados.
 *
 * Exporta el estado + reducer + un componente por sección. Lo consume ProposalEditor
 * para que el revisor edite en el MISMO formato que ve producción.
 */

import { Minus, Plus } from "lucide-react";
import type {
  AdverseEffect,
  AdverseEffectClass,
  AdverseEffectFrequency,
  AdverseEffectGroup,
  DrugFichaContent,
  PosologySection,
} from "@medex/types";

// ---------------------------------------------------------------------------
// Estado y reducer
// ---------------------------------------------------------------------------

/** Estado del editor estructurado. */
export interface StructuredState {
  groups: AdverseEffectGroup[];
  sections: PosologySection[];
  pregnancy: string;
  lactation: string;
}

/** Acciones del reducer estructurado. */
export type StructuredAction =
  | { type: "ADD_GROUP" }
  | { type: "REMOVE_GROUP"; gi: number }
  | { type: "SET_GROUP_SYSTEM"; gi: number; value: string }
  | { type: "ADD_EFFECT"; gi: number }
  | { type: "REMOVE_EFFECT"; gi: number; ei: number }
  | { type: "SET_EFFECT_DESC"; gi: number; ei: number; value: string }
  | { type: "SET_EFFECT_FREQ"; gi: number; ei: number; value: AdverseEffectFrequency }
  | { type: "SET_EFFECT_SERIOUS"; gi: number; ei: number; value: boolean }
  | { type: "ADD_SECTION" }
  | { type: "REMOVE_SECTION"; i: number }
  | { type: "SET_SECTION_POP"; i: number; value: string }
  | { type: "SET_SECTION_TEXT"; i: number; value: string }
  | { type: "SET_PREGNANCY"; value: string }
  | { type: "SET_LACTATION"; value: string };

/** Frecuencias para el select, en orden clínico. */
export const FREQUENCY_OPTIONS: { value: AdverseEffectFrequency; label: string }[] = [
  { value: "muy_frecuente", label: "Muy frecuente" },
  { value: "frecuente", label: "Frecuente" },
  { value: "poco_frecuente", label: "Poco frecuente" },
  { value: "rara", label: "Rara" },
  { value: "muy_rara", label: "Muy rara" },
  { value: "desconocida", label: "No conocida" },
];

/**
 * Inicializa el estado estructurado desde el contenido de la ficha.
 *
 * @param content contenido de la ficha (con o sin campos estructurados)
 * @returns estado inicial del editor estructurado
 */
export function initStructuredState(content: DrugFichaContent): StructuredState {
  // Si ya hay estructura, se usa. Si no, se SIEMBRA desde los campos planos
  // legacy para que el editor no arranque vacío en fichas aún sin estructurar
  // (p. ej. el staging ENG→ESP). El revisor reorganiza por sistema/población.
  const groups =
    Array.isArray(content.adverse_effect_groups) && content.adverse_effect_groups.length > 0
      ? content.adverse_effect_groups
      : seedGroupsFromFlat(content.adverse_effects);
  const sections =
    Array.isArray(content.posology_sections) && content.posology_sections.length > 0
      ? content.posology_sections
      : content.posology && content.posology.trim()
        ? [{ population: "General", text: content.posology.trim() }]
        : [];
  return {
    groups,
    sections,
    pregnancy: content.pregnancy ?? content.pregnancy_category ?? "",
    lactation: content.lactation ?? content.lactation_safety ?? "",
  };
}

/**
 * Siembra grupos de efectos desde el array plano legacy (un único grupo "General"
 * que el revisor reorganiza). Mapea la clasificación de 3 niveles a frecuencia.
 *
 * @param effects efectos planos (legacy)
 * @returns un grupo "General" con los efectos, o [] si no hay
 */
function seedGroupsFromFlat(effects: AdverseEffect[] | undefined): AdverseEffectGroup[] {
  const list = Array.isArray(effects) ? effects.filter((e) => e.description?.trim()) : [];
  if (list.length === 0) return [];
  const toFreq = (c: AdverseEffectClass): AdverseEffectFrequency =>
    c === "common" ? "frecuente" : c === "rare" ? "rara" : "desconocida";
  return [
    {
      system: "General (reorganizar por sistema/órgano)",
      effects: list.map((e) => ({
        description: e.description.trim(),
        frequency: toFreq(e.classification),
        serious: e.classification === "serious",
      })),
    },
  ];
}

/**
 * Reducer del editor estructurado.
 *
 * @param state estado actual
 * @param action acción a aplicar
 * @returns nuevo estado
 */
export function structuredReducer(
  state: StructuredState,
  action: StructuredAction,
): StructuredState {
  switch (action.type) {
    case "ADD_GROUP":
      return {
        ...state,
        groups: [...state.groups, { system: "", effects: [emptyEffect()] }],
      };
    case "REMOVE_GROUP":
      return { ...state, groups: state.groups.filter((_, i) => i !== action.gi) };
    case "SET_GROUP_SYSTEM":
      return {
        ...state,
        groups: state.groups.map((g, i) =>
          i === action.gi ? { ...g, system: action.value } : g,
        ),
      };
    case "ADD_EFFECT":
      return {
        ...state,
        groups: state.groups.map((g, i) =>
          i === action.gi ? { ...g, effects: [...g.effects, emptyEffect()] } : g,
        ),
      };
    case "REMOVE_EFFECT":
      return {
        ...state,
        groups: state.groups.map((g, i) =>
          i === action.gi
            ? { ...g, effects: g.effects.filter((_, j) => j !== action.ei) }
            : g,
        ),
      };
    case "SET_EFFECT_DESC":
    case "SET_EFFECT_FREQ":
    case "SET_EFFECT_SERIOUS":
      return {
        ...state,
        groups: state.groups.map((g, i) => {
          if (i !== action.gi) return g;
          return {
            ...g,
            effects: g.effects.map((e, j) => {
              if (j !== action.ei) return e;
              if (action.type === "SET_EFFECT_DESC") return { ...e, description: action.value };
              if (action.type === "SET_EFFECT_FREQ") return { ...e, frequency: action.value };
              return { ...e, serious: action.value };
            }),
          };
        }),
      };
    case "ADD_SECTION":
      return { ...state, sections: [...state.sections, { population: "", text: "" }] };
    case "REMOVE_SECTION":
      return { ...state, sections: state.sections.filter((_, i) => i !== action.i) };
    case "SET_SECTION_POP":
      return {
        ...state,
        sections: state.sections.map((s, i) =>
          i === action.i ? { ...s, population: action.value } : s,
        ),
      };
    case "SET_SECTION_TEXT":
      return {
        ...state,
        sections: state.sections.map((s, i) =>
          i === action.i ? { ...s, text: action.value } : s,
        ),
      };
    case "SET_PREGNANCY":
      return { ...state, pregnancy: action.value };
    case "SET_LACTATION":
      return { ...state, lactation: action.value };
  }
}

/** Crea un efecto vacío. */
function emptyEffect(): AdverseEffectGroup["effects"][number] {
  return { description: "", frequency: "frecuente", serious: false };
}

/**
 * Convierte el estado estructurado a los 4 campos de `DrugFichaContent`,
 * limpiando grupos/efectos/secciones vacíos. Devuelve `null` en una sección si
 * quedó vacía (para no escribir estructura sin contenido).
 *
 * @param state estado del editor estructurado
 * @returns los 4 campos estructurados de la ficha
 */
export function structuredToContent(state: StructuredState): Pick<
  DrugFichaContent,
  "adverse_effect_groups" | "posology_sections" | "pregnancy" | "lactation"
> {
  const groups = state.groups
    .map((g) => ({
      system: g.system.trim(),
      effects: g.effects
        .filter((e) => e.description.trim().length > 0)
        .map((e) => ({ ...e, description: e.description.trim() })),
    }))
    .filter((g) => g.system.length > 0 && g.effects.length > 0);

  const sections = state.sections
    .map((s) => ({ population: s.population.trim(), text: s.text.trim() }))
    .filter((s) => s.population.length > 0 && s.text.length > 0);

  return {
    adverse_effect_groups: groups.length > 0 ? groups : null,
    posology_sections: sections.length > 0 ? sections : null,
    pregnancy: state.pregnancy.trim() || null,
    lactation: state.lactation.trim() || null,
  };
}

// ---------------------------------------------------------------------------
// Componentes
// ---------------------------------------------------------------------------

/** Estilo base de input/textarea del editor. */
const FIELD_CLASS =
  "w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

/** Props del editor de efectos adversos agrupados. */
interface AdverseGroupsEditorProps {
  groups: AdverseEffectGroup[];
  dispatch: React.Dispatch<StructuredAction>;
}

/**
 * Editor de efectos adversos agrupados por sistema/órgano.
 *
 * @param props grupos y dispatch del reducer estructurado
 * @returns el editor anidado (grupos → efectos)
 */
export function AdverseGroupsEditor({
  groups,
  dispatch,
}: AdverseGroupsEditorProps): JSX.Element {
  return (
    <fieldset className="space-y-3">
      <legend className="block text-xs font-medium uppercase tracking-wider text-text-muted">
        Efectos Adversos (por sistema/órgano)
      </legend>

      {groups.map((group, gi) => (
        <div key={gi} className="rounded-xl border border-border bg-surface-elevated p-3">
          {/* Cabecera del grupo: sistema + eliminar grupo */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={group.system}
              onChange={(e) => dispatch({ type: "SET_GROUP_SYSTEM", gi, value: e.target.value })}
              placeholder="Sistema/órgano (ej. Trastornos gastrointestinales)"
              className={`${FIELD_CLASS} font-medium`}
              aria-label={`Sistema del grupo ${gi + 1}`}
            />
            <button
              type="button"
              onClick={() => dispatch({ type: "REMOVE_GROUP", gi })}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-text-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              aria-label={`Eliminar grupo ${gi + 1}`}
            >
              <Minus aria-hidden={true} className="h-4 w-4" />
            </button>
          </div>

          {/* Efectos del grupo */}
          <div className="mt-2 space-y-2">
            {group.effects.map((effect, ei) => (
              <div key={ei} className="rounded-lg border border-border bg-surface p-2">
                <div className="flex items-start gap-2">
                  <textarea
                    value={effect.description}
                    rows={2}
                    onChange={(e) => dispatch({ type: "SET_EFFECT_DESC", gi, ei, value: e.target.value })}
                    placeholder="Descripción del efecto…"
                    className={`${FIELD_CLASS} flex-1 resize-y`}
                    aria-label={`Efecto ${ei + 1} del grupo ${gi + 1}`}
                  />
                  <button
                    type="button"
                    onClick={() => dispatch({ type: "REMOVE_EFFECT", gi, ei })}
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-text-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    aria-label={`Eliminar efecto ${ei + 1}`}
                  >
                    <Minus aria-hidden={true} className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-text-muted">
                    Frecuencia:
                    <select
                      value={effect.frequency}
                      onChange={(e) =>
                        dispatch({ type: "SET_EFFECT_FREQ", gi, ei, value: e.target.value as AdverseEffectFrequency })
                      }
                      className="rounded-lg border border-border bg-surface px-2 py-1 text-xs text-text focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      {FREQUENCY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-text-muted">
                    <input
                      type="checkbox"
                      checked={effect.serious}
                      onChange={(e) => dispatch({ type: "SET_EFFECT_SERIOUS", gi, ei, value: e.target.checked })}
                      className="h-4 w-4 rounded border-border text-severity-severe focus:ring-severity-severe"
                    />
                    Grave
                  </label>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => dispatch({ type: "ADD_EFFECT", gi })}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Plus aria-hidden={true} className="h-3 w-3" />
              Agregar efecto
            </button>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={() => dispatch({ type: "ADD_GROUP" })}
        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-4 py-2 text-sm font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Plus aria-hidden={true} className="h-4 w-4" />
        Agregar grupo (sistema/órgano)
      </button>
    </fieldset>
  );
}

/** Props del editor de posología por población. */
interface PosologySectionsEditorProps {
  sections: PosologySection[];
  dispatch: React.Dispatch<StructuredAction>;
}

/**
 * Editor de posología por población.
 *
 * @param props secciones y dispatch del reducer estructurado
 * @returns el editor de secciones de posología
 */
export function PosologySectionsEditor({
  sections,
  dispatch,
}: PosologySectionsEditorProps): JSX.Element {
  return (
    <fieldset className="space-y-2">
      <legend className="block text-xs font-medium uppercase tracking-wider text-text-muted">
        Posología (por población)
      </legend>
      {sections.map((section, i) => (
        <div key={i} className="rounded-xl border border-border bg-surface-elevated p-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={section.population}
              onChange={(e) => dispatch({ type: "SET_SECTION_POP", i, value: e.target.value })}
              placeholder="Población (ej. Adultos, Edad avanzada, Insuf. renal)"
              className={`${FIELD_CLASS} font-medium`}
              aria-label={`Población de la sección ${i + 1}`}
            />
            <button
              type="button"
              onClick={() => dispatch({ type: "REMOVE_SECTION", i })}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-text-muted transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              aria-label={`Eliminar sección ${i + 1}`}
            >
              <Minus aria-hidden={true} className="h-4 w-4" />
            </button>
          </div>
          <textarea
            value={section.text}
            rows={3}
            onChange={(e) => dispatch({ type: "SET_SECTION_TEXT", i, value: e.target.value })}
            placeholder="Pauta de dosificación para esta población…"
            className={`${FIELD_CLASS} mt-2 resize-y`}
            aria-label={`Pauta de la sección ${i + 1}`}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => dispatch({ type: "ADD_SECTION" })}
        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-4 py-2 text-sm font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Plus aria-hidden={true} className="h-4 w-4" />
        Agregar población
      </button>
    </fieldset>
  );
}

/** Props del editor de embarazo/lactancia. */
interface PregnancyLactationEditorProps {
  pregnancy: string;
  lactation: string;
  dispatch: React.Dispatch<StructuredAction>;
}

/**
 * Editor de embarazo y lactancia (dos textos separados).
 *
 * @param props textos y dispatch del reducer estructurado
 * @returns los dos campos de texto
 */
export function PregnancyLactationEditor({
  pregnancy,
  lactation,
  dispatch,
}: PregnancyLactationEditorProps): JSX.Element {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="ficha-pregnancy" className="block text-xs font-medium uppercase tracking-wider text-text-muted">
          Embarazo
        </label>
        <textarea
          id="ficha-pregnancy"
          value={pregnancy}
          rows={4}
          onChange={(e) => dispatch({ type: "SET_PREGNANCY", value: e.target.value })}
          placeholder="Información de embarazo (trimestres, riesgos, recomendaciones)…"
          className={`${FIELD_CLASS} resize-y`}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="ficha-lactation" className="block text-xs font-medium uppercase tracking-wider text-text-muted">
          Lactancia
        </label>
        <textarea
          id="ficha-lactation"
          value={lactation}
          rows={3}
          onChange={(e) => dispatch({ type: "SET_LACTATION", value: e.target.value })}
          placeholder="Información de lactancia…"
          className={`${FIELD_CLASS} resize-y`}
        />
      </div>
    </div>
  );
}
