export interface AdverseEffect {
  description: string;
  classification: string;
}

export interface MedicationSource {
  project: string;
  file: string;
  importedFromMedex: boolean;
}

export interface Medication {
  id: string;
  medDrugId: string;
  genericName: string;
  sourceNameEn?: string | null;
  brandNames: string[];
  atcCode?: string | null;
  rxnormId?: string | null;
  digemidId?: string | null;
  ndcCode?: string | null;
  drugClass?: string | null;
  routeOfAdministration: string[];
  indications: string[];
  contraindications: string[];
  adverseEffects: AdverseEffect[];
  mechanism?: string | null;
  posology?: string | null;
  interactionsText?: string | null;
  pregnancyCategory?: string | null;
  lactationSafety?: string | null;
  therapeuticMarginNarrow: boolean;
  isEssentialWho: boolean;
  relatedInteractions: string[];
  version: number;
  source?: MedicationSource;
}

export interface DiagnosisNode {
  code: string;
  title: string;
  children?: DiagnosisNode[];
}

export type MedicationSearchMatch =
  | "generic"
  | "brand"
  | "identifier"
  | "class"
  | "content";

export interface MedicationSearchResult {
  medication: Medication;
  matchType: MedicationSearchMatch;
  score: number;
}
