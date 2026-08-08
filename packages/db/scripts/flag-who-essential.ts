/**
 * flag-who-essential.ts
 *
 * Marca los fármacos de la DB como esenciales según la OMS (`is_essential_who = true`)
 * cruzando contra la WHO Model List of Essential Medicines (24a edición, 2025).
 *
 * ESTRATEGIA DE MATCHING:
 * Los nombres en nuestra DB están en español (DCI español, title-case), mientras que
 * la WHO EML usa INN en inglés. El script:
 *   1. Normaliza ambos lados: minúsculas, sin acentos, trim, espacios colapsados.
 *   2. Traduce sistemáticamente sufijos DCI español → INN inglés (ina→in, eno→ene, etc.).
 *   3. Maneja el patrón "ácido X" → "X acid" (ácido fólico → folic acid).
 *   4. Descompone combinaciones con "/" y matchea si algún componente es esencial.
 *   5. Aplica una tabla de overrides curada para casos que no matchean por regla.
 *   6. CONSERVADOR: ante duda, NO marca (prefiere falso negativo a falso positivo).
 *
 * El script es idempotente: puede correrse N veces con el mismo resultado final.
 *
 * Uso: NODE_OPTIONS=--use-system-ca tsx scripts/flag-who-essential.ts
 * (desde el directorio packages/db con DATABASE_URL en .env)
 */

import { readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Carga packages/db/.env para que Prisma lea DATABASE_URL
process.loadEnvFile(new URL("../.env", import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Tipos
// ─────────────────────────────────────────────────────────────────────────────

/** Estructura del archivo who-eml.json */
interface WhoEmlFile {
  source: string;
  list_version: string;
  source_url: string;
  retrieved_note: string;
  substances: string[];
}

/** Resultado de un match exitoso */
interface MatchedEntry {
  med_drug_id: string;
  generic_name: string;
  matched_who_inn: string;
  match_method: "exact" | "rule" | "combo" | "override";
}

/** Sustancia WHO sin match en nuestra DB */
interface UnmatchedWho {
  who_inn: string;
}

/** Fármaco dudoso (match parcial / necesita revisión manual) */
interface DubiousEntry {
  med_drug_id: string;
  generic_name: string;
  reason: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Normalización de texto
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Elimina acentos/diacríticos de un string.
 * @param str - cadena de entrada
 * @returns cadena sin diacríticos
 */
function removeDiacritics(str: string): string {
  return str.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Normaliza un nombre farmacológico para comparación:
 * lowercase, sin acentos, trim, espacios colapsados, sin puntuación extra.
 * El guion se trata como espacio para unificar "5-fluorouracilo" con "5 fluorouracilo".
 * @param name - nombre a normalizar
 * @returns nombre normalizado
 */
function normalize(name: string): string {
  return removeDiacritics(name)
    .toLowerCase()
    .trim()
    .replace(/-/g, " ")          // guion → espacio (ej: 5-fluorouracilo → 5 fluorouracilo)
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9 ]/g, ""); // elimina toda puntuación excepto espacios
}

/**
 * Preprocesa el nombre de un fármaco de la DB antes de normalizarlo:
 * - Elimina sufijos de forma galénica / aplicación que no forman parte del INN.
 *   Ej: "Metronidazol Tópico" → "Metronidazol", "Eritromicina Tópica" → "Eritromicina".
 * - Conserva el nombre base para el matching.
 * @param name - generic_name como está en la DB
 * @returns nombre sin sufijos de forma galénica
 */
function stripGalenicalSuffixes(name: string): string {
  return name
    .replace(/\s+(Tópico|Tópica|Nasal|Oral|Inhalado|Inhalada|Intravenoso|Parenteral)$/i, "")
    .trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// Tabla de overrides curada manualmente
//
// Formato: clave = generic_name normalizado de nuestra DB (en español)
//          valor = INN inglés normalizado (como aparece en el WHO EML)
//
// Razones de override:
//   - Nombres comerciales en vez de INN (salbutamol/albuterol, paracetamol/acetaminophen)
//   - Cambios ortográficos UK/US (adrenaline/epinephrine, sulphur/sulfur)
//   - Formas conjugadas (ácido valproico → valproic acid, no cubre la regla ácido→acid)
//   - Abreviaturas o formas compuestas con espacio (5-fluorouracilo → fluorouracil)
// ─────────────────────────────────────────────────────────────────────────────
const OVERRIDES: Record<string, string> = {
  // ── Analgésicos / antipiréticos ────────────────────────────────────────────
  "paracetamol": "paracetamol",
  "acetaminofen": "paracetamol",
  "ibuprofeno": "ibuprofen",

  // ── Adrenérgicos / cardiovascular ─────────────────────────────────────────
  "adrenalina": "adrenaline",           // WHO EML usa "adrenaline" Y "epinephrine"
  "noradrenalina": "norepinephrine",
  "dopamina": "dopamine",
  "efedrina": "ephedrine",
  "amlodipino": "amlodipine",           // DB: -ino, WHO: -ine
  "nifedipino": "nifedipine",
  "nitroglicerina": "nitroglycerin",
  "gliceriltrinitrato": "glyceryl trinitrate",
  "mononitrato de isosorbida": "isosorbide mononitrate",
  "isosorbida": "isosorbide dinitrate",
  "verapamilo": "verapamil",
  "enalapril": "enalapril",

  // ── Antibióticos / antiinfecciosos ─────────────────────────────────────────
  "sulfametoxazol": "sulfamethoxazole",
  "trimetoprima sulfametoxazol": "trimethoprim sulfamethoxazole",
  "trimetoprima": "trimethoprim",
  "cotrimoxazol": "trimethoprim sulfamethoxazole",
  "bencilpenicilina": "benzylpenicillin",
  "penicilina g": "benzylpenicillin",
  "penicilina g benzatinica": "benzathine benzylpenicillin",
  "penicilina g benzatinica sodica": "benzathine benzylpenicillin",
  "penicilina v": "phenoxymethylpenicillin",
  "amoxicilina acido clavulanico": "amoxicillin clavulanic acid",
  "ampicilina sulbactam": "ampicillin sulbactam",
  "nitrofurantoina": "nitrofurantoin",
  "acido fusidico": "fusidic acid",
  "acido nalidixco": "nalidixic acid",
  "acido nalidixico": "nalidixic acid",
  "azitromicina": "azithromycin",       // -omicina → -omycin no capturado por regla
  "eritromicina": "erythromycin",
  "gentamicina": "gentamicin",
  "tobramicina": "tobramycin",
  "cloranfenicol": "chloramphenicol",   // -anfenicol sin regla directa
  "doxiciclina": "doxycycline",         // -iciclina → -icycline
  "tetraciclina": "tetracycline",
  "minociclina": "minocycline",
  "isoniazida": "isoniazid",            // -azida → -azid
  "etambutol": "ethambutol",            // -ambutol → -ambutol (similar pero con h)
  "dietilcarbamazina": "diethylcarbamazine",

  // ── Antifúngicos ───────────────────────────────────────────────────────────
  "anfotericina b": "amphotericin b",   // anfotericina → amphotericin
  "nistatina": "nystatin",              // -statina → -statin (fungal) excepción
  "griseofulvina": "griseofulvin",

  // ── Antiparasitarios ──────────────────────────────────────────────────────
  "pirazinamida": "pyrazinamide",
  "pirimetamina": "pyrimethamine",
  "pirantel": "pyrantel",
  "mefloquina": "mefloquine",           // -oquina → -oquine
  "primaquina": "primaquine",
  "cloroquina": "chloroquine",
  "hidroxicloroquina": "hydroxychloroquine",
  "permetrina": "permethrin",           // -trina → -thrin

  // ── Vitaminas y micronutrientes ────────────────────────────────────────────
  "vitamina a": "vitamin a",
  "vitamina d": "vitamin d",
  "vitamina e": "vitamin e",
  "vitamina k": "phytomenadione",
  "colecalciferol": "cholecalciferol",
  "ergocalciferol": "ergocalciferol",
  "tiamina": "thiamine",               // -amina → -amine; excepto aquí -amine → -in
  "riboflavina": "riboflavin",
  "piridoxina": "pyridoxine",
  "niacina": "niacin",
  "acido ascorbico": "ascorbic acid",
  "acido folico": "folic acid",
  "folato calcico": "calcium folinate",
  "leucovorina": "folinic acid",
  "acido folinico": "folinic acid",
  "carbonato de calcio": "calcium",     // WHO lista "calcium" genérico
  "gluconato de calcio": "calcium gluconate",
  "sulfato de magnesio": "magnesium sulfate",
  "sulfato ferroso": "iron",            // La WHO lista como "iron" en varias formas
  "sulfato de zinc": "zinc",
  "zinco": "zinc",

  // ── Oncología ─────────────────────────────────────────────────────────────
  "5 fluorouracilo": "fluorouracil",  // normalize convierte 5- → 5<space>
  "fluorouracilo": "fluorouracil",
  "acido transretinoico": "all-trans retinoic acid",
  "tretinoina": "all-trans retinoic acid",  // ATRA para LMA aguda
  "trioxido de arsenico": "arsenic trioxide",
  "metotrexato": "methotrexate",
  "mercaptopurina": "mercaptopurine",
  "tamoxifeno": "tamoxifen",            // -oxifeno → -oxifen
  "vincristina": "vincristine",         // -ristina → -ristine
  "etopósido": "etoposide",             // -ósido → -oside
  "bleomicina": "bleomycin",
  "doxorrubicina": "doxorubicin",
  "ciclofosfamida": "cyclophosphamide",

  // ── Endocrinología ────────────────────────────────────────────────────────
  "insulina humana": "insulin human",
  "insulina glargina": "insulin glargine",
  "insulina lispro": "insulin lispro",
  "insulina aspart": "insulin aspart",
  "insulina nph": "insulin isophane",
  "levotiroxina": "levothyroxine",
  "tiamazol": "methimazole",            // Tiamazol = metimazol = methimazole
  "metimazol": "methimazole",
  "carbimazol": "carbimazole",
  "glibenclamida": "glibenclamide",     // -clamida → -clamide
  "metformina": "metformin",

  // ── GI / hepáticas ────────────────────────────────────────────────────────
  "lactulosato": "lactulose",
  "lactulosae": "lactulose",
  "colesteramina": "colestyramine",
  "acido ursodesoxicolico": "ursodeoxycholic acid",
  "mesalazina": "mesalazine",
  "metoclopramida": "metoclopramide",   // -clopramida → -clopramide
  "ranitidina": "ranitidine",
  "sen": "senna",                       // En DB aparece como "Sen"

  // ── Neurología / psiquiatría ──────────────────────────────────────────────
  "acido valproico": "valproic acid",
  "valproato": "valproic acid",
  "acido acetilsalicilico": "acetylsalicylic acid",
  "petidina": "pethidine",
  "meperidina": "pethidine",
  "fenitoina": "phenytoin",             // -itoina → -ytoin
  "fenobarbital": "phenobarbital",
  "amitriptilina": "amitriptyline",     // -iptilina → -iptyline
  "clorpromazina": "chlorpromazine",    // -promazina → -promazine
  "carbamazepina": "carbamazepine",     // -mazepina → -mazepine
  "lamotrigina": "lamotrigine",         // -trigina → -trigine
  "fluoxetina": "fluoxetine",           // -oxetina → -oxetine
  "litio": "lithium",                   // litio → lithium
  "loratadina": "loratadine",           // -tadina → -tadine
  "cetirizina": "cetirizine",           // -izina → -izine
  "diazepam": "diazepam",
  "clonazepam": "clonazepam",
  "baclofeno": "baclofen",              // -ofeno → -ofen
  "acetilcisteina": "acetylcysteine",   // -ilcisteína → -ylcysteine
  "acetilcisteína": "acetylcysteine",
  "acenocumarol": "acenocoumarol",      // DB sin 'u', WHO con 'u'
  "alopurinol": "allopurinol",          // DB una 'l', WHO dos 'l'
  "colchicina": "colchicine",           // -icina → -icine
  "azatioprina": "azathioprine",        // -ioprina → -ioprine
  "furosemida": "furosemide",           // -semida → -semide

  // ── Anestesia / urgencias ─────────────────────────────────────────────────
  "tiopental": "thiopental",
  "suxametonio": "suxamethonium",
  "xilocaina": "lidocaine",
  "lignocaine": "lidocaine",
  "lidocaina": "lidocaine",             // -ocaína → -ocaine
  "bupivacaina": "bupivacaine",         // -acaína → -acaine
  "buprenorfina": "buprenorphine",      // -orfina → -orphine
  "fentanilo": "fentanyl",              // -anilo → -anyl
  "ketamina": "ketamine",
  "atropina": "atropine",               // -opina → -opine
  "neostigmina": "neostigmine",         // -igmina → -igmine
  "metadona": "methadone",              // metadona → methadone
  "codeina": "codeine",                 // -eína → -eine
  "morfina": "morphine",                // -orfina → -orphine
  "tramadol": "tramadol",

  // ── Dermatología ─────────────────────────────────────────────────────────
  "acido salicilico": "salicylic acid",
  "peróxido de benzoilo": "benzoyl peroxide",
  "peroxido de benzoilo": "benzoyl peroxide",
  "podofilotoxina": "podophyllum resin",

  // ── Respiratorio ──────────────────────────────────────────────────────────
  "ipratropio": "ipratropium",
  "salbutamol": "salbutamol",           // WHO EML usa salbutamol (no albuterol)
  "beclometasona": "beclometasone",
  "budesonida": "budesonide",           // -sonida → -sonide
  "teofilina": "theophylline",          // -ofilina → -ophylline

  // ── Sales y fluidos ────────────────────────────────────────────────────────
  "sales de rehidratacion oral": "oral rehydration salts",
  "solucion de rehidratacion oral": "oral rehydration salts",
  "sales de rehidratacion": "oral rehydration salts",
  "suero oral": "oral rehydration salts",
  "glucosa": "glucose",
  "cloruro de sodio": "sodium chloride",

  // ── Cardiovascular adicional ──────────────────────────────────────────────
  "amilorida": "amiloride",             // -lorida → -loride
  "clortalidona": "chlortalidone",      // -talidona → -thalidone; pero WHO usa -talid.
  "espironolactona": "spironolactone",  // -olactona → -olactone
  "alprostadilo": "alprostadil",        // -adilo → -adil
  "alteplasa": "alteplase",             // -eplasa → -eplase
  "anastrozol": "anastrozole",          // -ozol → -ozole (ya lo cubre azol→azole pero no -ozol)
  "difenhidramina": "diphenhydramine",  // -hidramina → -hydramine (no cubre la regla h)
  "salmeterol": "salmeterol",
  "dorzolamida": "dorzolamide",         // -zolamida → -zolamide

  // ── Antiparasitarios / antiinfecciosos adicional ──────────────────────────
  "aminofilina": "aminophylline",       // -ofilina → -ophylline
  "sulfadiazina": "sulfadiazine",       // -adiazina → -adiazine
  "sulfadoxina": "sulfadoxine",         // -adoxina → -adoxine
  "artemetro": "artemether",            // forma abreviada en algunos textos
  "artemeter": "artemether",            // DB usa "Arteméter" → normalize → "artemeter"
  "lumefantrina": "lumefantrine",       // -antrina → -antrine (parte de combinación)

  // ── Otros ──────────────────────────────────────────────────────────────────
  "carbon activado": "activated charcoal",
  "dexametasona": "dexamethasone",
  "metilprednisolona": "methylprednisolone",
  "prednisolona": "prednisolone",
  "hidrocortisona": "hydrocortisone",
  "mifepristona": "mifepristone",
  "misoprostol": "misoprostol",
  "oxitocina": "oxytocin",
  "ergometrina": "ergometrine",
  "carbetocina": "carbetocin",
  "acido tranexamico": "tranexamic acid",
  "fitomenadiona": "phytomenadione",
  "vitamina k1": "phytomenadione",
  "glucagon": "glucagon",
  "pralidoxima": "pralidoxime",
  "dimercaprol": "dimercaprol",
  "penicilamina": "penicillamine",
  "deferoxamina": "deferoxamine",
  "desferrioxamina": "deferoxamine",
  "nevirapina": "nevirapine",           // -irapina → -irapine
  "zidovudina": "zidovudine",           // -ovudina → -ovudine
  "acetazolamida": "acetazolamide",     // -zolamida → -zolamide
};

// ─────────────────────────────────────────────────────────────────────────────
// Transformaciones de sufijos INN español → inglés
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Patrones de sufijos para traducción sistemática de DCI español → INN inglés.
 * Se aplican en orden; el primero que matchee gana.
 * Solo se aplica cuando hay un cambio (la versión española difiere del inglés).
 */
const SUFFIX_RULES: Array<[RegExp, string]> = [
  // Sufijos de penicilinas / cefalosporinas
  [/cilina$/, "cillin"],
  [/cefalo/, "cepha"],

  // -azol → -azole
  [/azol$/, "azole"],

  // -idina → -idine
  [/idina$/, "idine"],

  // -ina → -ine (antibióticos, antiparasitarios, muchos más)
  // Cuidado: paracetamol, salbutamol terminan en -ol (no afecta)
  [/erina$/, "erine"],
  [/frina$/, "phrine"],
  [/trina$/, "trine"],
  [/amina$/, "amine"],
  [/lamina$/, "lamine"],
  [/tamina$/, "tamine"],
  [/forina$/, "phorine"],
  [/naftina$/, "naphthine"],
  [/cicina$/, "cycine"],
  [/racina$/, "racine"],
  [/dazina$/, "dazine"],
  [/tazina$/, "tazine"],
  [/tiazina$/, "thiazine"],
  [/pirazina$/, "pyrazine"],
  [/oxacina$/, "oxacin"],
  [/floxacina$/, "floxacin"],
  [/loxacina$/, "loxacin"],
  [/vocina$/, "vomycin"],
  [/micina$/, "mycin"],
  [/ticina$/, "ticin"],
  [/ricina$/, "ricin"],
  [/icina$/, "icin"],
  [/ticina$/, "ticin"],
  [/cicina$/, "cycin"],
  [/tacina$/, "tacin"],
  [/tracina$/, "tracin"],
  [/vacina$/, "vacin"],
  [/dacina$/, "dacin"],
  [/nacina$/, "nacin"],
  [/pacina$/, "pacin"],
  [/ina$/, "in"],           // Regla genérica: -ina → -in (captura metformina→metformin, etc.)

  // -eno → -ene / -en
  [/rifeno$/, "iphene"],
  [/feno$/, "phene"],
  [/tileno$/, "thylene"],
  [/beno$/, "bene"],
  [/preno$/, "prene"],
  [/eno$/, "ene"],

  // -ol (mayoría igual, solo excepciones de sufijo)
  // No se transforma; salbutamol, timolol, etc. son iguales

  // -ona → -one (cetonas, esteroides)
  [/terona$/, "terone"],
  [/sterona$/, "sterone"],
  [/sona$/, "sone"],
  [/trona$/, "trone"],
  [/drona$/, "drone"],
  [/lona$/, "lone"],
  [/nona$/, "none"],
  [/cona$/, "cone"],
  [/zona$/, "zone"],
  [/fona$/, "phone"],
  [/ona$/, "one"],

  // -ato → -ate (ésteres, sales)
  [/lato$/, "late"],
  [/fato$/, "fate"],
  [/bato$/, "bate"],
  [/pato$/, "pate"],
  [/rato$/, "rate"],
  [/sato$/, "sate"],
  [/tato$/, "tate"],
  [/vato$/, "vate"],
  [/ato$/, "ate"],

  // -ato → -ate para nombres de ácidos
  // Nota: el patrón "ácido X" se maneja antes

  // Prefijos especiales
];

/**
 * Aplica las reglas de sufijos para convertir DCI español a INN inglés aproximado.
 * @param spanishNorm - nombre español ya normalizado (sin acentos, lowercase)
 * @returns nombre traducido aproximado en inglés
 */
function applySpanishToEnglishRules(spanishNorm: string): string {
  for (const [pattern, replacement] of SUFFIX_RULES) {
    if (pattern.test(spanishNorm)) {
      return spanishNorm.replace(pattern, replacement);
    }
  }
  return spanishNorm;
}

/**
 * Convierte el patrón "acido X" → "X acid" (y "acido X Y" → "X Y acid").
 * Ejemplos: "acido folico" → "folic acid", "acido ascorbico" → "ascorbic acid".
 * @param spanishNorm - nombre normalizado
 * @returns nombre con "acid" al final si aplica, o el original
 */
function convertAcidoPattern(spanishNorm: string): string {
  if (spanishNorm.startsWith("acido ")) {
    const rest = spanishNorm.slice("acido ".length).trim();
    // Aplica las reglas de sufijo al adjetivo (ej: folico → folic, ascorbico → ascorbic)
    const adjTranslated = rest
      .replace(/ico$/, "ic")    // ácido fólico → folic
      .replace(/oso$/, "ous");  // ácido ferroso → ferrous
    return `${adjTranslated} acid`;
  }
  return spanishNorm;
}

// ─────────────────────────────────────────────────────────────────────────────
// Lógica de matching
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construye un Set de INN normalizados de la WHO EML para lookups O(1).
 * @param substances - lista de INN de la WHO EML (ya en inglés, puede tener mayúsculas)
 * @returns Set de INN normalizados
 */
function buildWhoSet(substances: string[]): Set<string> {
  return new Set(substances.map(normalize));
}

/**
 * Intenta hacer match de un nombre de fármaco en español contra el Set WHO.
 * Devuelve el INN que matcheó, o null si no hay match.
 *
 * Orden de precedencia:
 *   1. Override manual (más confiable)
 *   2. Exact match normalizado (ej: paracetamol = paracetamol)
 *   3. Regla "ácido X" → "X acid"
 *   4. Reglas de sufijo sistemáticas
 *
 * @param spanishName - nombre en español (como está en la DB)
 * @param whoSet - Set de INN normalizados de la WHO EML
 * @returns objeto con el INN matcheado y el método, o null
 */
function matchDrug(
  spanishName: string,
  whoSet: Set<string>
): { inn: string; method: MatchedEntry["match_method"] } | null {
  // Intenta el matching con el nombre original Y con el nombre sin sufijos galenicos
  // (ej: "Metronidazol Tópico" también se prueba como "Metronidazol")
  const namesToTry = [spanishName];
  const stripped = stripGalenicalSuffixes(spanishName);
  if (stripped !== spanishName) {
    namesToTry.push(stripped);
  }

  for (const name of namesToTry) {
    const norm = normalize(name);

    // 1. Override manual
    if (norm in OVERRIDES) {
      const overrideInn = normalize(OVERRIDES[norm]!);
      if (whoSet.has(overrideInn)) {
        return { inn: OVERRIDES[norm]!, method: "override" };
      }
    }

    // 2. Match exacto normalizado
    if (whoSet.has(norm)) {
      return { inn: norm, method: "exact" };
    }

    // 3. Patrón "ácido X" → "X acid"
    const acidConverted = convertAcidoPattern(norm);
    if (acidConverted !== norm && whoSet.has(acidConverted)) {
      return { inn: acidConverted, method: "rule" };
    }
    // También con regla de sufijo sobre el resultado de ácido
    if (acidConverted !== norm) {
      const acidWithSuffix = applySpanishToEnglishRules(acidConverted);
      if (acidWithSuffix !== acidConverted && whoSet.has(acidWithSuffix)) {
        return { inn: acidWithSuffix, method: "rule" };
      }
    }

    // 4. Reglas de sufijo
    const ruleConverted = applySpanishToEnglishRules(norm);
    if (ruleConverted !== norm && whoSet.has(ruleConverted)) {
      return { inn: ruleConverted, method: "rule" };
    }
  }

  return null;
}

/**
 * Intenta hacer match de una combinación "A/B" o "A/B/C" verificando si
 * alguno de los componentes individuales está en la WHO EML.
 * CONSERVADOR: solo marca si la combinación en sí o un componente claramente esencial.
 *
 * @param spanishName - nombre de la combinación (ej: "Amoxicilina/Ácido Clavulánico")
 * @param whoSet - Set de INN normalizados de la WHO EML
 * @returns objeto con el INN matcheado y el método, o null
 */
function matchCombo(
  spanishName: string,
  whoSet: Set<string>
): { inn: string; method: MatchedEntry["match_method"] } | null {
  // Primero intenta la combinación completa normalizada (con / reemplazado por espacio)
  const normCombo = normalize(spanishName.replace(/\//g, " "));
  if (whoSet.has(normCombo)) {
    return { inn: normCombo, method: "combo" };
  }

  // Luego intenta cada componente
  const parts = spanishName.split("/").map((p) => p.trim());
  const matchedComponents: string[] = [];

  for (const part of parts) {
    const result = matchDrug(part, whoSet);
    if (result !== null) {
      matchedComponents.push(result.inn);
    }
  }

  // Solo marca si TODOS los componentes matchean (más conservador)
  // o si el primer componente principal matchea y es claramente esencial
  if (matchedComponents.length === parts.length) {
    return { inn: matchedComponents.join(" + "), method: "combo" };
  }

  // Si al menos el componente principal (primero) matchea, también marca
  // pero con método "combo" para indicar match parcial de combinación
  if (matchedComponents.length >= 1) {
    // Verifica que el primer componente sea el activo principal
    const firstResult = matchDrug(parts[0]!, whoSet);
    if (firstResult !== null) {
      return { inn: firstResult.inn + " (combination)", method: "combo" };
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Script principal
// ─────────────────────────────────────────────────────────────────────────────

const prisma = new PrismaClient();

/**
 * Punto de entrada principal del script.
 * Lee la lista WHO, hace matching contra los fármacos en la DB,
 * aplica el flag is_essential_who, y escribe los archivos de auditoría.
 */
async function main(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const dataDir = path.resolve(__dirname, "../data");

  // ── 1. Cargar la WHO EML ────────────────────────────────────────────────
  const emlPath = path.join(dataDir, "who-eml.json");
  const emlFile = JSON.parse(readFileSync(emlPath, "utf-8")) as WhoEmlFile;
  const whoSet = buildWhoSet(emlFile.substances);

  console.log(`\nMEDEX · WHO Essential Medicines Flag`);
  console.log(`Lista: ${emlFile.list_version}`);
  console.log(`Sustancias WHO cargadas: ${emlFile.substances.length} (${whoSet.size} únicas normalizadas)\n`);

  // ── 2. Leer todos los fármacos de la DB ────────────────────────────────
  console.log("Leyendo fármacos de la DB...");
  const drugs = await prisma.drug.findMany({
    select: { id: true, med_drug_id: true, generic_name: true },
    orderBy: { generic_name: "asc" },
  });
  console.log(`Total fármacos en DB: ${drugs.length}\n`);

  // ── 3. Matching ────────────────────────────────────────────────────────
  const matched: MatchedEntry[] = [];
  const dubious: DubiousEntry[] = [];

  for (const drug of drugs) {
    const name = drug.generic_name;
    const isCombo = name.includes("/");

    let result: { inn: string; method: MatchedEntry["match_method"] } | null =
      null;

    if (isCombo) {
      result = matchCombo(name, whoSet);
    } else {
      result = matchDrug(name, whoSet);
    }

    if (result !== null) {
      matched.push({
        med_drug_id: drug.med_drug_id,
        generic_name: name,
        matched_who_inn: result.inn,
        match_method: result.method,
      });
    }
  }

  // ── 4. Detectar sustancias WHO sin match en nuestra DB ─────────────────
  // Construye Set de INN matcheados
  const matchedInns = new Set(
    matched.map((m) => normalize(m.matched_who_inn.replace(" (combination)", "")))
  );

  const unmatchedWho: UnmatchedWho[] = [];
  for (const substance of emlFile.substances) {
    const normSubstance = normalize(substance);
    // Considera matcheada si algún drug matcheó contra esta INN
    const found = [...matchedInns].some(
      (inn) => inn === normSubstance || inn.startsWith(normSubstance)
    );
    if (!found) {
      unmatchedWho.push({ who_inn: substance });
    }
  }

  // ── 5. Aplicar el flag en la DB (idempotente, upsert por med_drug_id) ──
  console.log(`Matches encontrados: ${matched.length}`);
  console.log("Aplicando is_essential_who = true en la DB...\n");

  const matchedIds = new Set(matched.map((m) => m.med_drug_id));

  // Pone true a los matcheados, false a los que NO matchearon (reset limpio)
  for (const drug of drugs) {
    const shouldBeEssential = matchedIds.has(drug.med_drug_id);
    await prisma.drug.update({
      where: { med_drug_id: drug.med_drug_id },
      data: { is_essential_who: shouldBeEssential },
    });
  }

  // ── 6. Verificación post-update ────────────────────────────────────────
  const countEssential = await prisma.drug.count({
    where: { is_essential_who: true },
  });
  const totalDrugs = await prisma.drug.count();

  // ── 7. Escribir archivos de auditoría ──────────────────────────────────
  const matchedPath = path.join(dataDir, "who-essential.matched.json");
  const reportPath = path.join(dataDir, "who-essential.report.json");

  writeFileSync(
    matchedPath,
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        list_version: emlFile.list_version,
        count: matched.length,
        matches: matched,
      },
      null,
      2
    ),
    "utf-8"
  );

  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        list_version: emlFile.list_version,
        summary: {
          who_substances_total: emlFile.substances.length,
          who_substances_unique_normalized: whoSet.size,
          db_drugs_total: totalDrugs,
          db_drugs_marked_essential: countEssential,
          coverage_pct: ((countEssential / totalDrugs) * 100).toFixed(1) + "%",
          who_substances_found_in_db: matched.length,
          who_substances_not_in_db: unmatchedWho.length,
        },
        dubious_for_review: dubious,
        who_substances_not_in_db: unmatchedWho,
      },
      null,
      2
    ),
    "utf-8"
  );

  // ── 8. Reporte final en consola ────────────────────────────────────────
  console.log("════════════════════════════════════════");
  console.log("RESULTADO FINAL");
  console.log("════════════════════════════════════════");
  console.log(`Lista WHO usada:          ${emlFile.list_version}`);
  console.log(`Sustancias WHO (raw):     ${emlFile.substances.length}`);
  console.log(`Sustancias WHO (únicas):  ${whoSet.size}`);
  console.log(`Fármacos en DB:           ${totalDrugs}`);
  console.log(`Marcados is_essential_who = true:  ${countEssential}`);
  console.log(
    `Cobertura DB sobre lista WHO: ${((countEssential / whoSet.size) * 100).toFixed(1)}%`
  );
  console.log(`Sustancias WHO no en DB:  ${unmatchedWho.length}`);
  console.log("");
  console.log("Ejemplos de matches:");
  matched.slice(0, 15).forEach((m) => {
    console.log(`  [${m.match_method}] ${m.generic_name} → ${m.matched_who_inn}`);
  });
  console.log("");
  console.log(`Archivos generados:`);
  console.log(`  ${matchedPath}`);
  console.log(`  ${reportPath}`);
  console.log("════════════════════════════════════════\n");
}

main()
  .catch((error: unknown) => {
    console.error("Error en flag-who-essential:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
