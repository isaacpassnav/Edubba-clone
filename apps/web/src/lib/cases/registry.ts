/**
 * Registro central de casos clínicos de estudio de Edubba.
 *
 * Punto único de acceso a todos los casos disponibles. Las páginas deben
 * obtener casos a través de `getCase` o `CASES`, no importando los datos
 * directamente, para facilitar la incorporación de nuevos casos sin tocar
 * los consumidores.
 *
 * Los casos marcados con `isExample: true` son ejemplos de estructura
 * generados por el equipo de desarrollo. El contenido real lo proveerá
 * el Product Owner. Están marcados explícitamente tanto en los datos como
 * en la UI con un badge "Ejemplo".
 */

import type { ClinicalCase } from "./types";

// ---------------------------------------------------------------------------
// Caso 1 — Enfermería: riesgo de caídas en adulto mayor hospitalizado
// ---------------------------------------------------------------------------

/** Caso de ejemplo de enfermería: valoración de riesgo de caídas. */
const EJ_CAIDAS_ADULTO_MAYOR: ClinicalCase = {
  id: "ej-caidas-adulto-mayor",
  title: "Riesgo de caídas en adulto mayor hospitalizado",
  summary:
    "Paciente de 78 años con sedante nocturno y antecedente de caída reciente. Aplique la Escala de Morse para estratificar el riesgo.",
  professions: ["nurse"],
  level: "basico",
  scenario:
    "Señor Arturo, 78 años, ingresó hace 48 h por neumonía adquirida en la comunidad. Recibe lorazepam 0,5 mg VO a las 22 h para el insomnio. Registra una caída hace 2 meses en su domicilio sin consecuencias. Deambula con andador y en ocasiones se levanta al baño sin avisar al personal de enfermería.\n\nSignos vitales estables. Riesgo de polifarmacia: recibe 6 fármacos (antihipertensivo, hipoglicemiante, broncodilatador, protector gástrico, lorazepam, amoxicilina-clavulánico).\n\nComo enfermero/a a cargo, debe valorar el riesgo de caídas e implementar las medidas preventivas correspondientes.",
  questions: [
    {
      id: "q1",
      prompt: "¿Qué instrumento estandarizado valora específicamente el riesgo de caídas en pacientes hospitalizados?",
      options: [
        "Escala de Norton",
        "Escala de Morse",
        "Índice de Barthel",
      ],
      correctIndex: 1,
      explanation:
        "La Escala de Morse (Morse Fall Scale) es el instrumento validado para estratificar el riesgo de caídas en pacientes hospitalizados. Evalúa 6 ítems: antecedente de caída, diagnóstico secundario, ayuda para la deambulación, terapia intravenosa, marcha y estado mental. Norton valora riesgo de úlceras por presión; Barthel mide independencia en actividades de la vida diaria.",
    },
  ],
  keyPoints: [
    "Valorar el riesgo de caídas al ingreso y ante cualquier cambio clínico relevante (nuevo fármaco, deterioro funcional).",
    "Los sedantes e hipnóticos (benzodiazepinas) incrementan significativamente el riesgo de caídas por sedación residual nocturna.",
    "Medidas preventivas básicas: cama en posición baja, barandas elevadas, suelo antideslizante, luz nocturna y llamador al alcance.",
    "El acompañamiento activo (educar al paciente y familia sobre pedir ayuda) reduce la incidencia de caídas en un 30-50 %.",
    "Documentar el puntaje de Morse en cada turno como parte del proceso de enfermería.",
  ],
  tools: [
    { label: "Escala de Morse", href: "/escalas/morse" },
  ],
  source: "Caso de ejemplo Edubba",
  isExample: true,
};

// ---------------------------------------------------------------------------
// Caso 2 — Medicina: fibrilación auricular y anticoagulación
// ---------------------------------------------------------------------------

/** Caso de ejemplo de medicina: FA de nuevo diagnóstico con indicación de anticoagulación. */
const EJ_FA_ANTICOAGULACION: ClinicalCase = {
  id: "ej-fa-anticoagulacion",
  title: "Fibrilación auricular: decisión de anticoagulación",
  summary:
    "Paciente de 70 años con HTA y DM2 que consulta por palpitaciones. ECG confirma FA. Calcule CHA₂DS₂-VASc y HAS-BLED para guiar la indicación de anticoagulante.",
  professions: ["physician"],
  level: "intermedio",
  scenario:
    "Don Ernesto, 70 años, acude a urgencias por palpitaciones de 6 horas de evolución. Antecedentes: hipertensión arterial (trata con amlodipino 5 mg/día) y diabetes mellitus tipo 2 (metformina 850 mg c/12 h). No refiere episodios previos de arritmia. No fuma. No consume alcohol.\n\nECG: fibrilación auricular con frecuencia ventricular media de 88 lpm, sin signos de isquemia. PA 148/92 mmHg. Sat O₂ 97 %. Función renal normal (creatinina 0,9 mg/dL). Sin historia de sangrado activo ni úlcera péptica.\n\nUna vez controlada la frecuencia, corresponde decidir si el paciente requiere anticoagulación a largo plazo.",
  questions: [
    {
      id: "q1",
      prompt: "¿Qué score estima el riesgo de accidente cerebrovascular (ACV) en pacientes con fibrilación auricular no valvular?",
      options: [
        "Score de Wells para TEP",
        "CHA₂DS₂-VASc",
        "CURB-65",
      ],
      correctIndex: 1,
      explanation:
        "El score CHA₂DS₂-VASc cuantifica el riesgo de ACV en FA no valvular. Otorga puntos por: Insuficiencia cardíaca (1), Hipertensión (1), Edad ≥75 años (2), Diabetes (1), ACV previo/TIA (2), Enfermedad vascular (1), Edad 65-74 (1), Sexo femenino (1). Un puntaje ≥2 en hombres (≥3 en mujeres) indica anticoagulación. Don Ernesto suma HTA (1) + DM (1) + Edad 70 (1) = 3 puntos → indicación clara. Wells TEP evalúa probabilidad de tromboembolismo pulmonar; CURB-65 estima mortalidad en neumonía.",
    },
  ],
  keyPoints: [
    "El CHA₂DS₂-VASc es el score recomendado por las guías ESC/AHA para estimar el riesgo embólico en FA no valvular.",
    "El HAS-BLED estima el riesgo de sangrado mayor bajo anticoagulación; un puntaje ≥3 indica alto riesgo, pero NO contraindica anticoagular, sino que obliga a corregir factores modificables.",
    "Siempre evaluar AMBOS scores antes de decidir anticoagulación: el riesgo embólico suele superar al hemorrágico en la mayoría de los pacientes con FA.",
    "Los NACO (rivaroxabán, apixabán, dabigatrán, edoxabán) son de primera línea sobre warfarina en FA no valvular, salvo contraindicación.",
    "La cardioversión (eléctrica o farmacológica) no elimina la necesidad de anticoagulación a largo plazo si el CHA₂DS₂-VASc lo indica.",
  ],
  tools: [
    { label: "CHA₂DS₂-VASc", href: "/calculadoras/cha2ds2-vasc" },
    { label: "HAS-BLED", href: "/calculadoras/has-bled" },
  ],
  source: "Caso de ejemplo Edubba",
  isExample: true,
};

// ---------------------------------------------------------------------------
// Caso 3 — Psiquiatría/Psicología: tamizaje de depresión en atención primaria
// ---------------------------------------------------------------------------

/** Caso de ejemplo de psicología/medicina: tamizaje de depresión mayor en APS. */
const EJ_TAMIZAJE_DEPRESION: ClinicalCase = {
  id: "ej-tamizaje-depresion",
  title: "Tamizaje de depresión mayor en atención primaria",
  summary:
    "Paciente de 35 años con ánimo bajo, anhedonia e insomnio de 3 semanas. Aplique el PHQ-9 para tamizar y medir la severidad; active protocolo si hay ideación suicida.",
  professions: ["psychologist", "physician"],
  level: "basico",
  scenario:
    "María, 35 años, acude a su centro de salud por «sentirse muy cansada y sin ganas de nada» durante las últimas 3 semanas. Refiere ánimo deprimido casi todos los días, pérdida de interés en actividades que antes disfrutaba, insomnio de mantenimiento y fatiga marcada. Trabaja como técnica contable; menciona dificultad para concentrarse en el trabajo.\n\nNo refiere episodios maníacos previos ni consumo de sustancias. Sin antecedentes psiquiátricos. Sin enfermedades médicas conocidas que expliquen el cuadro (función tiroidea normal hace 6 meses).\n\nComo profesional de salud, corresponde tamizar formalmente y estimar la severidad del cuadro antes de definir el plan de tratamiento.",
  questions: [
    {
      id: "q1",
      prompt: "¿Qué instrumento estandarizado tamiza Y mide la severidad del trastorno depresivo mayor en atención primaria?",
      options: [
        "GAD-7 (Generalized Anxiety Disorder scale)",
        "PHQ-9 (Patient Health Questionnaire-9)",
        "AUDIT (Alcohol Use Disorders Identification Test)",
      ],
      correctIndex: 1,
      explanation:
        "El PHQ-9 es el instrumento de elección para tamizaje y medición de severidad de depresión en APS. Evalúa los 9 criterios DSM para episodio depresivo mayor en las últimas 2 semanas. Puntaje 0-4: mínimo; 5-9: leve; 10-14: moderado; 15-19: moderadamente severo; 20-27: severo. El ítem 9 pregunta por ideación suicida — si la respuesta es ≥1, se activa protocolo de crisis (Línea 113 MINSA, opción salud mental). GAD-7 tamiza ansiedad generalizada; AUDIT detecta uso nocivo de alcohol.",
    },
  ],
  keyPoints: [
    "El PHQ-9 es un instrumento de dominio público, validado al español y recomendado por el MINSA (Perú) y la OPS para tamizaje en APS.",
    "El ítem 9 del PHQ-9 («pensamientos de hacerse daño o de que sería mejor estar muerto») debe evaluarse SIEMPRE. Una respuesta ≥1 activa protocolo de crisis, independientemente del puntaje total.",
    "Ante ideación suicida en Perú, derivar a urgencias psiquiátricas o llamar a la Línea 113 (MINSA, opción salud mental).",
    "Para el diagnóstico definitivo de trastorno depresivo mayor se requiere evaluación clínica completa: el PHQ-9 es tamizaje, no diagnóstico.",
    "La psicoterapia (TCC) y la farmacoterapia (ISRS) tienen eficacia similar en depresión leve a moderada; la combinación es de primera línea en depresión severa.",
  ],
  tools: [
    { label: "PHQ-9", href: "/escalas/phq9" },
  ],
  source: "Caso de ejemplo Edubba",
  isExample: true,
};

// ---------------------------------------------------------------------------
// Registro público
// ---------------------------------------------------------------------------

/**
 * Lista de todos los casos clínicos registrados.
 * El orden determina la presentación dentro de cada sección de profesión.
 */
export const CASES: ClinicalCase[] = [
  EJ_CAIDAS_ADULTO_MAYOR,
  EJ_FA_ANTICOAGULACION,
  EJ_TAMIZAJE_DEPRESION,
];

/**
 * Busca un caso clínico por su identificador único.
 *
 * @param id identificador del caso (ej. "ej-caidas-adulto-mayor")
 * @returns el `ClinicalCase` correspondiente, o `undefined` si no existe
 */
export function getCase(id: string): ClinicalCase | undefined {
  return CASES.find((c) => c.id === id);
}
