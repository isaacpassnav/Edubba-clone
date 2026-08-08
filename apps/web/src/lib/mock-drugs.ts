/**
 * Datos mock de medicamentos para la home search-first.
 *
 * NO consume la API real (sin credenciales en esta fase). Cada entrada es un
 * subconjunto tipado de `Drug` con los campos que la búsqueda necesita exponer:
 * id, generic_name, brand_names, atc_code, digemid_id, drug_class e indications
 * (enfermedades / usos).
 *
 * Cuando exista el endpoint real (`GET /api/drugs/search`), este módulo se
 * reemplaza por el cliente HTTP correspondiente manteniendo la firma de
 * `searchMockDrugs`.
 */

import {
  matchDrug,
  normalize,
  rankResults,
  type DrugMatchType,
  type DrugSearchResult,
  type MockDrug,
} from "./drug-match";

// Re-exporta los tipos/lógica de match para no romper los imports existentes
// (SearchBar, useDrugSearch, interacciones… importan desde `@/lib/mock-drugs`).
export type { DrugMatchType, DrugSearchResult, MockDrug };

/**
 * ~10 fármacos representativos con marcas LATAM (PE/AR/CO/MX), códigos e
 * indicaciones (enfermedades/usos). Datos ilustrativos, no validados clínicamente.
 */
export const MOCK_DRUGS: MockDrug[] = [
  {
    id: "drg-metformina",
    generic_name: "Metformina",
    atc_code: "A10BA02",
    digemid_id: "EG-04521",
    drug_class: "Biguanida (antidiabético oral)",
    indications: ["Diabetes tipo 2", "Resistencia a la insulina", "Síndrome de ovario poliquístico"],
    brand_names: [
      { country: "PE", name: "Glucophage" },
      { country: "MX", name: "Dabex" },
      { country: "AR", name: "Glucaminol" },
      { country: "CO", name: "Gliformin" },
    ],
  },
  {
    id: "drg-ibuprofeno",
    generic_name: "Ibuprofeno",
    atc_code: "M01AE01",
    digemid_id: "EG-01188",
    drug_class: "AINE (antiinflamatorio no esteroideo)",
    indications: ["Dolor", "Fiebre", "Inflamación", "Artritis"],
    brand_names: [
      { country: "PE", name: "Doloral" },
      { country: "MX", name: "Advil" },
      { country: "AR", name: "Ibupirac" },
      { country: "CO", name: "Dolofen" },
    ],
  },
  {
    id: "drg-warfarina",
    generic_name: "Warfarina",
    atc_code: "B01AA03",
    digemid_id: "EG-02077",
    drug_class: "Anticoagulante cumarínico",
    indications: ["Trombosis venosa profunda", "Fibrilación auricular", "Embolia pulmonar"],
    brand_names: [
      { country: "PE", name: "Coumadin" },
      { country: "MX", name: "Coumadin" },
      { country: "AR", name: "Circuvit" },
      { country: "CO", name: "Coumadin" },
    ],
  },
  {
    id: "drg-amoxicilina",
    generic_name: "Amoxicilina",
    atc_code: "J01CA04",
    digemid_id: "EG-00934",
    drug_class: "Antibiótico betalactámico (penicilina)",
    indications: ["Infección respiratoria", "Otitis media", "Infección urinaria", "Faringitis"],
    brand_names: [
      { country: "PE", name: "Amoxil" },
      { country: "MX", name: "Amoxil" },
      { country: "AR", name: "Trifamox" },
      { country: "CO", name: "Servamox" },
    ],
  },
  {
    id: "drg-paracetamol",
    generic_name: "Paracetamol",
    atc_code: "N02BE01",
    digemid_id: "EG-00102",
    drug_class: "Analgésico / antipirético",
    indications: ["Dolor", "Fiebre"],
    brand_names: [
      { country: "PE", name: "Panadol" },
      { country: "MX", name: "Tempra" },
      { country: "AR", name: "Tafirol" },
      { country: "CO", name: "Dolex" },
    ],
  },
  {
    id: "drg-omeprazol",
    generic_name: "Omeprazol",
    atc_code: "A02BC01",
    digemid_id: "EG-03310",
    drug_class: "Inhibidor de la bomba de protones",
    indications: ["Reflujo gastroesofágico", "Úlcera péptica", "Gastritis"],
    brand_names: [
      { country: "PE", name: "Losec" },
      { country: "MX", name: "Losec" },
      { country: "AR", name: "Gastrimut" },
      { country: "CO", name: "Omepral" },
    ],
  },
  {
    id: "drg-losartan",
    generic_name: "Losartán",
    atc_code: "C09CA01",
    digemid_id: "EG-02845",
    drug_class: "Antagonista del receptor de angiotensina II (ARA-II)",
    indications: ["Hipertensión arterial", "Nefropatía diabética", "Insuficiencia cardíaca"],
    brand_names: [
      { country: "PE", name: "Cozaar" },
      { country: "MX", name: "Cozaar" },
      { country: "AR", name: "Loctenk" },
      { country: "CO", name: "Hyzaar" },
    ],
  },
  {
    id: "drg-atorvastatina",
    generic_name: "Atorvastatina",
    atc_code: "C10AA05",
    digemid_id: "EG-03987",
    drug_class: "Estatina (hipolipemiante)",
    indications: ["Hipercolesterolemia", "Dislipidemia", "Prevención cardiovascular"],
    brand_names: [
      { country: "PE", name: "Lipitor" },
      { country: "MX", name: "Lipitor" },
      { country: "AR", name: "Liparex" },
      { country: "CO", name: "Atorlip" },
    ],
  },
  {
    id: "drg-sertralina",
    generic_name: "Sertralina",
    atc_code: "N06AB06",
    digemid_id: "EG-05120",
    drug_class: "Inhibidor selectivo de la recaptación de serotonina (ISRS)",
    indications: ["Depresión", "Trastorno de ansiedad", "Trastorno obsesivo compulsivo", "Trastorno de pánico"],
    brand_names: [
      { country: "PE", name: "Zoloft" },
      { country: "MX", name: "Altruline" },
      { country: "AR", name: "Insertec" },
      { country: "CO", name: "Sertex" },
    ],
  },
  {
    id: "drg-salbutamol",
    generic_name: "Salbutamol",
    atc_code: "R03AC02",
    digemid_id: "EG-01756",
    drug_class: "Agonista beta-2 adrenérgico (broncodilatador)",
    indications: ["Asma", "EPOC", "Broncoespasmo"],
    brand_names: [
      { country: "PE", name: "Ventolin" },
      { country: "MX", name: "Ventolin" },
      { country: "AR", name: "Ventolin" },
      { country: "CO", name: "Salbutalan" },
    ],
  },
];

/**
 * Busca fármacos en el dataset mock simulando la latencia de red (~120ms).
 *
 * Reutiliza `matchDrug`/`normalize`/`rankResults` de `drug-match.ts`. Coincide
 * por nombre genérico, marca, enfermedad/indicación, código ATC, código DIGEMID
 * y clase, y ordena por prioridad de coincidencia y luego alfabético. Devuelve
 * un array vacío para consultas vacías o sólo-espacios.
 *
 * @param query término de búsqueda introducido por el usuario
 * @returns promesa con las coincidencias y su contexto de match
 */
export async function searchMockDrugs(query: string): Promise<DrugSearchResult[]> {
  const q = normalize(query.trim());

  if (q.length === 0) {
    return [];
  }

  // Simula la latencia de un round-trip a la API real.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 120);
  });

  const matches = MOCK_DRUGS.map((drug) => matchDrug(drug, q)).filter(
    (result): result is DrugSearchResult => result !== null,
  );

  return rankResults(matches);
}
