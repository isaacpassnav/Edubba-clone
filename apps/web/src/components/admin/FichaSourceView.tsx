"use client";

/**
 * FichaSourceView — vista de una unica version de ficha (solo lectura).
 *
 * Muestra todos los campos de DrugFichaContent en un layout de lectura limpio.
 * Se usa para mostrar el ingles original (source_en) o la propuesta en espanol
 * (proposed) en la vista comparativa lado a lado del super admin.
 */

import type { AdverseEffect, DrugFichaContent } from "@medex/types";
import { AdverseEffectClassBadge } from "@/components/admin/AdverseEffectClassBadge";
import { AdverseEffectGroups } from "@/components/drug/AdverseEffectGroups";
import { PosologySections } from "@/components/drug/PosologySections";

// ---------------------------------------------------------------------------
// Subcomponentes
// ---------------------------------------------------------------------------

/** Props del campo de texto de solo lectura. */
interface ReadFieldProps {
  label: string;
  value: string | null;
}

/**
 * Campo de texto de solo lectura con etiqueta.
 *
 * @param props label y valor a mostrar
 * @returns el campo formateado
 */
function ReadField({ label, value }: ReadFieldProps): JSX.Element {
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <p className="text-sm text-text">
        {value ? value : <span className="italic text-text-muted">—</span>}
      </p>
    </div>
  );
}

/** Props del campo de array de strings de solo lectura. */
interface ReadArrayFieldProps {
  label: string;
  items: string[];
}

/**
 * Lista de ítems de solo lectura con etiqueta.
 *
 * @param props label e items a mostrar
 * @returns la lista formateada
 */
function ReadArrayField({ label, items }: ReadArrayFieldProps): JSX.Element {
  // Defensivo: el JSON almacenado puede traer el campo null/ausente.
  const list = Array.isArray(items) ? items : [];
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wider text-text-muted">
        {label}
      </p>
      {list.length === 0 ? (
        <p className="text-sm italic text-text-muted">—</p>
      ) : (
        <ul className="space-y-1" role="list" aria-label={label}>
          {list.map((item) => (
            <li key={item} className="flex items-start gap-2 text-sm text-text">
              <span
                aria-hidden={true}
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted"
              />
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Props del campo de efectos adversos de solo lectura. */
interface ReadAdverseEffectsProps {
  effects: AdverseEffect[];
}

/**
 * Lista de efectos adversos de solo lectura con clasificacion visual.
 *
 * @param props efectos adversos a mostrar
 * @returns la lista de efectos adversos formateada
 */
function ReadAdverseEffects({ effects }: ReadAdverseEffectsProps): JSX.Element {
  // Defensivo: el JSON almacenado puede traer el campo null/ausente.
  const list = Array.isArray(effects) ? effects : [];
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wider text-text-muted">
        Efectos Adversos
      </p>
      {list.length === 0 ? (
        <p className="text-sm italic text-text-muted">—</p>
      ) : (
        <ul
          className="space-y-1.5"
          role="list"
          aria-label="Efectos adversos"
        >
          {list.map((effect, index) => (
            <li
              key={`${effect.description}-${index}`}
              className="flex items-center justify-between gap-2"
            >
              <span className="text-sm text-text">{effect.description}</span>
              <AdverseEffectClassBadge classification={effect.classification} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/** Props del componente FichaSourceView. */
interface FichaSourceViewProps {
  /** Titulo de la version (ej. "Ingles original", "Propuesta en espanol"). */
  title: string;
  /** Contenido de la ficha a mostrar. */
  content: DrugFichaContent;
  /** Clase adicional para el contenedor. */
  className?: string;
}

/**
 * Vista de solo lectura de una version completa de la ficha farmacologica.
 * Muestra todos los campos de DrugFichaContent en un layout limpio.
 *
 * @param props titulo, contenido y clase opcional
 * @returns la vista de la ficha en modo lectura
 */
export function FichaSourceView({
  title,
  content,
  className = "",
}: FichaSourceViewProps): JSX.Element {
  return (
    <section
      aria-label={`Version: ${title}`}
      className={`rounded-2xl border border-border bg-surface p-5 space-y-5 ${className}`}
    >
      {/* Titulo de la version */}
      <h3 className="font-display text-sm font-semibold text-text">{title}</h3>

      <ReadField label="Mecanismo de Accion" value={content.mechanism} />
      <ReadArrayField label="Indicaciones" items={content.indications} />
      <ReadArrayField label="Contraindicaciones" items={content.contraindications} />

      {/* Posología: estructurada por población si existe, si no texto plano. */}
      {content.posology_sections && content.posology_sections.length > 0 ? (
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-text-muted">
            Posología (por población)
          </p>
          <PosologySections sections={content.posology_sections} />
        </div>
      ) : (
        <ReadField label="Posologia" value={content.posology} />
      )}

      {/* Efectos adversos: agrupados por sistema si existe estructura, si no plano. */}
      {content.adverse_effect_groups && content.adverse_effect_groups.length > 0 ? (
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-text-muted">
            Efectos Adversos (por sistema)
          </p>
          <AdverseEffectGroups groups={content.adverse_effect_groups} />
        </div>
      ) : (
        <ReadAdverseEffects effects={content.adverse_effects} />
      )}

      <ReadField label="Interacciones (texto)" value={content.interactions_text} />

      {/* Embarazo / lactancia: separados si existen, si no los legacy. */}
      <ReadField
        label="Embarazo"
        value={content.pregnancy ?? content.pregnancy_category}
      />
      <ReadField
        label="Lactancia"
        value={content.lactation ?? content.lactation_safety}
      />
    </section>
  );
}
