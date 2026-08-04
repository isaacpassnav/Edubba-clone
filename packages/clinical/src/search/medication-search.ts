import Fuse from "fuse.js";

import type {
  Medication,
  MedicationSearchMatch,
  MedicationSearchResult,
} from "../types/clinical.ts";

export interface MedicationSearchOptions {
  selectedClass?: string;
  limit?: number;
}

export function normalizeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

export function levenshteinDistance(left: string, right: string): number {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);

  for (let column = 1; column <= right.length; column += 1) {
    rows[0]![column] = column;
  }

  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      rows[row]![column] = Math.min(
        rows[row - 1]![column]! + 1,
        rows[row]![column - 1]! + 1,
        rows[row - 1]![column - 1]! + cost,
      );
    }
  }

  return rows[left.length]![right.length]!;
}

function asSearchableValues(medication: Medication): string[] {
  return [
    medication.genericName,
    medication.sourceNameEn,
    medication.medDrugId,
    medication.atcCode,
    medication.rxnormId,
    medication.ndcCode,
    medication.digemidId,
    medication.drugClass,
    ...medication.brandNames,
    ...medication.routeOfAdministration,
    ...medication.indications,
    ...medication.contraindications,
    ...medication.relatedInteractions,
  ].filter((value): value is string => Boolean(value));
}

function fuzzyFieldScore(term: string, value: unknown, baseScore: number): number {
  const normalized = normalizeText(value);
  if (!normalized) {
    return Number.POSITIVE_INFINITY;
  }

  if (normalized === term) {
    return baseScore;
  }

  if (normalized.includes(term)) {
    return baseScore + 0.04;
  }

  const candidates = [
    normalized,
    ...normalized.split(" ").filter((token) => token.length >= 3),
  ];
  const maxDistance = Math.max(1, Math.floor(term.length * 0.34));
  const bestDistance = Math.min(
    ...candidates.map((candidate) => levenshteinDistance(term, candidate)),
  );

  return bestDistance <= maxDistance
    ? baseScore + bestDistance / Math.max(term.length, 1)
    : Number.POSITIVE_INFINITY;
}

function scoreMedication(
  medication: Medication,
  term: string,
): { matchType: MedicationSearchMatch; score: number } | null {
  const scoredFields: Array<{ matchType: MedicationSearchMatch; score: number }> = [
    { matchType: "generic", score: fuzzyFieldScore(term, medication.genericName, 0) },
    { matchType: "generic", score: fuzzyFieldScore(term, medication.sourceNameEn, 0.02) },
    ...medication.brandNames.map((brand) => ({
      matchType: "brand" as const,
      score: fuzzyFieldScore(term, brand, 0.03),
    })),
    ...[
      medication.medDrugId,
      medication.atcCode,
      medication.rxnormId,
      medication.ndcCode,
      medication.digemidId,
    ].map((identifier) => ({
      matchType: "identifier" as const,
      score: fuzzyFieldScore(term, identifier, 0.12),
    })),
    { matchType: "class", score: fuzzyFieldScore(term, medication.drugClass, 0.18) },
  ];

  const contentMatch = [
    ...medication.routeOfAdministration,
    ...medication.indications,
    ...medication.contraindications,
    medication.mechanism,
    medication.posology,
    medication.interactionsText,
    ...medication.relatedInteractions,
  ].some((value) => normalizeText(value).includes(term));

  if (contentMatch) {
    scoredFields.push({ matchType: "content", score: 0.34 });
  }

  const best = scoredFields
    .filter(({ score }) => Number.isFinite(score))
    .sort((left, right) => left.score - right.score)[0];

  return best ?? null;
}

function medicationMatchesClass(medication: Medication, selectedClass = "all"): boolean {
  return selectedClass === "all" || medication.drugClass === selectedClass;
}

export function createMedicationFuseIndex(medications: Medication[]): Fuse<Medication> {
  return new Fuse(medications, {
    includeScore: true,
    ignoreDiacritics: true,
    ignoreLocation: true,
    threshold: 0.34,
    keys: [
      { name: "genericName", weight: 0.36 },
      { name: "sourceNameEn", weight: 0.18 },
      { name: "brandNames", weight: 0.18 },
      { name: "medDrugId", weight: 0.1 },
      { name: "atcCode", weight: 0.08 },
      { name: "digemidId", weight: 0.06 },
      { name: "drugClass", weight: 0.04 },
    ],
  });
}

export function searchMedicationCatalog(
  medications: Medication[],
  query: string,
  options: MedicationSearchOptions = {},
): MedicationSearchResult[] {
  const term = normalizeText(query);
  if (term.length < 2) {
    return [];
  }

  const selectedClass = options.selectedClass ?? "all";
  const scored = medications
    .filter((medication) => medicationMatchesClass(medication, selectedClass))
    .map((medication) => {
      const match = scoreMedication(medication, term);
      return match ? { medication, ...match } : null;
    })
    .filter((result): result is MedicationSearchResult => result !== null)
    .sort((left, right) => left.score - right.score);

  if (scored.length > 0) {
    const bestScore = scored[0]!.score;
    return scored
      .filter(({ score }) => score <= Math.min(0.42, bestScore + 0.14))
      .slice(0, options.limit ?? 8);
  }

  return createMedicationFuseIndex(medications)
    .search(query)
    .filter((result) => (result.score ?? 1) <= 0.38)
    .map((result) => ({
      medication: result.item,
      matchType: "content" as const,
      score: result.score ?? 0.38,
    }))
    .filter((result) => medicationMatchesClass(result.medication, selectedClass))
    .slice(0, options.limit ?? 8);
}

export function buildSearchText(medication: Medication): string {
  return asSearchableValues(medication).join(" ");
}
