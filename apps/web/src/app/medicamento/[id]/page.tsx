import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Syringe } from "lucide-react";
import type {
  AdverseEffectGroup,
  Drug,
  PosologySection,
  VaccineScheduleEntry,
} from "@medex/types";
import { AppHeader } from "@/components/layout/AppHeader";
import { getDrugById } from "@/lib/drug-api";
import { getScheduleByDrug } from "@/lib/vaccination-api";
import { resolveVaccineKeyByDrug } from "@/lib/vaccines-api";
import { createClient } from "@/lib/supabase/server";
import { getMockDrugDetail, type DrugDetail } from "@/lib/mock-drug-details";
import { MonographSection } from "@/components/drug/MonographSection";
import { BrandNamesSection } from "@/components/drug/BrandNamesSection";
import { DrugBadges } from "@/components/drug/DrugBadges";
import { DosageTable } from "@/components/drug/DosageTable";
import { AdverseEffectsList } from "@/components/drug/AdverseEffectsList";
import { AdverseEffectGroups } from "@/components/drug/AdverseEffectGroups";
import { PosologySections } from "@/components/drug/PosologySections";
import { InteractionList } from "@/components/drug/InteractionList";
import { ShowMore } from "@/components/drug/ShowMore";

/** Props de la página de ficha de medicamento (ruta dinámica `[id]`). */
interface DrugDetailPageProps {
  params: { id: string };
  /** Query params; `from` indica el origen para el botón "Volver" contextual. */
  searchParams: { from?: string };
}

/**
 * Destinos del botón "Volver" según el origen (`?from=`). Permite que la ficha
 * regrese a la sección desde la que se abrió en lugar de ir siempre a `/app`.
 * Cualquier valor no listado cae al default (`/app`).
 */
const BACK_DEFAULT = { href: "/app", label: "Volver" } as const;
const BACK_TARGETS: Record<string, { href: string; label: string }> = {
  psicofarmacos: { href: "/psicofarmacos", label: "Volver a Psicofármacos" },
};

/**
 * Vista normalizada de la ficha: une el `Drug` real de la API y el `DrugDetail`
 * mock en una forma común para el render.
 *
 * Las dosis e interacciones tienen dos representaciones según el origen:
 *   - **API real:** texto libre en español (`posology` / `interactions_text`),
 *     que puede venir poblado o `null`.
 *   - **Mock:** datos estructurados (`dosage_guides` / `interactions`) que
 *     alimentan los componentes `DosageTable` / `InteractionList`.
 *
 * El campo `source` decide qué rama se renderiza para esas dos secciones.
 */
interface DrugView {
  /** Origen de los datos, para decidir el render de dosis/interacciones. */
  source: "api" | "mock";
  generic_name: string;
  /** Nombres comerciales en Perú (limpios), solo en datos de la API. */
  brand_names: string[];
  drug_class: string | null;
  atc_code: string | null;
  digemid_id: string | null;
  rxnorm_id: string | null;
  is_essential_who: boolean;
  therapeutic_margin_narrow: boolean;
  route_of_administration: string[];
  mechanism: string | null;
  indications: string[];
  contraindications: string[];
  adverse_effects: Drug["adverse_effects"];
  pregnancy_category: string | null;
  lactation_safety: string | null;
  /** Posología en texto libre (rama API real); `null` si no hay dato. */
  posology: string | null;
  // ── Modelo ESTRUCTURADO (CIMA, migración 0016). NULL = usar el legacy. ──────
  /** Efectos adversos agrupados por sistema/órgano; NULL si no estructurado. */
  adverse_effect_groups: AdverseEffectGroup[] | null;
  /** Posología por población; NULL si no estructurado. */
  posology_sections: PosologySection[] | null;
  /** Embarazo separado y con formato; NULL si no estructurado. */
  pregnancy: string | null;
  /** Lactancia separada y con formato; NULL si no estructurado. */
  lactation: string | null;
  /** Interacciones en texto libre (rama API real); `null` si no hay dato. */
  interactions_text: string | null;
  /** Guías de dosificación estructuradas, sólo presentes en datos mock. */
  dosage_guides: DrugDetail["dosage_guides"] | null;
  /** Interacciones estructuradas, sólo presentes en datos mock. */
  interactions: DrugDetail["interactions"] | null;
  // ── Perfil psiquiátrico (solo rama API real; null en mock) ──────────────
  /** Clase psiquiátrica; gatilla la sección de perfil. `null` si no es psicofármaco. */
  psychotropic_class: string | null;
  onset_of_action: string | null;
  half_life: string | null;
  discontinuation_syndrome: string | null;
  dose_equivalence: string | null;
  monitoring: string | null;
}

/**
 * Normaliza un `Drug` real de la API al view-model de la ficha. La API ahora
 * provee `posology` e `interactions_text` (texto libre en español, posiblemente
 * `null`); los datos estructurados (`dosage_guides` / `interactions`) son
 * exclusivos del mock y por eso quedan en `null`.
 *
 * @param drug fármaco devuelto por la API
 * @returns la vista normalizada de la ficha
 */
function fromApiDrug(drug: Drug): DrugView {
  return {
    source: "api",
    generic_name: drug.generic_name,
    // Solo marcas de Perú (PE) por ahora; ya vienen limpias/deduplicadas.
    brand_names: drug.brand_names
      .filter((b) => b.country === "PE")
      .map((b) => b.name),
    drug_class: drug.drug_class,
    atc_code: drug.atc_code,
    digemid_id: drug.digemid_id,
    rxnorm_id: drug.rxnorm_id,
    is_essential_who: drug.is_essential_who,
    therapeutic_margin_narrow: drug.therapeutic_margin_narrow,
    route_of_administration: drug.route_of_administration,
    mechanism: drug.mechanism,
    indications: drug.indications,
    contraindications: drug.contraindications,
    adverse_effects: drug.adverse_effects,
    pregnancy_category: drug.pregnancy_category,
    lactation_safety: drug.lactation_safety,
    posology: drug.posology,
    interactions_text: drug.interactions_text,
    adverse_effect_groups: drug.adverse_effect_groups,
    posology_sections: drug.posology_sections,
    pregnancy: drug.pregnancy,
    lactation: drug.lactation,
    dosage_guides: null,
    interactions: null,
    psychotropic_class: drug.psychotropic_class,
    onset_of_action: drug.onset_of_action,
    half_life: drug.half_life,
    discontinuation_syndrome: drug.discontinuation_syndrome,
    dose_equivalence: drug.dose_equivalence,
    monitoring: drug.monitoring,
  };
}

/**
 * Normaliza una ficha mock (`DrugDetail`) al view-model de la ficha. Incluye
 * dosis e interacciones de ejemplo.
 *
 * @param detail ficha mock del fármaco
 * @returns la vista normalizada de la ficha
 */
function fromMockDetail(detail: DrugDetail): DrugView {
  return {
    source: "mock",
    generic_name: detail.generic_name,
    // El mock no trae nombres comerciales.
    brand_names: [],
    drug_class: detail.drug_class,
    atc_code: detail.atc_code,
    digemid_id: detail.digemid_id,
    rxnorm_id: null,
    is_essential_who: detail.is_essential_who,
    therapeutic_margin_narrow: detail.therapeutic_margin_narrow,
    route_of_administration: detail.route_of_administration,
    mechanism: detail.mechanism,
    indications: detail.indications,
    contraindications: detail.contraindications,
    adverse_effects: detail.adverse_effects,
    pregnancy_category: detail.pregnancy_category,
    lactation_safety: detail.lactation_safety,
    // El mock usa datos estructurados, no texto libre.
    posology: null,
    interactions_text: null,
    // El modelo estructurado CIMA solo existe en la rama de datos reales.
    adverse_effect_groups: null,
    posology_sections: null,
    pregnancy: null,
    lactation: null,
    dosage_guides: detail.dosage_guides,
    interactions: detail.interactions,
    // El perfil psiquiátrico solo existe en la rama de datos reales.
    psychotropic_class: null,
    onset_of_action: null,
    half_life: null,
    discontinuation_syndrome: null,
    dose_equivalence: null,
    monitoring: null,
  };
}

/** Props de `RealTextSection`. */
interface RealTextSectionProps {
  /** Texto libre en español proveniente de la API; `null` si no hay dato. */
  text: string | null;
  /** Mensaje a mostrar cuando `text` es `null`. */
  emptyMessage: string;
}

/**
 * Renderiza un campo de texto libre de la rama de datos REALES (p. ej.
 * `posology` o `interactions_text`). El texto suele ser largo y traer saltos de
 * línea de la ficha técnica, por lo que se respeta con `whitespace-pre-line` e
 * interlineado holgado. Si el dato es `null` (o sólo espacios), muestra el
 * `emptyMessage` indicado.
 *
 * @param props el texto a mostrar y el mensaje de vacío
 * @returns el párrafo con el texto real, o el aviso de "no disponible"
 */
function RealTextSection({ text, emptyMessage }: RealTextSectionProps): JSX.Element {
  // `typeof === "string"` tolera null Y undefined (un campo ausente del JSON).
  const hasText = typeof text === "string" && text.trim().length > 0;

  if (!hasText) {
    return <p className="text-sm text-text-muted">{emptyMessage}</p>;
  }

  return (
    <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">{text}</p>
  );
}

/** Props de `PsychiatricProfile`. */
interface PsychiatricProfileProps {
  /** Clase psiquiátrica (subtítulo de la sección). */
  psychotropicClass: string;
  onsetOfAction: string | null;
  halfLife: string | null;
  doseEquivalence: string | null;
  discontinuationSyndrome: string | null;
  monitoring: string | null;
}

/**
 * Sección "Perfil psiquiátrico" de la ficha: datos clínicos de alto valor del
 * módulo Salud Mental (inicio de acción, semivida, equivalencia de dosis,
 * síndrome de discontinuación y monitoreo). Solo se renderiza para fármacos con
 * `psychotropic_class`. Cada fila aparece únicamente si su dato está poblado; si
 * el fármaco está tagueado pero aún sin enriquecer, muestra un aviso discreto.
 *
 * @param props la clase psiquiátrica y los cinco campos del perfil
 * @returns la lista de definición del perfil, o un aviso de "en ampliación"
 */
function PsychiatricProfile({
  psychotropicClass,
  onsetOfAction,
  halfLife,
  doseEquivalence,
  discontinuationSyndrome,
  monitoring,
}: PsychiatricProfileProps): JSX.Element {
  // Orden de presentación clínico (etiqueta → valor).
  const rows: { label: string; value: string | null }[] = [
    { label: "Inicio de acción", value: onsetOfAction },
    { label: "Semivida (t½)", value: halfLife },
    { label: "Equivalencia de dosis", value: doseEquivalence },
    { label: "Síndrome de discontinuación", value: discontinuationSyndrome },
    { label: "Monitoreo", value: monitoring },
  ];
  const present = rows.filter(
    (r) => typeof r.value === "string" && r.value.trim().length > 0,
  );

  return (
    <div className="space-y-4">
      <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
        {psychotropicClass}
      </span>

      {present.length === 0 ? (
        <p className="text-sm text-text-muted">
          Perfil clínico en ampliación para este fármaco.
        </p>
      ) : (
        <dl className="space-y-3">
          {present.map((r) => (
            <div key={r.label}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                {r.label}
              </dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-text">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Props de `VaccinationCalendarBlock`. */
interface VaccinationCalendarBlockProps {
  /** Entradas del calendario asociadas a esta vacuna. */
  entries: VaccineScheduleEntry[];
  /**
   * vaccine_key de la primera entrada del bloque. Se usa para construir el
   * deep-link `/vacunacion?vaccine=<key>` del enlace "Ver calendario completo",
   * que abre el calendario directamente en la vacuna correspondiente.
   */
  deepLinkVaccineKey: string;
}

/**
 * Bloque "Calendario de vacunación" para fichas de biológicos (drug_class === "Vacuna").
 *
 * Muestra una tabla compacta con las entradas del esquema PAI (momento de
 * aplicación, dosis, vía e intervalo) y un enlace a /vacunacion para ver
 * el calendario completo.
 *
 * Solo se renderiza cuando `entries` tiene al menos un elemento; el Server
 * Component padre ya se encarga de no llamar a este componente con un array vacío.
 *
 * Accesibilidad:
 *   - Tabla con aria-label y th scope=col.
 *   - Enlace con aria-label descriptivo.
 *
 * @param props las entradas del calendario para esta vacuna
 * @returns la tabla compacta de entradas y el enlace al calendario completo
 */
function VaccinationCalendarBlock({
  entries,
  deepLinkVaccineKey,
}: VaccinationCalendarBlockProps): JSX.Element {
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table
          className="w-full min-w-[480px] text-left text-sm"
          aria-label="Entradas del calendario PAI para esta vacuna"
        >
          <caption className="sr-only">
            Calendario de vacunación PAI — entradas correspondientes a este biológico
          </caption>
          <thead>
            <tr className="border-b border-border bg-surface">
              <th
                scope="col"
                className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
              >
                Momento
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
              >
                Dosis
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
              >
                Vía
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-text-muted"
              >
                Intervalo
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr
                key={entry.id}
                className="border-b border-border last:border-0 transition-colors hover:bg-surface-elevated/50"
              >
                <td className="px-3 py-2.5 align-top text-sm text-text">
                  {entry.age_label}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 align-top text-sm text-text-muted">
                  {entry.dose_label}
                </td>
                <td className="px-3 py-2.5 align-top text-sm text-text-muted">
                  {entry.route ?? "—"}
                </td>
                <td className="px-3 py-2.5 align-top text-sm text-text-muted">
                  {entry.interval ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Deep-link al calendario en la vacuna exacta (?vaccine=<key>) */}
      <Link
        href={`/vacunacion?vaccine=${encodeURIComponent(deepLinkVaccineKey)}`}
        aria-label="Ver el calendario completo de vacunación PAI Perú (NTS 246)"
        className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Syringe aria-hidden={true} className="h-4 w-4 shrink-0" />
        Ver calendario completo
      </Link>
    </div>
  );
}

/**
 * Ficha de medicamento (monografía) — Server Component asíncrono.
 *
 * Primero intenta la API REAL (`getDrugById`): si responde, renderiza la
 * monografía con los campos reales, incluyendo posología e interacciones como
 * texto libre en español (`posology` / `interactions_text`). Si la API da
 * 404/null, cae a la ficha mock (`getMockDrugDetail`), que usa los componentes
 * estructurados `DosageTable` / `InteractionList`. Si tampoco existe, devuelve
 * un 404 vía `notFound()`.
 *
 * @param props parámetros de ruta (contiene el id del fármaco)
 * @returns la ficha del medicamento, o un 404 vía `notFound()`
 */
export default async function DrugDetailPage({
  params,
  searchParams,
}: DrugDetailPageProps): Promise<JSX.Element> {
  // Botón "Volver" contextual según el origen (?from=); default a /app.
  const back = BACK_TARGETS[searchParams.from ?? ""] ?? BACK_DEFAULT;
  // 1) Intento contra la API real. Como es un Server Component, el token de
  //    Supabase no está en `window`: lo leemos del server client (cookies) y lo
  //    reenviamos a la API, que protege /api/drugs/:id con el guard.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const apiDrug = await getDrugById(params.id, session?.access_token ?? null);

  // Redirect temprano para vacunas con ficha publicada en /vacunas.
  // IMPORTANTE: redirect() lanza una excepción especial de Next.js — NO se
  // envuelve en try/catch. resolveVaccineKeyByDrug maneja sus propios errores
  // y devuelve null en caso de fallo, por lo que redirect() solo se llama con
  // un vaccine_key real.
  if (
    apiDrug !== null &&
    apiDrug.drug_class === "Vacuna" &&
    session?.access_token !== undefined
  ) {
    const vaccineKey = await resolveVaccineKeyByDrug(
      apiDrug.med_drug_id,
      session.access_token,
    );
    if (vaccineKey !== null) {
      redirect(`/vacunas/${encodeURIComponent(vaccineKey)}`);
    }
  }

  let view: DrugView;
  if (apiDrug) {
    view = fromApiDrug(apiDrug);
  } else {
    // 2) Fallback a datos de ejemplo (con dosis e interacciones).
    const mockDetail = getMockDrugDetail(params.id);
    // 3) Si ninguna fuente lo tiene → 404.
    if (!mockDetail) {
      notFound();
    }
    view = fromMockDetail(mockDetail);
  }

  // Cross-link con el calendario PAI: solo para biológicos (drug_class "Vacuna")
  // con datos reales (no mock). Si la llamada falla, devuelve [] y se omite la sección.
  const vaccinationEntries: VaccineScheduleEntry[] =
    apiDrug !== null &&
    apiDrug.drug_class === "Vacuna" &&
    session?.access_token !== undefined
      ? await getScheduleByDrug(session.access_token, apiDrug.med_drug_id)
      : [];

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      {/* Volver al origen (sección desde la que se abrió la ficha) */}
      <Link
        href={back.href}
        className="inline-flex items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:text-text"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {back.label}
      </Link>

      {/* --- Encabezado --- */}
      <header className="mt-6 space-y-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
            {view.generic_name}
          </h1>
          {view.drug_class && <p className="text-text-muted">{view.drug_class}</p>}
        </div>

        <DrugBadges
          isEssentialWho={view.is_essential_who}
          therapeuticMarginNarrow={view.therapeutic_margin_narrow}
        />

        {/* Fila de códigos (ATC / DIGEMID / RxNorm, los que existan) */}
        {(view.atc_code || view.digemid_id || view.rxnorm_id) && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-text-muted">
            {view.atc_code && (
              <span>
                ATC <span className="text-text">{view.atc_code}</span>
              </span>
            )}
            {view.digemid_id && (
              <span>
                DIGEMID <span className="text-text">{view.digemid_id}</span>
              </span>
            )}
            {view.rxnorm_id && (
              <span>
                RxNorm <span className="text-text">{view.rxnorm_id}</span>
              </span>
            )}
          </p>
        )}

        {/* Vías de administración */}
        {view.route_of_administration.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-text-muted">Vías:</span>
            {view.route_of_administration.map((route) => (
              <span
                key={route}
                className="rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-text-muted"
              >
                {route}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* --- Secciones de la monografía --- */}
      <div className="mt-8 space-y-6">
        {view.brand_names.length > 0 && (
          <MonographSection title="Nombres comerciales (Perú)">
            <BrandNamesSection brands={view.brand_names} />
          </MonographSection>
        )}

        <MonographSection title="Dosis por población">
          <ShowMore>
            {view.posology_sections && view.posology_sections.length > 0 ? (
              // Modelo estructurado (CIMA): posología por población.
              <PosologySections sections={view.posology_sections} />
            ) : view.source === "mock" && view.dosage_guides ? (
              // Rama mock: datos estructurados → tabla por población.
              <DosageTable guides={view.dosage_guides} />
            ) : (
              // Rama API real legacy: posología en texto libre (o aviso si es null).
              <RealTextSection
                text={view.posology}
                emptyMessage="Posología no disponible para este fármaco."
              />
            )}
          </ShowMore>
        </MonographSection>

        {view.mechanism && (
          <MonographSection title="Mecanismo de acción">
            <ShowMore>
              <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">
                {view.mechanism}
              </p>
            </ShowMore>
          </MonographSection>
        )}

        {/* Perfil psiquiátrico (módulo Salud Mental): solo psicofármacos. */}
        {view.psychotropic_class && (
          <MonographSection title="Perfil psiquiátrico">
            <PsychiatricProfile
              psychotropicClass={view.psychotropic_class}
              onsetOfAction={view.onset_of_action}
              halfLife={view.half_life}
              doseEquivalence={view.dose_equivalence}
              discontinuationSyndrome={view.discontinuation_syndrome}
              monitoring={view.monitoring}
            />
          </MonographSection>
        )}

        {view.indications.length > 0 && (
          <MonographSection title="Indicaciones">
            <ul className="flex flex-wrap gap-2">
              {view.indications.map((indication) => (
                <li
                  key={indication}
                  className="rounded-md bg-primary/10 px-2.5 py-1 text-sm text-primary"
                >
                  {indication}
                </li>
              ))}
            </ul>
          </MonographSection>
        )}

        {view.contraindications.length > 0 && (
          <MonographSection title="Contraindicaciones">
            <ul className="space-y-1.5">
              {view.contraindications.map((item) => (
                <li key={item} className="flex gap-2 text-sm text-text">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-severity-mild"
                  />
                  {item}
                </li>
              ))}
            </ul>
          </MonographSection>
        )}

        {((view.adverse_effect_groups?.length ?? 0) > 0 ||
          view.adverse_effects.length > 0) && (
          <MonographSection title="Efectos adversos">
            <ShowMore collapsedHeight={320}>
              {view.adverse_effect_groups &&
              view.adverse_effect_groups.length > 0 ? (
                // Modelo estructurado (CIMA): agrupado por sistema/órgano.
                <AdverseEffectGroups groups={view.adverse_effect_groups} />
              ) : (
                // Legacy plano.
                <AdverseEffectsList effects={view.adverse_effects} />
              )}
            </ShowMore>
          </MonographSection>
        )}

        {(view.pregnancy ||
          view.lactation ||
          view.pregnancy_category ||
          view.lactation_safety) && (
          <MonographSection title="Embarazo y lactancia">
            <ShowMore>
            {view.pregnancy || view.lactation ? (
              // Modelo estructurado (CIMA): Embarazo y Lactancia separados, con formato.
              <dl className="space-y-4 text-sm">
                {view.pregnancy && (
                  <div>
                    <dt className="font-medium text-text">Embarazo</dt>
                    <dd className="mt-0.5 whitespace-pre-line leading-relaxed text-text-muted">
                      {view.pregnancy}
                    </dd>
                  </div>
                )}
                {view.lactation && (
                  <div>
                    <dt className="font-medium text-text">Lactancia</dt>
                    <dd className="mt-0.5 whitespace-pre-line leading-relaxed text-text-muted">
                      {view.lactation}
                    </dd>
                  </div>
                )}
              </dl>
            ) : view.pregnancy_category && view.lactation_safety ? (
              // Datos de ejemplo (mock): campos separados → etiquetas Embarazo/Lactancia.
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="font-medium text-text">Embarazo</dt>
                  <dd className="text-text-muted">{view.pregnancy_category}</dd>
                </div>
                <div>
                  <dt className="font-medium text-text">Lactancia</dt>
                  <dd className="text-text-muted">{view.lactation_safety}</dd>
                </div>
              </dl>
            ) : (
              // Legacy CIMA 4.6 combinado: cuerpo único, sin etiquetar mal una parte.
              <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">
                {view.pregnancy_category ?? view.lactation_safety}
              </p>
            )}
            </ShowMore>
          </MonographSection>
        )}

        <MonographSection title="Interacciones">
          <ShowMore>
            {view.source === "mock" && view.interactions ? (
              // Rama mock: interacciones estructuradas → lista con severidad.
              <InteractionList interactions={view.interactions} />
            ) : (
              // Rama API real: interacciones en texto libre (o aviso si es null).
              <RealTextSection
                text={view.interactions_text}
                emptyMessage="Información de interacciones no disponible."
              />
            )}
          </ShowMore>
        </MonographSection>

        {/* Calendario PAI — solo visible para vacunas con entradas publicadas */}
        {vaccinationEntries.length > 0 && (
          <MonographSection title="Calendario de vacunación">
            <VaccinationCalendarBlock
              entries={vaccinationEntries}
              deepLinkVaccineKey={vaccinationEntries[0]!.vaccine_key}
            />
          </MonographSection>
        )}
      </div>

      {/* --- Disclaimer --- */}
      <p className="mt-8 border-t border-border pt-6 text-xs text-text-muted">
        Herramienta de referencia educativa. No reemplaza criterio clínico.
      </p>
      </div>
    </div>
  );
}
