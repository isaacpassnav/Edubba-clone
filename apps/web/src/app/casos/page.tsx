"use client";

/**
 * Ruta `/casos` — índice de casos clínicos de estudio de Edubba.
 *
 * Contenido educativo del Segmento 6 (estudiantes). Disponible para todos
 * los usuarios autenticados — no está gateado por módulo o plan.
 *
 * Los casos se presentan agrupados por profesión (Enfermería, Medicina,
 * Psiquiatría/Psicología). Un mismo caso puede aparecer en varias secciones
 * si tiene más de una profesión en su array `professions`.
 *
 * Selector de profesión: permite filtrar por una profesión específica o
 * ver todas las secciones (opción "Mostrar todos", valor por defecto).
 * Es filtro de UX puro en cliente — no afecta la seguridad.
 *
 * Los casos marcados `isExample: true` muestran un badge "Ejemplo" para
 * diferenciarlos del contenido oficial que proveerá el Product Owner.
 *
 * Header propio con enlace "Volver" a `/app` y wordmark Edubba (igual que
 * las demás secciones: calculadoras, psicofármacos).
 */

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, GraduationCap } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { CASES } from "@/lib/cases/registry";
import type { ClinicalCase, CaseLevel } from "@/lib/cases/types";

/** Grupos de profesión mostrados en el índice, en el orden de presentación. */
const PROFESSION_GROUPS: {
  key: "nurse" | "physician" | "psychologist";
  label: string;
  description: string;
}[] = [
  {
    key: "nurse",
    label: "Enfermería",
    description: "Valoración, cuidados y prevención",
  },
  {
    key: "physician",
    label: "Medicina",
    description: "Diagnóstico, terapéutica y urgencias",
  },
  {
    key: "psychologist",
    label: "Psiquiatría / Psicología",
    description: "Salud mental y abordaje psicofarmacológico",
  },
];

/**
 * Opciones del selector de profesión: las 3 profesiones + "Mostrar todos".
 * "Mostrar todos" es la última opción y el valor por defecto.
 */
const PROFESSION_SELECT_OPTIONS: {
  value: "nurse" | "physician" | "psychologist" | "all";
  label: string;
}[] = [
  { value: "nurse", label: "Enfermería" },
  { value: "physician", label: "Medicina" },
  { value: "psychologist", label: "Psicología / Psiquiatría" },
  { value: "all", label: "Mostrar todos" },
];

/** Etiquetas legibles para el nivel de dificultad. */
const LEVEL_LABELS: Record<CaseLevel, string> = {
  basico: "Básico",
  intermedio: "Intermedio",
  avanzado: "Avanzado",
};

/** Estilos de badge por nivel. */
const LEVEL_STYLES: Record<CaseLevel, string> = {
  basico: "bg-severity-none/15 text-severity-none",
  intermedio: "bg-severity-mild/15 text-severity-mild",
  avanzado: "bg-severity-moderate/15 text-severity-moderate",
};

/**
 * Card de un caso clínico en el listado de índice.
 *
 * @param props el caso clínico a mostrar
 * @returns el card con título, summary, badge de nivel y badge "Ejemplo"
 */
function CaseCard({ caso }: { caso: ClinicalCase }): JSX.Element {
  return (
    <li>
      <Link
        href={`/casos/${caso.id}`}
        className="group flex h-full min-h-[44px] flex-col gap-2 rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`Abrir caso: ${caso.title}`}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="font-display text-base font-semibold text-text group-hover:text-primary line-clamp-2">
            {caso.title}
          </p>
          <ChevronRight
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
          />
        </div>
        <p className="text-sm text-text-muted line-clamp-2">{caso.summary}</p>

        {/* Badges: nivel + ejemplo */}
        <div className="mt-auto flex flex-wrap items-center gap-1.5" aria-label="Etiquetas del caso">
          {caso.level !== undefined && (
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[caso.level]}`}
            >
              {LEVEL_LABELS[caso.level]}
            </span>
          )}
          {caso.isExample === true && (
            <span className="rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs text-text-muted">
              Ejemplo
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}

/**
 * Página índice de casos clínicos de estudio.
 *
 * Incluye un selector de profesión para filtrar por Enfermería, Medicina,
 * Psicología/Psiquiatría, o ver todas las secciones ("Mostrar todos", default).
 * El filtro es puramente de UX en cliente.
 *
 * @returns la página `/casos`
 */
export default function CasosPage(): JSX.Element {
  /** Profesión activa en el selector; "all" = mostrar todas las secciones. */
  const [selectedProfession, setSelectedProfession] = useState<
    "nurse" | "physician" | "psychologist" | "all"
  >("all");

  // En modo "all" se muestran todos los grupos. En modo filtrado, solo el
  // grupo de la profesión seleccionada.
  const visibleGroups =
    selectedProfession === "all"
      ? PROFESSION_GROUPS
      : PROFESSION_GROUPS.filter((g) => g.key === selectedProfession);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        {/* Encabezado de sección */}
        <div className="flex items-center gap-3">
          <GraduationCap aria-hidden="true" className="h-7 w-7 text-primary" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Casos de estudio
          </h1>
        </div>
        <p className="mt-2 text-sm text-text-muted">
          Casos clínicos educativos organizados por profesión. Cada caso incluye
          escenario, preguntas de opción múltiple y puntos clave de aprendizaje.
        </p>

        {/* Selector de profesión */}
        <div className="mt-6 flex flex-col gap-1.5">
          <label
            htmlFor="profession-select"
            className="text-xs font-medium text-text-muted"
          >
            Profesión
          </label>
          <select
            id="profession-select"
            value={selectedProfession}
            onChange={(e) =>
              setSelectedProfession(
                e.target.value as "nurse" | "physician" | "psychologist" | "all",
              )
            }
            aria-label="Seleccionar profesión para filtrar los casos"
            className="h-11 w-full max-w-xs rounded-xl border border-border bg-surface px-3 text-sm text-text transition-colors focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {PROFESSION_SELECT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Aviso de contenido de ejemplo */}
        <div
          role="note"
          aria-label="Aviso sobre el contenido de ejemplo"
          className="mt-6 rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm text-text-muted"
        >
          Los casos marcados como{" "}
          <span className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-xs">
            Ejemplo
          </span>{" "}
          son placeholders de estructura. El contenido clínico definitivo lo
          incorporará el equipo de contenido de Edubba.
        </div>

        {/* Secciones por profesión (filtradas según el selector) */}
        {visibleGroups.map((group) => {
          const groupCases = CASES.filter((c) =>
            c.professions.includes(group.key),
          );

          return (
            <section
              key={group.key}
              aria-labelledby={`section-${group.key}`}
              className="mt-10"
            >
              <div className="mb-4 border-b border-border pb-3">
                <h2
                  id={`section-${group.key}`}
                  className="font-display text-lg font-semibold text-text"
                >
                  {group.label}
                </h2>
                <p className="mt-0.5 text-sm text-text-muted">
                  {group.description}
                </p>
              </div>

              {groupCases.length > 0 ? (
                <ul
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                  aria-label={`Casos de ${group.label}`}
                >
                  {groupCases.map((caso) => (
                    <CaseCard key={caso.id} caso={caso} />
                  ))}
                </ul>
              ) : (
                <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-8 text-center">
                  <p className="text-sm text-text-muted">
                    Próximamente — casos de {group.label.toLowerCase()}.
                  </p>
                </div>
              )}
            </section>
          );
        })}

        {/* Disclaimer al pie */}
        <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
          Material educativo. No constituye guía de práctica clínica ni
          reemplaza la formación profesional supervisada.
        </p>
      </main>
    </div>
  );
}
