/**
 * Datos mock de la ficha de detalle (monografía) de cada medicamento.
 *
 * Complementa `mock-drugs.ts`: comparte los mismos `id` y datos base, y añade
 * el contenido clínico de la ficha (mecanismo, contraindicaciones, efectos
 * adversos, dosificación por población e interacciones).
 *
 * NO consume la API real (sin credenciales en esta fase). Cuando exista el
 * endpoint `GET /api/drugs/:id`, este módulo se reemplaza por el cliente HTTP
 * manteniendo la firma de `getMockDrugDetail`.
 *
 * AVISO: los datos clínicos son plausibles pero ILUSTRATIVOS, no validados.
 * Herramienta de referencia educativa — no reemplaza el criterio clínico.
 */

import type {
  AdverseEffect,
  BrandName,
  DosageGuide,
  InteractionSeverity,
} from "@medex/types";

/** Subconjunto de `DosageGuide` que la ficha necesita mostrar. */
export type DosageGuideEntry = Pick<
  DosageGuide,
  "population" | "dose_min" | "dose_max" | "unit" | "frequency" | "route" | "special_notes"
>;

/** Interacción mostrada en la ficha, apuntando a otro fármaco del set. */
export interface DrugInteractionEntry {
  /** Id del fármaco con el que interactúa (para enlazar a su ficha). */
  drug_id: string;
  /** Nombre genérico del fármaco con el que interactúa. */
  generic_name: string;
  /** Severidad de la interacción. */
  severity: InteractionSeverity;
  /** Efecto clínico esperado de la interacción. */
  clinical_effect: string;
  /** Recomendación de manejo clínico. */
  management: string;
}

/**
 * Detalle (monografía) de un medicamento. No replica todo el tipo `Drug`:
 * sólo los campos que la ficha renderiza.
 */
export interface DrugDetail {
  id: string;
  generic_name: string;
  brand_names: BrandName[];
  atc_code: string;
  digemid_id: string;
  drug_class: string;
  indications: string[];
  mechanism: string;
  contraindications: string[];
  adverse_effects: AdverseEffect[];
  pregnancy_category: string;
  lactation_safety: string;
  route_of_administration: string[];
  therapeutic_margin_narrow: boolean;
  is_essential_who: boolean;
  dosage_guides: DosageGuideEntry[];
  interactions: DrugInteractionEntry[];
}

/**
 * Mapa de fichas de detalle por id. Los ids coinciden con `MOCK_DRUGS`.
 * Datos clínicos ilustrativos, no validados.
 */
const MOCK_DRUG_DETAILS: Record<string, DrugDetail> = {
  "drg-metformina": {
    id: "drg-metformina",
    generic_name: "Metformina",
    atc_code: "A10BA02",
    digemid_id: "EG-04521",
    drug_class: "Biguanida (antidiabético oral)",
    brand_names: [
      { country: "PE", name: "Glucophage" },
      { country: "MX", name: "Dabex" },
      { country: "AR", name: "Glucaminol" },
      { country: "CO", name: "Gliformin" },
    ],
    mechanism:
      "Reduce la producción hepática de glucosa (gluconeogénesis), mejora la sensibilidad periférica a la insulina y disminuye la absorción intestinal de glucosa. No estimula la secreción de insulina, por lo que rara vez causa hipoglucemia en monoterapia.",
    indications: ["Diabetes tipo 2", "Resistencia a la insulina", "Síndrome de ovario poliquístico"],
    contraindications: [
      "Insuficiencia renal grave (TFG < 30 mL/min)",
      "Acidosis metabólica aguda o crónica",
      "Insuficiencia hepática grave",
      "Estados de hipoxia tisular o deshidratación severa",
    ],
    adverse_effects: [
      { description: "Molestias gastrointestinales (diarrea, náuseas, dolor abdominal)", classification: "common" },
      { description: "Sabor metálico", classification: "common" },
      { description: "Déficit de vitamina B12 con uso prolongado", classification: "rare" },
      { description: "Acidosis láctica (rara pero potencialmente mortal)", classification: "serious" },
    ],
    pregnancy_category: "Categoría B — uso aceptado en diabetes gestacional bajo supervisión.",
    lactation_safety: "Compatible con la lactancia; se excreta en cantidades mínimas en la leche.",
    route_of_administration: ["Oral"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 500,
        dose_max: 2550,
        unit: "mg/día",
        frequency: "1–3 veces al día con las comidas",
        route: "Oral",
        special_notes: "Iniciar con 500 mg y titular gradualmente para reducir efectos GI.",
      },
      {
        population: "renal",
        dose_min: 500,
        dose_max: 1000,
        unit: "mg/día",
        frequency: "1–2 veces al día",
        route: "Oral",
        special_notes: "Reducir dosis si TFG 30–45 mL/min; contraindicada si TFG < 30.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-furosemida",
        generic_name: "Furosemida",
        severity: "moderate",
        clinical_effect: "Mayor riesgo de acidosis láctica por deshidratación y deterioro renal.",
        management: "Vigilar función renal e hidratación; ajustar dosis si es necesario.",
      },
      {
        drug_id: "drg-contraste-yodado",
        generic_name: "Medios de contraste yodados",
        severity: "severe",
        clinical_effect: "Riesgo de nefropatía aguda y acidosis láctica.",
        management: "Suspender metformina antes del estudio con contraste y reiniciar 48 h después con función renal normal.",
      },
    ],
  },

  "drg-ibuprofeno": {
    id: "drg-ibuprofeno",
    generic_name: "Ibuprofeno",
    atc_code: "M01AE01",
    digemid_id: "EG-01188",
    drug_class: "AINE (antiinflamatorio no esteroideo)",
    brand_names: [
      { country: "PE", name: "Doloral" },
      { country: "MX", name: "Advil" },
      { country: "AR", name: "Ibupirac" },
      { country: "CO", name: "Dolofen" },
    ],
    mechanism:
      "Inhibe de forma no selectiva la ciclooxigenasa (COX-1 y COX-2), reduciendo la síntesis de prostaglandinas responsables del dolor, la inflamación y la fiebre.",
    indications: ["Dolor", "Fiebre", "Inflamación", "Artritis"],
    contraindications: [
      "Úlcera péptica activa o hemorragia gastrointestinal",
      "Insuficiencia renal grave",
      "Insuficiencia cardíaca grave",
      "Tercer trimestre del embarazo",
    ],
    adverse_effects: [
      { description: "Dispepsia y dolor epigástrico", classification: "common" },
      { description: "Cefalea y mareo", classification: "common" },
      { description: "Hipertensión y edema", classification: "rare" },
      { description: "Hemorragia digestiva o úlcera perforada", classification: "serious" },
    ],
    pregnancy_category: "Categoría C (D en el tercer trimestre) — evitar en el tercer trimestre.",
    lactation_safety: "Compatible; se excreta en cantidades muy bajas en la leche materna.",
    route_of_administration: ["Oral", "Tópica"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 200,
        dose_max: 3200,
        unit: "mg/día",
        frequency: "Cada 6–8 horas",
        route: "Oral",
        special_notes: "Máximo 3200 mg/día en pauta supervisada; tomar con alimentos.",
      },
      {
        population: "pediatric",
        dose_min: 5,
        dose_max: 10,
        unit: "mg/kg/dosis",
        frequency: "Cada 6–8 horas",
        route: "Oral",
        special_notes: "No exceder 40 mg/kg/día. No usar en menores de 6 meses.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-warfarina",
        generic_name: "Warfarina",
        severity: "severe",
        clinical_effect: "Aumento del riesgo de hemorragia por efecto antiplaquetario y lesión gástrica.",
        management: "Evitar la combinación; si es imprescindible, vigilar INR y signos de sangrado.",
      },
      {
        drug_id: "drg-losartan",
        generic_name: "Losartán",
        severity: "moderate",
        clinical_effect: "Reducción del efecto antihipertensivo y posible deterioro renal.",
        management: "Vigilar presión arterial y función renal; preferir paracetamol para analgesia.",
      },
    ],
  },

  "drg-warfarina": {
    id: "drg-warfarina",
    generic_name: "Warfarina",
    atc_code: "B01AA03",
    digemid_id: "EG-02077",
    drug_class: "Anticoagulante cumarínico",
    brand_names: [
      { country: "PE", name: "Coumadin" },
      { country: "MX", name: "Coumadin" },
      { country: "AR", name: "Circuvit" },
      { country: "CO", name: "Coumadin" },
    ],
    mechanism:
      "Inhibe la epóxido reductasa de la vitamina K, bloqueando la síntesis hepática de los factores de coagulación dependientes de vitamina K (II, VII, IX y X) y las proteínas C y S.",
    indications: ["Trombosis venosa profunda", "Fibrilación auricular", "Embolia pulmonar"],
    contraindications: [
      "Hemorragia activa",
      "Embarazo (teratógena)",
      "Cirugía mayor reciente o inminente",
      "Hipertensión arterial grave no controlada",
    ],
    adverse_effects: [
      { description: "Equimosis y sangrado leve de encías", classification: "common" },
      { description: "Alopecia y dermatitis", classification: "rare" },
      { description: "Necrosis cutánea inducida por warfarina", classification: "serious" },
      { description: "Hemorragia mayor (intracraneal o digestiva)", classification: "serious" },
    ],
    pregnancy_category: "Categoría X — contraindicada por riesgo teratógeno.",
    lactation_safety: "Compatible con la lactancia; no se excreta de forma significativa en la leche.",
    route_of_administration: ["Oral"],
    therapeutic_margin_narrow: true,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 2,
        dose_max: 10,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Dosis individualizada según INR objetivo (habitualmente 2.0–3.0).",
      },
      {
        population: "elderly",
        dose_min: 2,
        dose_max: 5,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Iniciar con dosis bajas; mayor sensibilidad y riesgo hemorrágico.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-ibuprofeno",
        generic_name: "Ibuprofeno",
        severity: "severe",
        clinical_effect: "Aumento marcado del riesgo de hemorragia gastrointestinal.",
        management: "Evitar la combinación; preferir paracetamol como analgésico.",
      },
      {
        drug_id: "drg-aspirina",
        generic_name: "Ácido acetilsalicílico (aspirina)",
        severity: "severe",
        clinical_effect: "Efecto antiplaquetario aditivo con riesgo hemorrágico elevado.",
        management: "Combinar sólo con indicación cardiológica precisa y monitorización estrecha.",
      },
      {
        drug_id: "drg-amoxicilina",
        generic_name: "Amoxicilina",
        severity: "moderate",
        clinical_effect: "Posible potenciación del efecto anticoagulante (alteración de la flora intestinal).",
        management: "Controlar INR durante y tras el tratamiento antibiótico.",
      },
    ],
  },

  "drg-amoxicilina": {
    id: "drg-amoxicilina",
    generic_name: "Amoxicilina",
    atc_code: "J01CA04",
    digemid_id: "EG-00934",
    drug_class: "Antibiótico betalactámico (penicilina)",
    brand_names: [
      { country: "PE", name: "Amoxil" },
      { country: "MX", name: "Amoxil" },
      { country: "AR", name: "Trifamox" },
      { country: "CO", name: "Servamox" },
    ],
    mechanism:
      "Inhibe la síntesis de la pared celular bacteriana uniéndose a las proteínas fijadoras de penicilina (PBP), lo que provoca lisis osmótica de la bacteria en crecimiento.",
    indications: ["Infección respiratoria", "Otitis media", "Infección urinaria", "Faringitis"],
    contraindications: [
      "Alergia a penicilinas o cefalosporinas",
      "Antecedente de anafilaxia a betalactámicos",
      "Mononucleosis infecciosa (riesgo de exantema)",
    ],
    adverse_effects: [
      { description: "Diarrea y náuseas", classification: "common" },
      { description: "Exantema cutáneo", classification: "common" },
      { description: "Candidiasis oral o vaginal", classification: "rare" },
      { description: "Reacción anafiláctica", classification: "serious" },
    ],
    pregnancy_category: "Categoría B — considerada segura durante el embarazo.",
    lactation_safety: "Compatible; vigilar diarrea o candidiasis en el lactante.",
    route_of_administration: ["Oral"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 500,
        dose_max: 1000,
        unit: "mg/dosis",
        frequency: "Cada 8–12 horas",
        route: "Oral",
        special_notes: "Duración habitual 7–10 días según el foco infeccioso.",
      },
      {
        population: "pediatric",
        dose_min: 20,
        dose_max: 90,
        unit: "mg/kg/día",
        frequency: "Dividido cada 8–12 horas",
        route: "Oral",
        special_notes: "Dosis altas (80–90 mg/kg/día) en otitis media aguda.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-warfarina",
        generic_name: "Warfarina",
        severity: "moderate",
        clinical_effect: "Posible aumento del efecto anticoagulante.",
        management: "Controlar INR durante el tratamiento antibiótico.",
      },
      {
        drug_id: "drg-anticonceptivos",
        generic_name: "Anticonceptivos orales",
        severity: "mild",
        clinical_effect: "Posible reducción teórica de la eficacia anticonceptiva.",
        management: "Recomendar método de barrera adicional durante el tratamiento.",
      },
    ],
  },

  "drg-paracetamol": {
    id: "drg-paracetamol",
    generic_name: "Paracetamol",
    atc_code: "N02BE01",
    digemid_id: "EG-00102",
    drug_class: "Analgésico / antipirético",
    brand_names: [
      { country: "PE", name: "Panadol" },
      { country: "MX", name: "Tempra" },
      { country: "AR", name: "Tafirol" },
      { country: "CO", name: "Dolex" },
    ],
    mechanism:
      "Inhibe la síntesis de prostaglandinas a nivel central (probablemente COX-3 y modulación serotoninérgica), con escaso efecto antiinflamatorio periférico. Acción analgésica y antipirética.",
    indications: ["Dolor", "Fiebre"],
    contraindications: [
      "Insuficiencia hepática grave",
      "Hipersensibilidad al paracetamol",
      "Consumo crónico de alcohol (precaución)",
    ],
    adverse_effects: [
      { description: "Generalmente bien tolerado a dosis terapéuticas", classification: "common" },
      { description: "Exantema o reacción de hipersensibilidad", classification: "rare" },
      { description: "Hepatotoxicidad por sobredosis", classification: "serious" },
    ],
    pregnancy_category: "Categoría B — analgésico/antipirético de elección en el embarazo.",
    lactation_safety: "Compatible con la lactancia.",
    route_of_administration: ["Oral", "Rectal", "Intravenosa"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 500,
        dose_max: 1000,
        unit: "mg/dosis",
        frequency: "Cada 6–8 horas",
        route: "Oral",
        special_notes: "Máximo 4000 mg/día; reducir a 3000 mg/día en hepatopatía o consumo de alcohol.",
      },
      {
        population: "pediatric",
        dose_min: 10,
        dose_max: 15,
        unit: "mg/kg/dosis",
        frequency: "Cada 4–6 horas",
        route: "Oral",
        special_notes: "Máximo 5 dosis en 24 horas; no superar 75 mg/kg/día.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-warfarina",
        generic_name: "Warfarina",
        severity: "mild",
        clinical_effect: "Uso prolongado a dosis altas puede potenciar el efecto anticoagulante.",
        management: "Controlar INR si se usa de forma sostenida; uso puntual es seguro.",
      },
      {
        drug_id: "drg-alcohol",
        generic_name: "Alcohol etílico",
        severity: "moderate",
        clinical_effect: "Mayor riesgo de hepatotoxicidad.",
        management: "Evitar el consumo de alcohol; limitar la dosis diaria total.",
      },
    ],
  },

  "drg-omeprazol": {
    id: "drg-omeprazol",
    generic_name: "Omeprazol",
    atc_code: "A02BC01",
    digemid_id: "EG-03310",
    drug_class: "Inhibidor de la bomba de protones",
    brand_names: [
      { country: "PE", name: "Losec" },
      { country: "MX", name: "Losec" },
      { country: "AR", name: "Gastrimut" },
      { country: "CO", name: "Omepral" },
    ],
    mechanism:
      "Inhibe de forma irreversible la bomba de protones (H+/K+-ATPasa) de las células parietales gástricas, reduciendo la secreción ácida basal y estimulada.",
    indications: ["Reflujo gastroesofágico", "Úlcera péptica", "Gastritis"],
    contraindications: [
      "Hipersensibilidad a los inhibidores de la bomba de protones",
      "Uso concomitante con rilpivirina",
    ],
    adverse_effects: [
      { description: "Cefalea y dolor abdominal", classification: "common" },
      { description: "Diarrea o estreñimiento", classification: "common" },
      { description: "Hipomagnesemia con uso prolongado", classification: "rare" },
      { description: "Mayor riesgo de infección por C. difficile y fracturas óseas (uso crónico)", classification: "serious" },
    ],
    pregnancy_category: "Categoría C — usar sólo si el beneficio supera el riesgo.",
    lactation_safety: "Datos limitados; probablemente compatible en dosis habituales.",
    route_of_administration: ["Oral", "Intravenosa"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 20,
        dose_max: 40,
        unit: "mg/día",
        frequency: "Una vez al día antes del desayuno",
        route: "Oral",
        special_notes: "En erradicación de H. pylori, 20 mg dos veces al día con antibióticos.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-warfarina",
        generic_name: "Warfarina",
        severity: "moderate",
        clinical_effect: "Inhibición del metabolismo de la warfarina con aumento del INR.",
        management: "Monitorizar INR al iniciar o suspender el omeprazol.",
      },
      {
        drug_id: "drg-clopidogrel",
        generic_name: "Clopidogrel",
        severity: "moderate",
        clinical_effect: "Reducción de la activación del clopidogrel (inhibición de CYP2C19).",
        management: "Preferir pantoprazol; separar las tomas o reconsiderar el IBP.",
      },
    ],
  },

  "drg-losartan": {
    id: "drg-losartan",
    generic_name: "Losartán",
    atc_code: "C09CA01",
    digemid_id: "EG-02845",
    drug_class: "Antagonista del receptor de angiotensina II (ARA-II)",
    brand_names: [
      { country: "PE", name: "Cozaar" },
      { country: "MX", name: "Cozaar" },
      { country: "AR", name: "Loctenk" },
      { country: "CO", name: "Hyzaar" },
    ],
    mechanism:
      "Bloquea selectivamente el receptor AT1 de la angiotensina II, produciendo vasodilatación, reducción de la secreción de aldosterona y descenso de la presión arterial.",
    indications: ["Hipertensión arterial", "Nefropatía diabética", "Insuficiencia cardíaca"],
    contraindications: [
      "Embarazo (segundo y tercer trimestre)",
      "Hiperpotasemia",
      "Estenosis bilateral de la arteria renal",
      "Uso concomitante con aliskiren en diabéticos",
    ],
    adverse_effects: [
      { description: "Mareo e hipotensión", classification: "common" },
      { description: "Hiperpotasemia", classification: "rare" },
      { description: "Deterioro de la función renal", classification: "rare" },
      { description: "Angioedema (raro)", classification: "serious" },
    ],
    pregnancy_category: "Categoría D — contraindicado en el embarazo.",
    lactation_safety: "No recomendado; datos insuficientes, preferir alternativas.",
    route_of_administration: ["Oral"],
    therapeutic_margin_narrow: false,
    is_essential_who: false,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 25,
        dose_max: 100,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Iniciar con 50 mg/día; ajustar según respuesta y función renal.",
      },
      {
        population: "elderly",
        dose_min: 25,
        dose_max: 50,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Iniciar con dosis baja por mayor riesgo de hipotensión.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-ibuprofeno",
        generic_name: "Ibuprofeno",
        severity: "moderate",
        clinical_effect: "Reducción del efecto antihipertensivo y riesgo de deterioro renal.",
        management: "Evitar AINE crónicos; vigilar presión arterial y creatinina.",
      },
      {
        drug_id: "drg-espironolactona",
        generic_name: "Espironolactona",
        severity: "moderate",
        clinical_effect: "Riesgo aditivo de hiperpotasemia.",
        management: "Monitorizar el potasio sérico periódicamente.",
      },
    ],
  },

  "drg-atorvastatina": {
    id: "drg-atorvastatina",
    generic_name: "Atorvastatina",
    atc_code: "C10AA05",
    digemid_id: "EG-03987",
    drug_class: "Estatina (hipolipemiante)",
    brand_names: [
      { country: "PE", name: "Lipitor" },
      { country: "MX", name: "Lipitor" },
      { country: "AR", name: "Liparex" },
      { country: "CO", name: "Atorlip" },
    ],
    mechanism:
      "Inhibe la HMG-CoA reductasa, enzima limitante de la síntesis hepática de colesterol, aumentando la expresión de receptores LDL y reduciendo el colesterol LDL circulante.",
    indications: ["Hipercolesterolemia", "Dislipidemia", "Prevención cardiovascular"],
    contraindications: [
      "Enfermedad hepática activa o elevación persistente de transaminasas",
      "Embarazo y lactancia",
      "Hipersensibilidad a estatinas",
    ],
    adverse_effects: [
      { description: "Mialgias y artralgias", classification: "common" },
      { description: "Elevación leve de transaminasas", classification: "common" },
      { description: "Trastornos digestivos", classification: "rare" },
      { description: "Rabdomiólisis (rara pero grave)", classification: "serious" },
    ],
    pregnancy_category: "Categoría X — contraindicada en el embarazo.",
    lactation_safety: "Contraindicada durante la lactancia.",
    route_of_administration: ["Oral"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 10,
        dose_max: 80,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Puede tomarse a cualquier hora; ajustar según objetivo de LDL.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-claritromicina",
        generic_name: "Claritromicina",
        severity: "severe",
        clinical_effect: "Aumento de la concentración de atorvastatina y riesgo de rabdomiólisis (inhibición de CYP3A4).",
        management: "Suspender la estatina durante el tratamiento o usar un macrólido alternativo.",
      },
      {
        drug_id: "drg-warfarina",
        generic_name: "Warfarina",
        severity: "mild",
        clinical_effect: "Posible aumento leve del efecto anticoagulante.",
        management: "Controlar INR al iniciar la estatina.",
      },
    ],
  },

  "drg-sertralina": {
    id: "drg-sertralina",
    generic_name: "Sertralina",
    atc_code: "N06AB06",
    digemid_id: "EG-05120",
    drug_class: "Inhibidor selectivo de la recaptación de serotonina (ISRS)",
    brand_names: [
      { country: "PE", name: "Zoloft" },
      { country: "MX", name: "Altruline" },
      { country: "AR", name: "Insertec" },
      { country: "CO", name: "Sertex" },
    ],
    mechanism:
      "Inhibe selectivamente la recaptación de serotonina (5-HT) en la hendidura sináptica, aumentando su disponibilidad y mejorando el estado de ánimo y la ansiedad.",
    indications: ["Depresión", "Trastorno de ansiedad", "Trastorno obsesivo compulsivo", "Trastorno de pánico"],
    contraindications: [
      "Uso concomitante o reciente de IMAO (intervalo mínimo de 14 días)",
      "Uso con pimozida",
      "Hipersensibilidad a la sertralina",
    ],
    adverse_effects: [
      { description: "Náuseas, diarrea e insomnio", classification: "common" },
      { description: "Disfunción sexual", classification: "common" },
      { description: "Hiponatremia (más en ancianos)", classification: "rare" },
      { description: "Síndrome serotoninérgico", classification: "serious" },
    ],
    pregnancy_category: "Categoría C — valorar riesgo/beneficio; uno de los ISRS preferidos en el embarazo.",
    lactation_safety: "Compatible; uno de los ISRS de elección durante la lactancia.",
    route_of_administration: ["Oral"],
    therapeutic_margin_narrow: false,
    is_essential_who: false,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 50,
        dose_max: 200,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Iniciar con 50 mg/día; titular cada 1–2 semanas según respuesta.",
      },
      {
        population: "elderly",
        dose_min: 25,
        dose_max: 100,
        unit: "mg/día",
        frequency: "Una vez al día",
        route: "Oral",
        special_notes: "Iniciar con 25 mg/día; vigilar riesgo de hiponatremia.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-tramadol",
        generic_name: "Tramadol",
        severity: "severe",
        clinical_effect: "Riesgo de síndrome serotoninérgico por efecto serotoninérgico aditivo.",
        management: "Evitar la combinación; si es necesaria, vigilar signos de toxicidad serotoninérgica.",
      },
      {
        drug_id: "drg-warfarina",
        generic_name: "Warfarina",
        severity: "moderate",
        clinical_effect: "Mayor riesgo de sangrado por efecto sobre la agregación plaquetaria.",
        management: "Vigilar INR y signos de sangrado.",
      },
      {
        drug_id: "drg-ibuprofeno",
        generic_name: "Ibuprofeno",
        severity: "moderate",
        clinical_effect: "Aumento del riesgo de hemorragia gastrointestinal.",
        management: "Preferir paracetamol; considerar protección gástrica si se combinan.",
      },
    ],
  },

  "drg-salbutamol": {
    id: "drg-salbutamol",
    generic_name: "Salbutamol",
    atc_code: "R03AC02",
    digemid_id: "EG-01756",
    drug_class: "Agonista beta-2 adrenérgico (broncodilatador)",
    brand_names: [
      { country: "PE", name: "Ventolin" },
      { country: "MX", name: "Ventolin" },
      { country: "AR", name: "Ventolin" },
      { country: "CO", name: "Salbutalan" },
    ],
    mechanism:
      "Agonista selectivo de los receptores beta-2 adrenérgicos del músculo liso bronquial, lo que produce broncodilatación rápida al relajar la musculatura de la vía aérea.",
    indications: ["Asma", "EPOC", "Broncoespasmo"],
    contraindications: [
      "Hipersensibilidad al salbutamol",
      "Taquiarritmias graves (precaución)",
    ],
    adverse_effects: [
      { description: "Temblor fino y palpitaciones", classification: "common" },
      { description: "Cefalea y nerviosismo", classification: "common" },
      { description: "Hipopotasemia con dosis altas", classification: "rare" },
      { description: "Arritmias y broncoespasmo paradójico", classification: "serious" },
    ],
    pregnancy_category: "Categoría C — broncodilatador de elección en el asma del embarazo.",
    lactation_safety: "Compatible con la lactancia.",
    route_of_administration: ["Inhalatoria", "Nebulización", "Oral"],
    therapeutic_margin_narrow: false,
    is_essential_who: true,
    dosage_guides: [
      {
        population: "adult",
        dose_min: 100,
        dose_max: 200,
        unit: "mcg/dosis",
        frequency: "Cada 4–6 horas según necesidad",
        route: "Inhalatoria",
        special_notes: "1–2 inhalaciones; en crisis aguda puede repetirse según protocolo.",
      },
      {
        population: "pediatric",
        dose_min: 100,
        dose_max: 200,
        unit: "mcg/dosis",
        frequency: "Cada 4–6 horas según necesidad",
        route: "Inhalatoria",
        special_notes: "Usar cámara espaciadora en niños pequeños para mejorar el depósito.",
      },
    ],
    interactions: [
      {
        drug_id: "drg-propranolol",
        generic_name: "Propranolol",
        severity: "severe",
        clinical_effect: "Antagonismo del efecto broncodilatador y riesgo de broncoespasmo.",
        management: "Evitar betabloqueantes no selectivos en pacientes con asma.",
      },
      {
        drug_id: "drg-furosemida",
        generic_name: "Furosemida",
        severity: "moderate",
        clinical_effect: "Riesgo aditivo de hipopotasemia.",
        management: "Monitorizar el potasio sérico, sobre todo con dosis altas.",
      },
    ],
  },
};

/**
 * Devuelve la ficha de detalle (monografía) de un medicamento por su id.
 *
 * @param id identificador del fármaco (p. ej. "drg-metformina")
 * @returns la ficha de detalle, o `undefined` si el id no existe en el mock
 */
export function getMockDrugDetail(id: string): DrugDetail | undefined {
  return MOCK_DRUG_DETAILS[id];
}
