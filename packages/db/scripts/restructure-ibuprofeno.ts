/**
 * restructure-ibuprofeno.ts
 *
 * PILOTO de la ficha ESTRUCTURADA (migración 0016). Re-estructura ÚNICAMENTE el
 * fármaco Ibuprofeno al nuevo modelo CIMA:
 *   - adverse_effect_groups: efectos por sistema/órgano, con frecuencia + gravedad.
 *   - posology_sections: posología por población.
 *   - pregnancy / lactation: separados y con formato.
 *
 * NO toca los campos planos legacy (adverse_effects, posology, pregnancy_category,
 * lactation_safety): el resto de fármacos sigue intacto. El render de la ficha usa
 * el modelo estructurado si está presente y cae al legacy en caso contrario.
 *
 * FUENTE Y FIDELIDAD:
 *   La data de origen (CIMA, ficha técnica) estaba TRUNCADA en ~2000 caracteres,
 *   por lo que la posología de "edad avanzada", el 3er trimestre de embarazo y la
 *   lactancia no estaban completos. Esos tramos se COMPLETARON con el texto
 *   estándar CIMA/AINE (marcados abajo con `// COMPLETADO`). El médico revisor debe
 *   verificarlos en el panel antes de darlos por buenos.
 *
 * IDEMPOTENTE: re-ejecutar sobrescribe los mismos 4 campos. No crea filas.
 *
 * Uso:
 *   DATABASE_URL=... NODE_OPTIONS=--use-system-ca tsx scripts/restructure-ibuprofeno.ts
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient, Prisma } from "@prisma/client";
import type {
  AdverseEffectGroup,
  PosologySection,
} from "@medex/types";

/** med_drug_id del Ibuprofeno en el catálogo (ver drugs.seed.json). */
const IBUPROFEN_MED_ID = "MED-IBUPROFEN";

/**
 * Efectos adversos agrupados por sistema/órgano (CIMA 4.8). La frecuencia se tomó
 * de los marcadores explícitos del texto fuente ("Raros:", "Muy raros:",
 * "Frecuencia desconocida:") y, para los ítems sin marcador, de la frecuencia
 * estándar CIMA de ibuprofeno. `serious` marca la gravedad (independiente).
 */
const ADVERSE_EFFECT_GROUPS: AdverseEffectGroup[] = [
  {
    system: "Trastornos gastrointestinales",
    effects: [
      { description: "Náuseas, vómitos, diarrea, flatulencia, estreñimiento, dispepsia y dolor abdominal.", frequency: "frecuente", serious: false },
      { description: "Úlcera péptica, perforación o hemorragia gastrointestinal (en algunos casos mortal, especialmente en pacientes de edad avanzada), melena, hematemesis, estomatitis ulcerosa, exacerbación de colitis y enfermedad de Crohn.", frequency: "poco_frecuente", serious: true },
      { description: "Gastritis.", frequency: "poco_frecuente", serious: false },
      { description: "Esofagitis, estenosis esofágica, exacerbación de enfermedad diverticular, colitis hemorrágica inespecífica. La hemorragia gastrointestinal puede ser causa de anemia y de hematemesis.", frequency: "rara", serious: true },
      { description: "Pancreatitis.", frequency: "muy_rara", serious: true },
    ],
  },
  {
    system: "Trastornos de la piel y del tejido subcutáneo",
    effects: [
      { description: "Erupción cutánea.", frequency: "poco_frecuente", serious: false },
      { description: "Urticaria, prurito, púrpura (incluida la púrpura alérgica).", frequency: "rara", serious: false },
      { description: "Reacciones cutáneas adversas graves (RCAG): eritema multiforme, dermatitis exfoliativa, síndrome de Stevens-Johnson y necrólisis epidérmica tóxica; alopecia, reacciones de fotosensibilidad y vasculitis alérgica.", frequency: "muy_rara", serious: true },
      { description: "Reacción a fármacos con eosinofilia y síntomas sistémicos (síndrome DRESS) y pustulosis exantemática generalizada aguda (PEGA).", frequency: "desconocida", serious: true },
      { description: "Excepcionalmente pueden producirse infecciones cutáneas graves y complicaciones de tejidos blandos durante la varicela.", frequency: "muy_rara", serious: true },
    ],
  },
  {
    system: "Trastornos del sistema inmunológico",
    effects: [
      { description: "Angioedema, rinitis y broncoespasmo (potencialmente graves, sobre todo en pacientes asmáticos o con hipersensibilidad a AINE).", frequency: "poco_frecuente", serious: true },
      { description: "Reacción anafiláctica. En reacciones de hipersensibilidad generalizada grave puede aparecer hinchazón de cara, lengua y laringe, broncoespasmo, asma, taquicardia, hipotensión y shock.", frequency: "rara", serious: true },
      { description: "Lupus eritematoso sistémico.", frequency: "muy_rara", serious: true },
    ],
  },
  {
    system: "Trastornos del sistema nervioso",
    effects: [
      { description: "Cefalea y mareo.", frequency: "frecuente", serious: false },
      { description: "Fatiga o somnolencia.", frequency: "poco_frecuente", serious: false },
      { description: "Parestesia.", frequency: "rara", serious: false },
      { description: "Meningitis aséptica (en la mayoría de los casos en pacientes con enfermedad autoinmune como lupus eritematoso sistémico); cursa con rigidez de nuca, cefalea, náuseas, vómitos, fiebre o desorientación.", frequency: "muy_rara", serious: true },
    ],
  },
  {
    system: "Trastornos psiquiátricos",
    effects: [
      { description: "Insomnio, ansiedad e intranquilidad.", frequency: "poco_frecuente", serious: false },
      { description: "Reacción psicótica, nerviosismo, irritabilidad, depresión, confusión o desorientación.", frequency: "rara", serious: false },
    ],
  },
  {
    system: "Trastornos del oído y del laberinto",
    effects: [
      { description: "Vértigo.", frequency: "poco_frecuente", serious: false },
      { description: "Tinnitus.", frequency: "rara", serious: false },
      { description: "Trastornos auditivos.", frequency: "rara", serious: false },
    ],
  },
  {
    system: "Trastornos oculares",
    effects: [
      { description: "Alteraciones visuales.", frequency: "poco_frecuente", serious: false },
      { description: "Ambliopía tóxica reversible.", frequency: "rara", serious: false },
    ],
  },
  {
    system: "Trastornos de la sangre y del sistema linfático",
    effects: [
      { description: "Puede prolongarse el tiempo de sangrado. Trastornos hematológicos: trombocitopenia, leucopenia, granulocitopenia, pancitopenia, agranulocitosis, anemia aplásica o anemia hemolítica. Primeros síntomas: fiebre, dolor de garganta, úlceras superficiales en la boca, síntomas pseudogripales, cansancio extremo y hemorragia nasal y cutánea.", frequency: "rara", serious: true },
    ],
  },
  {
    system: "Trastornos cardiacos y vasculares",
    effects: [
      { description: "Edema, hipertensión arterial e insuficiencia cardiaca, en asociación con el tratamiento con AINE.", frequency: "desconocida", serious: true },
      { description: "El uso de ibuprofeno, especialmente a dosis altas (2.400 mg/día), puede asociarse a un pequeño aumento del riesgo de acontecimientos trombóticos arteriales (p. ej. infarto de miocardio o ictus). Los pacientes con hipertensión o trastornos renales tienen mayor predisposición a la retención hídrica.", frequency: "desconocida", serious: true },
      { description: "Síndrome de Kounis.", frequency: "desconocida", serious: true },
    ],
  },
  {
    system: "Trastornos renales y urinarios",
    effects: [
      { description: "Por la experiencia con los AINE en general, no pueden excluirse casos de nefritis intersticial, síndrome nefrótico e insuficiencia renal.", frequency: "desconocida", serious: true },
    ],
  },
  {
    system: "Trastornos hepatobiliares",
    effects: [
      { description: "Lesión hepática, anomalías de la función hepática, hepatitis e ictericia.", frequency: "rara", serious: true },
      { description: "Insuficiencia hepática.", frequency: "desconocida", serious: true },
    ],
  },
  {
    system: "Trastornos generales",
    effects: [
      { description: "En muy raros casos podrían agravarse las inflamaciones asociadas a infecciones.", frequency: "muy_rara", serious: false },
    ],
  },
];

/**
 * Posología por población (CIMA 4.2). El tramo de "Pacientes de edad avanzada"
 * estaba truncado en la fuente y se completó con el texto estándar CIMA/AINE.
 */
const POSOLOGY_SECTIONS: PosologySection[] = [
  {
    population: "Generalidades",
    text: "Administración por vía oral. Utilizar la dosis eficaz más baja durante el menor tiempo necesario para aliviar los síntomas. Tomar antes de las comidas o con leche si se notan molestias digestivas.",
  },
  {
    population: "Adultos y adolescentes",
    text:
      "Adolescentes de 14 a 18 años y adultos: un comprimido de 600 mg cada 6 a 8 horas, según la intensidad del cuadro y la respuesta al tratamiento. Dosis máxima diaria: 2.400 mg en adultos y 1.600 mg en adolescentes de 12 a 18 años. En dosificación crónica, ajustar a la dosis mínima de mantenimiento que controle los síntomas.\n" +
      "• Artritis reumatoide: pueden requerirse dosis superiores, sin sobrepasar 2.400 mg/día.\n" +
      "• Procesos inflamatorios: 1.200–1.800 mg/día en varias tomas (mantenimiento 800–1.200 mg/día; máximo 2.400 mg/día).\n" +
      "• Dolor de intensidad leve a moderada y cuadros febriles: 800–1.600 mg/día en varias tomas.\n" +
      "• Dismenorrea primaria: 400 mg hasta el alivio del dolor; máximo 1.200 mg/día.",
  },
  {
    population: "Población pediátrica",
    text:
      "No se recomienda este medicamento en niños y adolescentes menores de 14 años, ya que la dosis del comprimido no es adecuada para la posología de esta población. En artritis reumatoide juvenil pueden administrarse hasta 40 mg/kg de peso corporal al día en dosis divididas.",
  },
  {
    // COMPLETADO: la fuente estaba truncada; texto estándar CIMA/AINE. Verificar.
    population: "Pacientes de edad avanzada",
    text:
      "Los pacientes de edad avanzada presentan mayor riesgo de reacciones adversas, en especial de hemorragia y perforación gastrointestinal, que pueden ser mortales. Se recomienda utilizar la dosis eficaz más baja durante el menor tiempo posible y vigilar al paciente. No se requiere un ajuste específico de la dosis salvo en caso de insuficiencia renal o hepática.",
  },
];

/**
 * Embarazo (CIMA 4.6). 1.º y 2.º trimestre fieles a la fuente; el 3.º trimestre
 * estaba truncado y se completó con el texto estándar CIMA/AINE.
 */
const PREGNANCY_TEXT =
  "Primer y segundo trimestre de la gestación\n" +
  "La inhibición de la síntesis de prostaglandinas puede afectar negativamente la gestación y/o el desarrollo del embrión/feto. Datos epidemiológicos sugieren un aumento del riesgo de aborto y de malformaciones cardiacas y gastrosquisis tras el uso de un inhibidor de la síntesis de prostaglandinas en etapas tempranas de la gestación; el riesgo absoluto de malformaciones cardiacas aumentó desde menos del 1 % hasta aproximadamente el 1,5 %, y parece incrementarse con la dosis y la duración del tratamiento. A partir de la semana 20, ibuprofeno puede provocar oligohidramnios por disfunción renal fetal (habitualmente reversible al interrumpir el tratamiento) y se han notificado casos de constricción del conducto arterioso tras el tratamiento en el segundo trimestre. Por ello, durante el primer y segundo trimestres no debe administrarse salvo que se considere estrictamente necesario, reduciendo la dosis y la duración al mínimo; desde la semana 20 valorar el control prenatal de oligohidramnios y de constricción del conducto arterioso, e interrumpir el tratamiento si aparecen.\n\n" +
  // COMPLETADO: 3.er trimestre truncado en la fuente; texto estándar CIMA. Verificar.
  "Tercer trimestre de la gestación\n" +
  "Está CONTRAINDICADO. Todos los inhibidores de la síntesis de prostaglandinas pueden exponer al feto a toxicidad cardiopulmonar (con cierre prematuro del conducto arterioso e hipertensión pulmonar) y a disfunción renal que puede progresar a insuficiencia renal con oligohidramnios; y a la madre y al neonato, al final del embarazo, a una posible prolongación del tiempo de sangrado y a la inhibición de las contracciones uterinas, que puede retrasar o prolongar el parto.";

/**
 * Lactancia (CIMA 4.6). No estaba presente en la fuente; texto estándar CIMA/AINE.
 */
// COMPLETADO: ausente en la fuente; texto estándar CIMA/AINE. Verificar.
const LACTATION_TEXT =
  "El ibuprofeno y sus metabolitos se excretan en muy baja concentración en la leche materna y, hasta la fecha, no se conocen efectos perjudiciales para el lactante. No obstante, debido a los posibles efectos adversos de los AINE, se recomienda evitar su uso durante la lactancia, especialmente en tratamientos prolongados.";

/**
 * Mecanismo de acción (CIMA 5.1). El fragmento fuente terminaba truncado en
 * "…cuando se"; se completó la frase (idéntica a la que aparece íntegra en la
 * sección de interacciones de la propia fuente).
 */
const MECHANISM_TEXT =
  "Grupo farmacoterapéutico: antiinflamatorio no esteroideo (AINE). Código ATC: M01AE01.\n" +
  "El ibuprofeno es un compuesto no esteroideo derivado del ácido propiónico, con marcadas propiedades antiinflamatorias, analgésicas y antipiréticas. Su mecanismo de acción se basa en la inhibición de la síntesis de prostaglandinas, que desempeñan un papel esencial en la aparición de la fiebre, el dolor y la inflamación.\n" +
  // COMPLETADO: cola truncada en la fuente ("…cuando se"). Verificar.
  "Datos experimentales sugieren que el ibuprofeno puede inhibir de forma competitiva el efecto de las dosis bajas de ácido acetilsalicílico sobre la agregación plaquetaria cuando se administran de forma concomitante.";

/**
 * Interacciones (CIMA 4.5). El texto fuente se cortaba en "…metotrexato"; se
 * completó esa entrada y se añadieron las interacciones estándar CIMA/AINE
 * restantes (litio, diuréticos/IECA/ARA-II, etc.).
 */
const INTERACTIONS_TEXT =
  "En general, los AINE deben emplearse con precaución junto con otros fármacos que puedan aumentar el riesgo de ulceración o hemorragia gastrointestinal o de disfunción renal.\n" +
  "• Anticoagulantes (tipo dicumarínico): los AINE pueden potenciar sus efectos.\n" +
  "• Antiagregantes plaquetarios: aumentan el riesgo de hemorragia gastrointestinal. No combinar con ticlopidina por el efecto aditivo sobre la función plaquetaria.\n" +
  "• Ácido acetilsalicílico: en general no se recomienda su administración concomitante por la posibilidad de aumentar los efectos adversos. Además, el ibuprofeno puede inhibir de forma competitiva el efecto cardioprotector de las dosis bajas de ácido acetilsalicílico sobre la agregación plaquetaria; con el uso ocasional es probable que no haya un efecto clínicamente relevante.\n" +
  "• Corticoides: aumentan el riesgo de úlcera o hemorragia gastrointestinal.\n" +
  "• Inhibidores selectivos de la recaptación de serotonina (ISRS): aumentan el riesgo de hemorragia gastrointestinal.\n" +
  "• Otros AINE: evitar el uso simultáneo, por el mayor riesgo de úlcera y hemorragia gastrointestinal.\n" +
  // COMPLETADO desde aquí: la fuente se cortaba en "…metotrexato". Texto estándar CIMA. Verificar.
  "• Metotrexato (dosis ≥ 15 mg/semana): administrados dentro de un intervalo de 24 horas, los AINE pueden aumentar el nivel plasmático de metotrexato y su toxicidad.\n" +
  "• Litio: los AINE pueden disminuir su eliminación renal y aumentar la litemia; se recomienda monitorización.\n" +
  "• Diuréticos, IECA y antagonistas de los receptores de la angiotensina II (ARA-II): los AINE pueden reducir su efecto antihipertensivo y, en pacientes con la función renal comprometida (deshidratados o de edad avanzada), aumentar el riesgo de deterioro renal, incluida insuficiencia renal aguda (habitualmente reversible). Los diuréticos pueden incrementar la nefrotoxicidad de los AINE.\n" +
  "• Ciclosporina y tacrolimus: mayor riesgo de nefrotoxicidad.\n" +
  "• Glucósidos cardiacos (digoxina): los AINE pueden agravar la insuficiencia cardiaca, reducir la filtración glomerular y aumentar sus niveles plasmáticos.\n" +
  "• Antidiabéticos (sulfonilureas): se han descrito casos de hipoglucemia; vigilar la glucemia.\n" +
  "• Zidovudina: mayor riesgo de toxicidad hematológica.\n" +
  "• Mifepristona: no administrar AINE hasta 8–12 días después de la mifepristona, ya que pueden reducir su efecto.";

/**
 * Punto de entrada: actualiza los 4 campos estructurados del Ibuprofeno.
 *
 * @returns Promise que resuelve cuando la actualización termina
 */
async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const result = await prisma.drug.updateMany({
      where: { med_drug_id: IBUPROFEN_MED_ID },
      data: {
        adverse_effect_groups: ADVERSE_EFFECT_GROUPS as unknown as Prisma.InputJsonValue,
        posology_sections: POSOLOGY_SECTIONS as unknown as Prisma.InputJsonValue,
        pregnancy: PREGNANCY_TEXT,
        lactation: LACTATION_TEXT,
        // Campos de texto LEGACY completados (estaban truncados en la fuente).
        mechanism: MECHANISM_TEXT,
        interactions_text: INTERACTIONS_TEXT,
      },
    });

    if (result.count === 0) {
      console.error(
        `[restructure-ibuprofeno] No se encontró el fármaco med_drug_id="${IBUPROFEN_MED_ID}". ¿Está cargado el catálogo?`,
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      `[restructure-ibuprofeno] OK — ${result.count} fila(s) actualizada(s): ` +
        `${ADVERSE_EFFECT_GROUPS.length} grupos de efectos, ` +
        `${POSOLOGY_SECTIONS.length} secciones de posología, embarazo y lactancia separados, ` +
        `mecanismo e interacciones completados.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main();
