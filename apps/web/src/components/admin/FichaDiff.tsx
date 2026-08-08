"use client";

/**
 * FichaDiff — vista comparativa tipo control de versiones (git) de dos versiones
 * de una ficha. Resalta lo AGREGADO en verde y lo REMOVIDO en rojo, campo por campo.
 *
 * Soporta el modelo ESTRUCTURADO (efectos por sistema/órgano, posología por
 * población) y cae al plano (legacy) cuando no hay estructura. Lo usa:
 *   - El admin: para comparar `proposed` (IA) vs `suggestion` (revisor).
 *   - El revisor: vista "Ver cambios" de su edición actual vs la propuesta.
 */

import type {
  AdverseEffect,
  AdverseEffectGroup,
  DrugFichaContent,
  PosologySection,
} from "@medex/types";
import { AdverseEffectClassBadge } from "@/components/admin/AdverseEffectClassBadge";

// ---------------------------------------------------------------------------
// Helpers de diff
// ---------------------------------------------------------------------------

/** Diferencia de dos arrays de strings. */
function diffStringArrays(before: string[], after: string[]) {
  const b = new Set(before);
  const a = new Set(after);
  return {
    removed: before.filter((i) => !a.has(i)),
    added: after.filter((i) => !b.has(i)),
    unchanged: after.filter((i) => b.has(i)),
  };
}

// ---------------------------------------------------------------------------
// Subcomponentes
// ---------------------------------------------------------------------------

/** Campo de texto con antes (rojo) / después (verde) si cambió. */
function TextDiffField({
  label,
  before,
  after,
}: {
  label: string;
  before: string | null;
  after: string | null;
}): JSX.Element {
  const b = before?.trim() ?? "";
  const a = after?.trim() ?? "";

  if (b === a) {
    return (
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-text-muted">{label}</p>
        <p className="whitespace-pre-line text-sm text-text">
          {a || <span className="italic text-text-muted">—</span>}
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="mb-3 text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
        <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-normal text-amber-400">
          Modificado
        </span>
      </p>
      {b && (
        <div className="mb-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2">
          <p className="mb-1 text-xs text-red-400/70">Antes</p>
          <p className="whitespace-pre-line text-sm text-text line-through decoration-red-400/50">{b}</p>
        </div>
      )}
      <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
        <p className="mb-1 text-xs text-emerald-400/70">Después</p>
        <p className="whitespace-pre-line text-sm text-text">{a || <span className="italic">—</span>}</p>
      </div>
    </div>
  );
}

/** Campo de array de strings: agregados (verde), removidos (rojo). */
function StringArrayDiffField({
  label,
  before,
  after,
}: {
  label: string;
  before: string[];
  after: string[];
}): JSX.Element {
  const diff = diffStringArrays(before, after);
  const changed = diff.added.length > 0 || diff.removed.length > 0;
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="mb-3 text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
        {changed && (
          <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-normal text-amber-400">
            Modificado
          </span>
        )}
      </p>
      {before.length === 0 && after.length === 0 && <p className="text-sm italic text-text-muted">—</p>}
      <ul className="space-y-1" role="list" aria-label={label}>
        {diff.unchanged.map((item) => (
          <li key={`u-${item}`} className="flex items-start gap-2 text-sm text-text">
            <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted" />
            {item}
          </li>
        ))}
        {diff.removed.map((item) => (
          <li key={`r-${item}`} className="flex items-start gap-2 rounded-md bg-red-500/10 px-2 py-1 text-sm text-red-400 line-through decoration-red-400/50" aria-label={`Removido: ${item}`}>
            <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
            {item}
          </li>
        ))}
        {diff.added.map((item) => (
          <li key={`a-${item}`} className="flex items-start gap-2 rounded-md bg-emerald-500/10 px-2 py-1 text-sm text-emerald-400" aria-label={`Agregado: ${item}`}>
            <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Efectos adversos PLANOS (legacy): agregados/removidos. */
function FlatAdverseDiff({ before, after }: { before: AdverseEffect[]; after: AdverseEffect[] }): JSX.Element {
  const bMap = new Map(before.map((e) => [e.description.trim().toLowerCase(), e]));
  const aMap = new Map(after.map((e) => [e.description.trim().toLowerCase(), e]));
  const removed = before.filter((e) => !aMap.has(e.description.trim().toLowerCase()));
  const added = after.filter((e) => !bMap.has(e.description.trim().toLowerCase()));
  const unchanged = after.filter((e) => bMap.has(e.description.trim().toLowerCase()));
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="mb-3 text-xs font-medium uppercase tracking-wider text-text-muted">Efectos Adversos</p>
      <ul className="space-y-1.5" role="list">
        {unchanged.map((e) => (
          <li key={`u-${e.description}`} className="flex items-center justify-between gap-2 text-sm text-text">
            <span>{e.description}</span>
            <AdverseEffectClassBadge classification={e.classification} />
          </li>
        ))}
        {removed.map((e) => (
          <li key={`r-${e.description}`} className="flex items-center justify-between gap-2 rounded-md bg-red-500/10 px-2 py-1 text-sm text-red-400 line-through decoration-red-400/50">
            <span>{e.description}</span>
            <AdverseEffectClassBadge classification={e.classification} />
          </li>
        ))}
        {added.map((e) => (
          <li key={`a-${e.description}`} className="flex items-center justify-between gap-2 rounded-md bg-emerald-500/10 px-2 py-1 text-sm text-emerald-400">
            <span>{e.description}</span>
            <AdverseEffectClassBadge classification={e.classification} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Aplana grupos a entradas "sistema :: efecto" para diferenciar. */
function flattenGroups(groups: AdverseEffectGroup[]): { key: string; label: string }[] {
  return groups.flatMap((g) =>
    g.effects.map((e) => ({
      key: `${g.system.trim().toLowerCase()}::${e.description.trim().toLowerCase()}`,
      label: `${g.system} — ${e.description} (${e.frequency.replace(/_/g, " ")}${e.serious ? ", grave" : ""})`,
    })),
  );
}

/** Efectos adversos ESTRUCTURADOS: diff por "sistema — efecto" (verde/rojo). */
function GroupedAdverseDiff({
  before,
  after,
}: {
  before: AdverseEffectGroup[];
  after: AdverseEffectGroup[];
}): JSX.Element {
  const b = flattenGroups(before);
  const a = flattenGroups(after);
  const bKeys = new Set(b.map((x) => x.key));
  const aKeys = new Set(a.map((x) => x.key));
  const removed = b.filter((x) => !aKeys.has(x.key));
  const added = a.filter((x) => !bKeys.has(x.key));
  const unchanged = a.filter((x) => bKeys.has(x.key));
  const changed = added.length > 0 || removed.length > 0;
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="mb-3 text-xs font-medium uppercase tracking-wider text-text-muted">
        Efectos Adversos (por sistema)
        {changed && (
          <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-normal text-amber-400">
            Modificado
          </span>
        )}
      </p>
      <ul className="space-y-1" role="list">
        {unchanged.map((x) => (
          <li key={`u-${x.key}`} className="flex items-start gap-2 text-sm text-text">
            <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted" />
            {x.label}
          </li>
        ))}
        {removed.map((x) => (
          <li key={`r-${x.key}`} className="flex items-start gap-2 rounded-md bg-red-500/10 px-2 py-1 text-sm text-red-400 line-through decoration-red-400/50">
            <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
            {x.label}
          </li>
        ))}
        {added.map((x) => (
          <li key={`a-${x.key}`} className="flex items-start gap-2 rounded-md bg-emerald-500/10 px-2 py-1 text-sm text-emerald-400">
            <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
            {x.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Posología ESTRUCTURADA: diff por población (texto antes/después, +/− secciones). */
function PosologyDiff({
  before,
  after,
}: {
  before: PosologySection[];
  after: PosologySection[];
}): JSX.Element {
  const bMap = new Map(before.map((s) => [s.population.trim().toLowerCase(), s]));
  const aMap = new Map(after.map((s) => [s.population.trim().toLowerCase(), s]));
  const populations = [...new Set([...before, ...after].map((s) => s.population.trim()))];
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="mb-3 text-xs font-medium uppercase tracking-wider text-text-muted">Posología (por población)</p>
      <div className="space-y-3">
        {populations.map((pop) => {
          const key = pop.toLowerCase();
          const bs = bMap.get(key);
          const as = aMap.get(key);
          const removed = bs && !as;
          const added = as && !bs;
          const changed = bs && as && bs.text.trim() !== as.text.trim();
          return (
            <div key={pop}>
              <p className={`text-xs font-semibold ${added ? "text-emerald-400" : removed ? "text-red-400" : "text-text"}`}>
                {pop}
                {added && " (agregada)"}
                {removed && " (removida)"}
              </p>
              {changed ? (
                <>
                  <p className="mt-0.5 whitespace-pre-line rounded bg-red-500/5 px-2 py-1 text-sm text-text line-through decoration-red-400/40">{bs.text}</p>
                  <p className="mt-1 whitespace-pre-line rounded bg-emerald-500/5 px-2 py-1 text-sm text-text">{as.text}</p>
                </>
              ) : (
                <p className={`mt-0.5 whitespace-pre-line text-sm ${added ? "text-emerald-400" : removed ? "text-red-400 line-through decoration-red-400/40" : "text-text"}`}>
                  {(as ?? bs)?.text}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/** Props del componente FichaDiff. */
interface FichaDiffProps {
  /** Versión base (propuesta IA, o la propuesta original para el revisor). */
  proposed: DrugFichaContent;
  /** Versión nueva (sugerencia del revisor, o su edición actual). */
  suggestion: DrugFichaContent;
}

/**
 * Vista diff completa entre dos versiones de la ficha (verde=agregado, rojo=removido).
 *
 * @param props base y nueva versión a comparar
 * @returns la vista comparativa campo por campo
 */
export function FichaDiff({ proposed, suggestion }: FichaDiffProps): JSX.Element {
  const propGroups = proposed.adverse_effect_groups ?? [];
  const sugGroups = suggestion.adverse_effect_groups ?? [];
  const useGroupedAE = propGroups.length > 0 || sugGroups.length > 0;

  const propSecs = proposed.posology_sections ?? [];
  const sugSecs = suggestion.posology_sections ?? [];
  const usePosSections = propSecs.length > 0 || sugSecs.length > 0;

  return (
    <section aria-label="Diferencias entre versiones (verde agregado, rojo removido)" className="space-y-4">
      <TextDiffField label="Mecanismo de Accion" before={proposed.mechanism} after={suggestion.mechanism} />
      <StringArrayDiffField label="Indicaciones" before={proposed.indications} after={suggestion.indications} />
      <StringArrayDiffField label="Contraindicaciones" before={proposed.contraindications} after={suggestion.contraindications} />

      {usePosSections ? (
        <PosologyDiff before={propSecs} after={sugSecs} />
      ) : (
        <TextDiffField label="Posologia" before={proposed.posology} after={suggestion.posology} />
      )}

      {useGroupedAE ? (
        <GroupedAdverseDiff before={propGroups} after={sugGroups} />
      ) : (
        <FlatAdverseDiff before={proposed.adverse_effects} after={suggestion.adverse_effects} />
      )}

      <TextDiffField label="Interacciones (texto)" before={proposed.interactions_text} after={suggestion.interactions_text} />
      <TextDiffField label="Embarazo" before={proposed.pregnancy ?? proposed.pregnancy_category} after={suggestion.pregnancy ?? suggestion.pregnancy_category} />
      <TextDiffField label="Lactancia" before={proposed.lactation ?? proposed.lactation_safety} after={suggestion.lactation ?? suggestion.lactation_safety} />
    </section>
  );
}
