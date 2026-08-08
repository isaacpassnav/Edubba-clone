/**
 * Seed de VACUNAS — MEDEX.
 *
 * Agrega vacunas como filas `Drug` (drug_class = "Vacuna"). La data clínica
 * (qué previene, vía, contraindicaciones) es estándar y estable (esquema PAI
 * Perú / OMS / fichas técnicas); las **marcas comerciales** provienen del
 * catálogo real de DIGEMID (las que estaban disponibles en el catálogo vigente).
 *
 * Idempotente: upsert por `med_drug_id`. Re-ejecutar actualiza sin duplicar.
 *
 * Uso: `cd packages/db && NODE_OPTIONS=--use-system-ca npx tsx scripts/seed-vaccines.ts`
 */

import { PrismaClient, type Prisma } from "@prisma/client";

const prisma = new PrismaClient();

/** Definición curada de una vacuna a sembrar. */
interface VaccineSeed {
  /** Slug en el id (drg-<slug>). */
  slug: string;
  generic_name: string;
  /** Qué previene (se mapea a `indications`). */
  indications: string[];
  contraindications: string[];
  mechanism: string;
  route_of_administration: string[];
  /** Nota de embarazo (texto libre). */
  pregnancy_category: string | null;
  lactation_safety: string | null;
  is_essential_who: boolean;
  /** Marcas comerciales reales en Perú (DIGEMID); puede ir vacío. */
  brands: string[];
}

/**
 * Set curado de vacunas (Perú PAI + comunes). Las marcas vienen de DIGEMID.
 * Las que no traen marcas se registran igual por su valor de referencia
 * clínica; sus marcas pueden enriquecerse luego desde el catálogo completo.
 */
const VACCINES: VaccineSeed[] = [
  {
    slug: "vacuna-bcg",
    generic_name: "Vacuna BCG (antituberculosa)",
    indications: ["Prevención de formas graves de tuberculosis (meníngea y miliar) en el recién nacido"],
    contraindications: ["Inmunodeficiencia congénita o adquirida", "Recién nacido de madre con VIH no controlado", "Peso al nacer < 2000 g (diferir)"],
    mechanism: "Vacuna viva atenuada de Mycobacterium bovis (bacilo de Calmette-Guérin); induce inmunidad celular.",
    route_of_administration: ["Intradérmica"],
    pregnancy_category: "Contraindicada en el embarazo (vacuna viva).",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: ["Vacuna Bcg"],
  },
  {
    slug: "vacuna-hepatitis-b",
    generic_name: "Vacuna contra la hepatitis B",
    indications: ["Prevención de la infección por el virus de la hepatitis B"],
    contraindications: ["Hipersensibilidad a la levadura o a componentes de la vacuna"],
    mechanism: "Vacuna recombinante del antígeno de superficie (HBsAg); induce anticuerpos anti-HBs.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Puede usarse en el embarazo si está indicada (vacuna inactivada).",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: ["Gene Vac B"],
  },
  {
    slug: "vacuna-hepatitis-a",
    generic_name: "Vacuna contra la hepatitis A",
    indications: ["Prevención de la infección por el virus de la hepatitis A"],
    contraindications: ["Hipersensibilidad a componentes de la vacuna"],
    mechanism: "Vacuna de virus inactivado; induce anticuerpos protectores.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Puede usarse si el riesgo lo justifica (virus inactivado).",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: ["Avaxim 160", "Avaxim Pediatrico", "Havrix", "Vaqta"],
  },
  {
    slug: "vacuna-pentavalente",
    generic_name: "Vacuna pentavalente (DPT-HepB-Hib)",
    indications: ["Prevención de difteria, tétanos, tos ferina, hepatitis B e infecciones por Haemophilus influenzae tipo b"],
    contraindications: ["Encefalopatía dentro de los 7 días post-dosis previa", "Reacción anafiláctica a dosis anterior"],
    mechanism: "Combinación de toxoides (difteria/tétanos), componente pertussis, HBsAg recombinante y polisacárido de Hib conjugado.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Uso pediátrico.",
    lactation_safety: "No aplica (uso en lactantes).",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-hexavalente",
    generic_name: "Vacuna hexavalente (DPaT-HepB-Hib-IPV)",
    indications: ["Prevención de difteria, tétanos, tos ferina, hepatitis B, Haemophilus influenzae tipo b y poliomielitis"],
    contraindications: ["Encefalopatía dentro de los 7 días post-dosis previa", "Hipersensibilidad a componentes"],
    mechanism: "Combinación de toxoides, pertussis acelular, HBsAg, Hib conjugado y poliovirus inactivado.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Uso pediátrico.",
    lactation_safety: "No aplica (uso en lactantes).",
    is_essential_who: false,
    brands: ["Hexaxim", "Infanrix Hexa"],
  },
  {
    slug: "vacuna-dpt",
    generic_name: "Vacuna DPT (difteria, tétanos, tos ferina)",
    indications: ["Prevención de difteria, tétanos y tos ferina"],
    contraindications: ["Encefalopatía post-dosis previa", "Reacción anafiláctica previa"],
    mechanism: "Toxoides diftérico y tetánico + componente pertussis.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Uso pediátrico (ver dTpa para adolescentes/adultos).",
    lactation_safety: "No aplica.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-dtpa",
    generic_name: "Vacuna dTpa acelular (refuerzo)",
    indications: ["Refuerzo contra difteria, tétanos y tos ferina en adolescentes, adultos y embarazadas"],
    contraindications: ["Encefalopatía post-dosis previa", "Hipersensibilidad a componentes"],
    mechanism: "Toxoides difteria/tétanos en dosis reducida + pertussis acelular.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Recomendada en cada embarazo (semana 27-36) para proteger al recién nacido.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: ["Adacel", "Boostrix"],
  },
  {
    slug: "vacuna-dt-adulto",
    generic_name: "Vacuna dT (difteria-tétanos, adulto)",
    indications: ["Prevención de difteria y tétanos; refuerzo en adultos"],
    contraindications: ["Hipersensibilidad a componentes", "Reacción neurológica grave a dosis previa"],
    mechanism: "Toxoides diftérico (dosis reducida) y tetánico.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Puede usarse en el embarazo.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "toxoide-tetanico",
    generic_name: "Toxoide tetánico",
    indications: ["Prevención del tétanos", "Profilaxis antitetánica en heridas"],
    contraindications: ["Hipersensibilidad al toxoide", "Reacción neurológica grave previa"],
    mechanism: "Toxoide tetánico adsorbido; induce antitoxina protectora.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Seguro y recomendado en el embarazo.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: ["Toxoide Tetanico Vacuna Adsorbida"],
  },
  {
    slug: "vacuna-polio-ipv",
    generic_name: "Vacuna antipoliomielítica inactivada (IPV)",
    indications: ["Prevención de la poliomielitis"],
    contraindications: ["Hipersensibilidad a estreptomicina, neomicina o polimixina B"],
    mechanism: "Poliovirus inactivado (tipos 1, 2 y 3); induce anticuerpos séricos.",
    route_of_administration: ["Intramuscular", "Subcutánea"],
    pregnancy_category: "Puede usarse si está indicada (virus inactivado).",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-polio-opv",
    generic_name: "Vacuna antipoliomielítica oral (OPV bivalente)",
    indications: ["Prevención de la poliomielitis"],
    contraindications: ["Inmunodeficiencia", "Contacto domiciliario inmunodeprimido"],
    mechanism: "Poliovirus vivo atenuado (tipos 1 y 3); induce inmunidad intestinal y humoral.",
    route_of_administration: ["Oral"],
    pregnancy_category: "Generalmente diferida en el embarazo (vacuna viva).",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-rotavirus",
    generic_name: "Vacuna contra el rotavirus",
    indications: ["Prevención de la gastroenteritis grave por rotavirus en lactantes"],
    contraindications: ["Antecedente de invaginación intestinal", "Malformación intestinal no corregida", "Inmunodeficiencia combinada grave"],
    mechanism: "Vacuna viva atenuada de rotavirus; induce inmunidad mucosa.",
    route_of_administration: ["Oral"],
    pregnancy_category: "Uso en lactantes.",
    lactation_safety: "No aplica.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-neumococo-conjugada",
    generic_name: "Vacuna antineumocócica conjugada",
    indications: ["Prevención de enfermedad neumocócica invasiva, neumonía y otitis media por Streptococcus pneumoniae"],
    contraindications: ["Hipersensibilidad a componentes (incluido el toxoide diftérico transportador)"],
    mechanism: "Polisacáridos capsulares conjugados a proteína transportadora; respuesta T-dependiente.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Datos limitados; usar si el beneficio lo justifica.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: ["Synflorix"],
  },
  {
    slug: "vacuna-influenza",
    generic_name: "Vacuna contra la influenza (gripe)",
    indications: ["Prevención de la influenza estacional"],
    contraindications: ["Reacción anafiláctica previa a la vacuna"],
    mechanism: "Vacuna inactivada/de subunidades de virus influenza; reformulada cada temporada.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Recomendada en cualquier trimestre del embarazo.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: [],
  },
  {
    slug: "vacuna-spr-mmr",
    generic_name: "Vacuna SPR (sarampión, paperas, rubéola)",
    indications: ["Prevención de sarampión, parotiditis (paperas) y rubéola"],
    contraindications: ["Embarazo", "Inmunodeficiencia grave", "Reacción anafiláctica a la neomicina o gelatina"],
    mechanism: "Vacuna viva atenuada triple viral.",
    route_of_administration: ["Subcutánea"],
    pregnancy_category: "Contraindicada en el embarazo (vacuna viva); evitar embarazo 1 mes.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-varicela",
    generic_name: "Vacuna contra la varicela",
    indications: ["Prevención de la varicela"],
    contraindications: ["Embarazo", "Inmunodeficiencia grave", "Hipersensibilidad a neomicina o gelatina"],
    mechanism: "Vacuna viva atenuada del virus varicela-zóster.",
    route_of_administration: ["Subcutánea"],
    pregnancy_category: "Contraindicada en el embarazo (vacuna viva).",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: [],
  },
  {
    slug: "vacuna-vph",
    generic_name: "Vacuna contra el virus del papiloma humano (VPH)",
    indications: ["Prevención de infecciones por VPH y del cáncer de cuello uterino y otras lesiones asociadas"],
    contraindications: ["Hipersensibilidad a componentes de la vacuna"],
    mechanism: "Vacuna de partículas similares al virus (VLP) de la proteína L1 del VPH.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "No recomendada en el embarazo; diferir.",
    lactation_safety: "Puede usarse durante la lactancia.",
    is_essential_who: true,
    brands: [],
  },
  {
    slug: "vacuna-fiebre-amarilla",
    generic_name: "Vacuna contra la fiebre amarilla",
    indications: ["Prevención de la fiebre amarilla (zonas endémicas y viajeros)"],
    contraindications: ["Inmunodeficiencia", "Alergia grave al huevo", "Menores de 6 meses", "Embarazo (salvo riesgo alto)"],
    mechanism: "Vacuna viva atenuada (cepa 17D).",
    route_of_administration: ["Subcutánea"],
    pregnancy_category: "Generalmente contraindicada (vacuna viva); valorar riesgo.",
    lactation_safety: "Precaución; diferir si es posible.",
    is_essential_who: true,
    brands: ["Stamaril"],
  },
  {
    slug: "vacuna-antirrabica",
    generic_name: "Vacuna antirrábica",
    indications: ["Profilaxis pre y post-exposición de la rabia"],
    contraindications: ["En post-exposición no hay contraindicaciones absolutas (enfermedad mortal)"],
    mechanism: "Vacuna de virus rábico inactivado cultivado en células.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Puede usarse en el embarazo (virus inactivado), sobre todo post-exposición.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: true,
    brands: ["Verorab", "Rabivax-S"],
  },
  {
    slug: "vacuna-meningococo-acwy",
    generic_name: "Vacuna antimeningocócica conjugada ACWY",
    indications: ["Prevención de la enfermedad meningocócica por serogrupos A, C, W e Y"],
    contraindications: ["Hipersensibilidad a componentes (incluido el toxoide transportador)"],
    mechanism: "Polisacáridos capsulares (A, C, W, Y) conjugados a proteína transportadora.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Usar si el beneficio lo justifica.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: ["Menquadfi"],
  },
  {
    slug: "vacuna-covid19",
    generic_name: "Vacuna contra la COVID-19",
    indications: ["Prevención de la enfermedad por SARS-CoV-2 (COVID-19) y sus formas graves"],
    contraindications: ["Reacción anafiláctica a una dosis previa o a componentes de la vacuna"],
    mechanism: "Según plataforma: ARNm, vector viral o subunidad proteica; induce inmunidad contra la proteína S.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Recomendada en el embarazo.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: [],
  },
  {
    slug: "vacuna-vrs",
    generic_name: "Vacuna contra el virus respiratorio sincitial (VRS)",
    indications: ["Prevención de enfermedad respiratoria por VRS en adultos mayores y en lactantes (vía materna)"],
    contraindications: ["Hipersensibilidad a componentes de la vacuna"],
    mechanism: "Vacuna de subunidad de la proteína F estabilizada en prefusión.",
    route_of_administration: ["Intramuscular"],
    pregnancy_category: "Indicada en la gestante (semanas 32-36) para proteger al lactante.",
    lactation_safety: "Compatible con la lactancia.",
    is_essential_who: false,
    brands: ["Abrysvo"],
  },
];

/**
 * Punto de entrada: upsert idempotente de las vacunas como filas Drug.
 */
async function main(): Promise<void> {
  let created = 0;
  let updated = 0;

  for (const v of VACCINES) {
    const med_drug_id = `MED-${v.slug.toUpperCase()}`;
    const id = `drg-${v.slug}`;
    const brandNames: Prisma.InputJsonValue = v.brands.map((name) => ({
      country: "PE",
      name,
    }));

    const data = {
      generic_name: v.generic_name,
      drug_class: "Vacuna",
      indications: v.indications,
      contraindications: v.contraindications,
      mechanism: v.mechanism,
      route_of_administration: v.route_of_administration,
      pregnancy_category: v.pregnancy_category,
      lactation_safety: v.lactation_safety,
      is_essential_who: v.is_essential_who,
      brand_names: brandNames,
      brand_names_search: v.brands,
    };

    const existing = await prisma.drug.findUnique({
      where: { med_drug_id },
      select: { id: true },
    });

    if (existing) {
      await prisma.drug.update({ where: { med_drug_id }, data });
      updated++;
    } else {
      await prisma.drug.create({ data: { id, med_drug_id, ...data } });
      created++;
    }
  }

  // eslint-disable-next-line no-console
  console.log(`Vacunas sembradas: ${created} creadas, ${updated} actualizadas (total ${VACCINES.length}).`);
}

main()
  .catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.error("Fallo en seed-vaccines:", err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
