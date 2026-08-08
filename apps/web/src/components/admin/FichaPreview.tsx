"use client";

/**
 * FichaPreview — vista previa de cómo se vería la ficha PUBLICADA, con marcas de
 * control de versiones: lo AGREGADO en verde, lo REMOVIDO en rojo (tachado),
 * respecto a la versión base.
 *
 * Para TEXTO usa un diff por PALABRAS (un solo párrafo; solo las palabras
 * cambiadas se colorean). Para listas y efectos, diff por ítem. Muestra TODAS las
 * secciones (con "—" si están vacías) para que se vea la ficha completa.
 */

import { AlertOctagon } from "lucide-react";
import type {
  AdverseEffectFrequency,
  AdverseEffectGroup,
  DrugFichaContent,
  PosologySection,
} from "@medex/types";
import { ShowMore } from "@/components/drug/ShowMore";

/** Etiqueta de frecuencia. */
const FREQ_LABEL: Record<AdverseEffectFrequency, string> = {
  muy_frecuente: "Muy frecuente",
  frecuente: "Frecuente",
  poco_frecuente: "Poco frecuente",
  rara: "Rara",
  muy_rara: "Muy rara",
  desconocida: "No conocida",
};

/** Normaliza para comparar. */
const norm = (s: string): string => s.trim().toLowerCase();

/** Placeholder de sección vacía. */
function Empty(): JSX.Element {
  return <p className="text-sm italic text-text-muted">—</p>;
}

/** Sección con título tipo monografía + "Mostrar más" para contenido largo. */
function Section({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <h3 className="mb-3 font-display text-sm font-semibold text-text">{title}</h3>
      <ShowMore collapsedHeight={220}>{children}</ShowMore>
    </section>
  );
}

// ── Diff por palabras (texto) ────────────────────────────────────────────────

/** Token de diff por palabras. */
type DiffToken = { t: "same" | "add" | "rem"; v: string };

/**
 * Diff por PALABRAS entre dos textos (LCS): solo las palabras cambiadas se marcan.
 *
 * @param before texto base
 * @param after texto nuevo
 * @returns tokens de diff en orden de lectura
 */
function wordDiff(before: string, after: string): DiffToken[] {
  const a = before.split(/(\s+)/).filter((t) => t.length > 0);
  const b = after.split(/(\s+)/).filter((t) => t.length > 0);
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: "same", v: a[i]! }); i += 1; j += 1; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { out.push({ t: "rem", v: a[i]! }); i += 1; }
    else { out.push({ t: "add", v: b[j]! }); j += 1; }
  }
  while (i < n) { out.push({ t: "rem", v: a[i]! }); i += 1; }
  while (j < m) { out.push({ t: "add", v: b[j]! }); j += 1; }
  return out;
}

/** Texto con diff INLINE por palabras (solo las palabras cambiadas se colorean). */
function TextDiff({ base, current }: { base: string | null; current: string | null }): JSX.Element {
  const b = base?.trim() ?? "";
  const c = current?.trim() ?? "";
  if (!b && !c) return <Empty />;
  if (b === c) return <p className="whitespace-pre-line text-sm leading-relaxed text-text">{c}</p>;
  const tokens = wordDiff(b, c);
  return (
    <p className="whitespace-pre-line text-sm leading-relaxed">
      {tokens.map((tk, idx) => {
        if (tk.t === "same") return <span key={idx} className="text-text">{tk.v}</span>;
        if (tk.t === "add") return <span key={idx} className="rounded bg-emerald-500/15 text-emerald-400">{tk.v}</span>;
        return <span key={idx} className="rounded bg-red-500/15 text-red-400 line-through decoration-red-400/50">{tk.v}</span>;
      })}
    </p>
  );
}

/** Lista (indicaciones/contraindicaciones): agregados verde, removidos rojo tachado. */
function ListDiff({ base, current }: { base: string[]; current: string[] }): JSX.Element {
  const baseSet = new Set(base.map(norm));
  const curSet = new Set(current.map(norm));
  const removed = base.filter((i) => !curSet.has(norm(i)));
  if (current.length === 0 && removed.length === 0) return <Empty />;
  return (
    <ul className="space-y-1">
      {current.map((item, i) => {
        const added = !baseSet.has(norm(item));
        return (
          <li key={`c-${i}`} className="flex items-start gap-2 text-sm">
            <span aria-hidden={true} className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${added ? "bg-emerald-400" : "bg-text-muted"}`} />
            <span className={added ? "rounded bg-emerald-500/10 px-1 text-emerald-400" : "text-text"}>{item}</span>
          </li>
        );
      })}
      {removed.map((item, i) => (
        <li key={`r-${i}`} className="flex items-start gap-2 text-sm">
          <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
          <span className="rounded bg-red-500/10 px-1 text-red-400 line-through decoration-red-400/50">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** Posología por población con diff. */
function PosologyDiff({ base, current }: { base: PosologySection[]; current: PosologySection[] }): JSX.Element {
  const bMap = new Map(base.map((s) => [norm(s.population), s]));
  const cMap = new Map(current.map((s) => [norm(s.population), s]));
  const pops = [...new Set([...current, ...base].map((s) => s.population.trim()))];
  if (pops.length === 0) return <Empty />;
  return (
    <dl className="space-y-3">
      {pops.map((pop) => {
        const bs = bMap.get(norm(pop));
        const cs = cMap.get(norm(pop));
        const state = !bs ? "added" : !cs ? "removed" : "same";
        return (
          <div key={pop}>
            <dt className={`text-xs font-semibold uppercase tracking-wide ${state === "added" ? "text-emerald-400" : state === "removed" ? "text-red-400" : "text-text-muted"}`}>
              {pop}
            </dt>
            <dd className="mt-0.5">
              <TextDiff base={bs?.text ?? null} current={cs?.text ?? null} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Efectos adversos agrupados por sistema, con diff por efecto. */
function AdverseDiff({ base, current }: { base: AdverseEffectGroup[]; current: AdverseEffectGroup[] }): JSX.Element {
  const baseKeys = new Set<string>();
  for (const g of base) for (const e of g.effects) baseKeys.add(`${norm(g.system)}::${norm(e.description)}`);
  const curKeys = new Set<string>();
  for (const g of current) for (const e of g.effects) curKeys.add(`${norm(g.system)}::${norm(e.description)}`);

  const systems: string[] = [];
  const seen = new Set<string>();
  for (const g of [...current, ...base]) {
    if (!seen.has(norm(g.system))) { seen.add(norm(g.system)); systems.push(g.system.trim()); }
  }
  if (systems.length === 0) return <Empty />;

  const findGroup = (list: AdverseEffectGroup[], sys: string) => list.find((g) => norm(g.system) === norm(sys));

  return (
    <div className="space-y-4">
      {systems.map((sys) => {
        const cg = findGroup(current, sys);
        const bg = findGroup(base, sys);
        const curEffects = cg?.effects ?? [];
        const removedEffects = (bg?.effects ?? []).filter((e) => !curKeys.has(`${norm(sys)}::${norm(e.description)}`));
        return (
          <div key={sys}>
            <h4 className="mb-1.5 text-sm font-semibold text-text">{sys}</h4>
            <ul className="space-y-1.5">
              {curEffects.map((e, i) => {
                const added = !baseKeys.has(`${norm(sys)}::${norm(e.description)}`);
                return (
                  <li key={`c-${i}`} className="flex flex-wrap items-start gap-x-2 gap-y-1 text-sm">
                    <span aria-hidden={true} className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${e.serious ? "bg-severity-severe" : added ? "bg-emerald-400" : "bg-text-muted"}`} />
                    <span className={added ? "rounded bg-emerald-500/10 px-1 text-emerald-400" : "text-text"}>{e.description}</span>
                    <span className="inline-flex items-center rounded-full bg-surface-elevated px-2 py-0.5 text-xs text-text-muted">{FREQ_LABEL[e.frequency]}</span>
                    {e.serious && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-severity-severe/15 px-2 py-0.5 text-xs text-severity-severe">
                        <AlertOctagon aria-hidden={true} className="h-3 w-3" />Grave
                      </span>
                    )}
                  </li>
                );
              })}
              {removedEffects.map((e, i) => (
                <li key={`r-${i}`} className="flex flex-wrap items-start gap-x-2 gap-y-1 text-sm">
                  <span aria-hidden={true} className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
                  <span className="rounded bg-red-500/10 px-1 text-red-400 line-through decoration-red-400/50">{e.description}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Props de FichaPreview. */
interface FichaPreviewProps {
  /** Versión base (propuesta/original, normalizada igual que el editor). */
  base: DrugFichaContent;
  /** Versión actual (edición del revisor). */
  current: DrugFichaContent;
}

/**
 * Vista previa de la ficha completa con diff de colores (verde agregado / rojo removido).
 *
 * @param props versión base y actual
 * @returns la ficha renderizada con marcas de cambios
 */
export function FichaPreview({ base, current }: FichaPreviewProps): JSX.Element {
  const baseGroups = base.adverse_effect_groups ?? [];
  const curGroups = current.adverse_effect_groups ?? [];
  const baseSecs = base.posology_sections ?? [];
  const curSecs = current.posology_sections ?? [];

  // Una sección se muestra solo si HAY contenido (en base o en current) — así no
  // aparecen secciones vacías que confunden, pero sí TODO lo que tenga datos.
  const has = (...vals: (string | null | undefined | unknown[])[]): boolean =>
    vals.some((v) => (Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim().length > 0));

  const showPos = has(base.posology, current.posology) || baseSecs.length > 0 || curSecs.length > 0;
  const showMech = has(base.mechanism, current.mechanism);
  const showInd = has(base.indications, current.indications);
  const showContra = has(base.contraindications, current.contraindications);
  const showAE = baseGroups.length > 0 || curGroups.length > 0 || has(base.adverse_effects, current.adverse_effects);
  const showPregLact = has(
    base.pregnancy, current.pregnancy, base.pregnancy_category, current.pregnancy_category,
    base.lactation, current.lactation, base.lactation_safety, current.lactation_safety,
  );
  const showInter = has(base.interactions_text, current.interactions_text);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5 text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> agregado
        </span>
        <span className="inline-flex items-center gap-1.5 text-red-400">
          <span className="h-2 w-2 rounded-full bg-red-400" /> removido
        </span>
      </div>

      {showPos && (
        <Section title="Dosis por población">
          {curSecs.length > 0 || baseSecs.length > 0 ? (
            <PosologyDiff base={baseSecs} current={curSecs} />
          ) : (
            <TextDiff base={base.posology} current={current.posology} />
          )}
        </Section>
      )}

      {showMech && (
        <Section title="Mecanismo de acción">
          <TextDiff base={base.mechanism} current={current.mechanism} />
        </Section>
      )}

      {showInd && (
        <Section title="Indicaciones">
          <ListDiff base={base.indications} current={current.indications} />
        </Section>
      )}

      {showContra && (
        <Section title="Contraindicaciones">
          <ListDiff base={base.contraindications} current={current.contraindications} />
        </Section>
      )}

      {showAE && (
        <Section title="Efectos adversos">
          <AdverseDiff base={baseGroups} current={curGroups} />
        </Section>
      )}

      {showPregLact && (
        <Section title="Embarazo y lactancia">
          <div className="space-y-3">
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-text-muted">Embarazo</p>
              <TextDiff base={base.pregnancy ?? base.pregnancy_category} current={current.pregnancy ?? current.pregnancy_category} />
            </div>
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-text-muted">Lactancia</p>
              <TextDiff base={base.lactation ?? base.lactation_safety} current={current.lactation ?? current.lactation_safety} />
            </div>
          </div>
        </Section>
      )}

      {showInter && (
        <Section title="Interacciones">
          <TextDiff base={base.interactions_text} current={current.interactions_text} />
        </Section>
      )}
    </div>
  );
}
