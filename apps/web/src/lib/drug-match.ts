/**
 * Lógica reutilizable de coincidencia y ranking de fármacos.
 *
 * Extraída de `mock-drugs.ts` para compartirla entre el dataset mock y el
 * cliente HTTP real (`drug-api.ts`): la misma función `matchDrug` evalúa tanto
 * los `MockDrug` de ejemplo como los `Drug` que devuelve la API (un `Drug` real
 * es asignable a `MockDrug` porque éste es un `Pick<Drug, …>`).
 *
 * No tiene efectos secundarios ni latencia simulada: es pura lógica de match.
 */

import type { Country, Drug } from "@medex/types";

/**
 * Subconjunto de `Drug` que la búsqueda necesita exponer. Tanto los datos mock
 * como un `Drug` real de la API satisfacen esta forma.
 */
export type MockDrug = Pick<
  Drug,
  | "id"
  | "generic_name"
  | "brand_names"
  | "atc_code"
  | "digemid_id"
  | "drug_class"
  | "indications"
> &
  // Flags clínicos: presentes en los `Drug` reales de la API, opcionales para
  // el dataset mock (que no los define). Se muestran como badge si vienen.
  Partial<Pick<Drug, "is_essential_who" | "therapeutic_margin_narrow">>;

/** Campo por el que un fármaco coincidió con la búsqueda. */
export type DrugMatchType =
  | "generic"
  | "brand"
  | "indication"
  | "atc"
  | "digemid"
  | "class";

/** Resultado de búsqueda: el fármaco + dónde y cómo coincidió. */
export interface DrugSearchResult {
  drug: MockDrug;
  /** Tipo de coincidencia (genérico, marca, enfermedad, código…). */
  matchType: DrugMatchType;
  /** Texto exacto donde ocurrió la coincidencia (marca, indicación, código…). */
  matchText: string;
  /** País, sólo cuando la coincidencia fue por nombre comercial. */
  matchCountry?: Country;
}

/**
 * Normaliza texto: minúsculas y sin tildes, para una búsqueda tolerante.
 *
 * @param value texto a normalizar
 * @returns el texto en minúsculas y sin signos diacríticos
 */
export function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    // Elimina los signos diacríticos combinantes (rango U+0300–U+036F).
    .replace(/[̀-ͯ]/g, "");
}

/**
 * Prioridad de orden de los resultados según el tipo de coincidencia
 * (menor = más relevante): genérico → marca → enfermedad → ATC → DIGEMID → clase.
 */
export const MATCH_PRIORITY: Record<DrugMatchType, number> = {
  generic: 0,
  brand: 1,
  indication: 2,
  atc: 3,
  digemid: 4,
  class: 5,
};

/**
 * Calcula la mejor coincidencia de un fármaco contra el término, evaluando los
 * campos por orden de prioridad clínica: genérico → marca → enfermedad →
 * código ATC → DIGEMID → clase. Devuelve `null` si no coincide en ninguno.
 *
 * @param drug fármaco a evaluar (mock o real, vía `MockDrug`)
 * @param normalizedQuery término ya normalizado (minúsculas, sin tildes)
 * @returns el resultado con su tipo de coincidencia, o `null`
 */
export function matchDrug(
  drug: MockDrug,
  normalizedQuery: string,
): DrugSearchResult | null {
  const q = normalizedQuery;

  if (normalize(drug.generic_name).includes(q)) {
    return { drug, matchType: "generic", matchText: drug.generic_name };
  }

  const brand = drug.brand_names.find((b) => normalize(b.name).includes(q));
  if (brand) {
    return { drug, matchType: "brand", matchText: brand.name, matchCountry: brand.country };
  }

  const indication = drug.indications.find((i) => normalize(i).includes(q));
  if (indication) {
    return { drug, matchType: "indication", matchText: indication };
  }

  if (drug.atc_code && normalize(drug.atc_code).includes(q)) {
    return { drug, matchType: "atc", matchText: drug.atc_code };
  }

  if (drug.digemid_id && normalize(drug.digemid_id).includes(q)) {
    return { drug, matchType: "digemid", matchText: drug.digemid_id };
  }

  if (drug.drug_class && normalize(drug.drug_class).includes(q)) {
    return { drug, matchType: "class", matchText: drug.drug_class };
  }

  return null;
}

/**
 * Ordena los resultados por prioridad de coincidencia y, a igualdad, alfabético
 * por nombre genérico. Devuelve una nueva lista (no muta la entrada).
 *
 * @param results resultados de búsqueda a ordenar
 * @returns los resultados ordenados por relevancia
 */
export function rankResults(results: DrugSearchResult[]): DrugSearchResult[] {
  return [...results].sort((a, b) => {
    const byType = MATCH_PRIORITY[a.matchType] - MATCH_PRIORITY[b.matchType];
    return byType !== 0
      ? byType
      : a.drug.generic_name.localeCompare(b.drug.generic_name);
  });
}
