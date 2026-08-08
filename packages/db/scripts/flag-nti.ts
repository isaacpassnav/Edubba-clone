/**
 * flag-nti.ts
 *
 * Marca los fármacos de la DB con índice/margen terapéutico estrecho
 * (`therapeutic_margin_narrow = true`), análogo al flag `is_essential_who`.
 *
 * ESTRATEGIA DE MATCHING:
 * Reutiliza el mismo normalizador ES→EN de flag-who-essential.ts (funciones
 * de normalización, tabla de overrides, reglas de sufijo, patrón "ácido X").
 * La lista NTI está en `data/nti-list.json` con sustancias en INN inglés.
 *
 * CONSERVADOR: ante duda, NO marca (preferí falso negativo).
 *   - Combinaciones con "/": solo se marca si el componente principal es NTI.
 *   - Formas tópicas/oftálmicas: excluidas (no aplica el TI sistémico).
 *   - Si el match es débil o ambiguo, se registra en dubious sin marcar.
 *
 * IDEMPOTENCIA:
 *   1. Resetea therapeutic_margin_narrow = false en TODOS los fármacos.
 *   2. Setea true solo en los matcheados.
 *   Se puede correr N veces con el mismo resultado final.
 *
 * Uso: NODE_OPTIONS=--use-system-ca tsx scripts/flag-nti.ts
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

/** Estructura del archivo nti-list.json */
interface NtiFile {
  source_note: string;
  substances: string[];
}

/** Fármaco mínimo leído desde la DB */
interface DrugRow {
  id: string;
  med_drug_id: string;
  generic_name: string;
}

/** Resultado de un match exitoso */
interface MatchedEntry {
  med_drug_id: string;
  generic_name: string;
  matched_inn: string;
  match_method: "exact" | "rule" | "combo" | "override";
}

/** Fármaco dudoso (match parcial / excluido por política) */
interface DubiousEntry {
  med_drug_id: string;
  generic_name: string;
  reason: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Normalización de texto
// (reutilizado de flag-who-essential.ts — misma lógica, sin duplicar)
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
 * El guion se trata como espacio para unificar "5-fluorouracilo" → "5 fluorouracilo".
 * @param name - nombre a normalizar
 * @returns nombre normalizado
 */
function normalize(name: string): string {
  return removeDiacritics(name)
    .toLowerCase()
    .trim()
    .replace(/-/g, " ")           // guion → espacio
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9 ]/g, ""); // elimina puntuación excepto espacios y dígitos
}

/**
 * Elimina sufijos de forma galénica o vía de administración que no forman
 * parte del INN. Ej: "Metronidazol Tópico" → "Metronidazol".
 * Conservativo: solo elimina patrones bien conocidos.
 * @param name - generic_name como está en la DB
 * @returns nombre sin sufijo galénico
 */
function stripGalenicalSuffixes(name: string): string {
  return name
    .replace(
      /\s+(Tópico|Tópica|Oftálmico|Oftálmica|Nasal|Oral|Inhalado|Inhalada|Intravenoso|Parenteral|Inyectable|Transdérmico|Transdérmica)$/i,
      ""
    )
    .trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// Tabla de overrides curada para NTI
//
// Formato: clave = generic_name normalizado en español (nuestra DB)
//          valor = INN inglés (como aparece en nti-list.json)
//
// Razones:
//   - Nombres DCI español con cambio ortográfico importante no cubierto por reglas
//   - Sinónimos o formas alternativas usadas en DIGEMID/CIMA
//   - Combinaciones o sales donde el componente principal es NTI
// ─────────────────────────────────────────────────────────────────────────────
const OVERRIDES: Record<string, string> = {
  // ── Anticoagulantes ───────────────────────────────────────────────────────
  "warfarina": "warfarin",

  // ── Cardíacos ─────────────────────────────────────────────────────────────
  "digoxina": "digoxin",
  "amiodarona": "amiodarone",
  "quinidina": "quinidine",
  "procainamida": "procainamide",
  "flecainida": "flecainide",
  "propafenona": "propafenone",

  // ── Antiepilépticos ───────────────────────────────────────────────────────
  "fenitoina": "phenytoin",           // acento eliminado por normalize
  "carbamazepina": "carbamazepine",
  "acido valproico": "valproic acid",
  "valproato": "valproic acid",       // valproato sódico / divalproato → misma sustancia NTI
  "divalproato": "valproic acid",     // divalproex = forma estabilizada del valproato
  "fenobarbital": "phenobarbital",
  "etosuximida": "ethosuximide",

  // ── Hormona tiroidea ──────────────────────────────────────────────────────
  "levotiroxina": "levothyroxine",

  // ── Broncodilatador xantínico ─────────────────────────────────────────────
  "teofilina": "theophylline",
  "aminofilina": "theophylline",       // aminofilina = teofilina + etilendiamina; mismo NTI

  // ── Inmunosupresores ──────────────────────────────────────────────────────
  "ciclosporina": "cyclosporine",
  "tacrolimus": "tacrolimus",
  "everolimus": "everolimus",
  "temsirolimus": "sirolimus",         // temsirolimus = profármaco de sirolimus; NTI por ext.
  "micofenolato": "mycophenolate",
  "azatioprina": "azathioprine",

  // ── Antineoplásicos NTI ───────────────────────────────────────────────────
  "metotrexato": "methotrexate",

  // ── Litio ─────────────────────────────────────────────────────────────────
  "litio": "lithium",
  "carbonato de litio": "lithium",    // sal de litio más común; mismo NTI

  // ── Aminoglucósidos ───────────────────────────────────────────────────────
  "gentamicina": "gentamicin",
  "amikacina": "amikacin",
  "tobramicina": "tobramycin",
  "estreptomicina": "streptomycin",

  // ── Glucopéptidos ─────────────────────────────────────────────────────────
  "vancomicina": "vancomycin",

  // ── Polipéptidos (NTI por nefrotoxicidad/ventana estrecha) ───────────────
  "colistina": "colistin",

  // ── Anticoagulante ───────────────────────────────────────────────────────
  "heparina": "heparin",
};

// ─────────────────────────────────────────────────────────────────────────────
// Reglas de sufijo DCI español → INN inglés
// (subconjunto relevante para las sustancias NTI; completo en flag-who-essential)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Patrones de sufijos para traducción sistemática DCI español → INN inglés.
 * Se aplican en orden; el primero que matchee gana.
 */
const SUFFIX_RULES: Array<[RegExp, string]> = [
  [/cilina$/, "cillin"],
  [/azol$/, "azole"],
  [/idina$/, "idine"],
  [/erina$/, "erine"],
  [/frina$/, "phrine"],
  [/trina$/, "trine"],
  [/amina$/, "amine"],
  [/lamina$/, "lamine"],
  [/tamina$/, "tamine"],
  [/micina$/, "mycin"],
  [/icina$/, "icin"],
  [/tacina$/, "tacin"],
  [/ina$/, "in"],
  [/feno$/, "phene"],
  [/tileno$/, "thylene"],
  [/eno$/, "ene"],
  [/terona$/, "terone"],
  [/sona$/, "sone"],
  [/zona$/, "zone"],
  [/lona$/, "lone"],
  [/ona$/, "one"],
  [/lato$/, "late"],
  [/fato$/, "fate"],
  [/rato$/, "rate"],
  [/ato$/, "ate"],
];

/**
 * Aplica reglas de sufijo para convertir DCI español a INN inglés aproximado.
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
 * Convierte el patrón "acido X" → "X acid".
 * Ej: "acido valproico" → "valproic acid".
 * @param spanishNorm - nombre normalizado
 * @returns nombre con "acid" al final si aplica, o el original
 */
function convertAcidoPattern(spanishNorm: string): string {
  if (spanishNorm.startsWith("acido ")) {
    const rest = spanishNorm.slice("acido ".length).trim();
    const adjTranslated = rest
      .replace(/ico$/, "ic")
      .replace(/oso$/, "ous");
    return `${adjTranslated} acid`;
  }
  return spanishNorm;
}

// ─────────────────────────────────────────────────────────────────────────────
// Lógica de matching
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construye un Set de INN NTI normalizados para lookups O(1).
 * @param substances - lista de INN en inglés (de nti-list.json)
 * @returns Set de INN normalizados
 */
function buildNtiSet(substances: string[]): Set<string> {
  return new Set(substances.map(normalize));
}

/**
 * Intenta hacer match de un nombre de fármaco en español contra el Set NTI.
 * Devuelve el INN que matcheó, o null si no hay match.
 *
 * Orden de precedencia:
 *   1. Override manual (más confiable para sustancias NTI)
 *   2. Match exacto normalizado
 *   3. Patrón "ácido X" → "X acid"
 *   4. Reglas de sufijo sistemáticas
 *
 * @param spanishName - nombre en español (como está en la DB)
 * @param ntiSet - Set de INN NTI normalizados
 * @returns objeto con el INN matcheado y el método, o null
 */
function matchDrug(
  spanishName: string,
  ntiSet: Set<string>
): { inn: string; method: MatchedEntry["match_method"] } | null {
  // Prueba con el nombre original Y sin sufijo galénico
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
      if (ntiSet.has(overrideInn)) {
        return { inn: OVERRIDES[norm]!, method: "override" };
      }
    }

    // 2. Match exacto normalizado
    if (ntiSet.has(norm)) {
      return { inn: norm, method: "exact" };
    }

    // 3. Patrón "ácido X" → "X acid"
    const acidConverted = convertAcidoPattern(norm);
    if (acidConverted !== norm && ntiSet.has(acidConverted)) {
      return { inn: acidConverted, method: "rule" };
    }
    if (acidConverted !== norm) {
      const acidWithSuffix = applySpanishToEnglishRules(acidConverted);
      if (acidWithSuffix !== acidConverted && ntiSet.has(acidWithSuffix)) {
        return { inn: acidWithSuffix, method: "rule" };
      }
    }

    // 4. Reglas de sufijo
    const ruleConverted = applySpanishToEnglishRules(norm);
    if (ruleConverted !== norm && ntiSet.has(ruleConverted)) {
      return { inn: ruleConverted, method: "rule" };
    }
  }

  return null;
}

/**
 * Intenta hacer match de una combinación "A/B" contra el Set NTI.
 * CONSERVADOR: solo marca si el primer componente (principio activo principal)
 * es una sustancia NTI reconocida. No marca si el NTI es un componente secundario.
 *
 * @param spanishName - nombre de la combinación (ej: "Heparina/NaCl")
 * @param ntiSet - Set de INN NTI normalizados
 * @returns objeto con el INN matcheado y el método, o null
 */
function matchCombo(
  spanishName: string,
  ntiSet: Set<string>
): { inn: string; method: MatchedEntry["match_method"] } | null {
  // Primero prueba la combinación completa
  const normCombo = normalize(spanishName.replace(/\//g, " "));
  if (ntiSet.has(normCombo)) {
    return { inn: normCombo, method: "combo" };
  }

  // Solo marca si el primer componente es NTI (principio activo principal)
  const parts = spanishName.split("/").map((p) => p.trim());
  const firstResult = matchDrug(parts[0]!, ntiSet);
  if (firstResult !== null) {
    return { inn: firstResult.inn + " (combination)", method: "combo" };
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Script principal
// ─────────────────────────────────────────────────────────────────────────────

const prisma = new PrismaClient();

/**
 * Punto de entrada principal del script.
 * Lee la lista NTI, hace matching contra los fármacos en la DB,
 * aplica el flag therapeutic_margin_narrow, y escribe los archivos de auditoría.
 */
async function main(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const dataDir = path.resolve(__dirname, "../data");

  // ── 1. Cargar la lista NTI ─────────────────────────────────────────────
  const ntiPath = path.join(dataDir, "nti-list.json");
  const ntiFile = JSON.parse(readFileSync(ntiPath, "utf-8")) as NtiFile;
  const ntiSet = buildNtiSet(ntiFile.substances);

  console.log(`\nMEDEX · Narrow Therapeutic Index (NTI) Flag`);
  console.log(`Sustancias NTI cargadas: ${ntiFile.substances.length} (${ntiSet.size} únicas normalizadas)`);
  console.log(`Fuente: ${ntiFile.source_note.slice(0, 120)}...\n`);

  // ── 2. Leer todos los fármacos de la DB ────────────────────────────────
  console.log("Leyendo fármacos de la DB...");
  const drugs: DrugRow[] = await prisma.drug.findMany({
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

    // Política de exclusión preventiva: formas tópicas/oftálmicas
    // no aplican el criterio de índice terapéutico sistémico.
    const normName = normalize(name);
    if (
      normName.includes("topico") ||
      normName.includes("topica") ||
      normName.includes("oftalmico") ||
      normName.includes("oftalmica")
    ) {
      // Verifica si el principio base (sin sufijo) sería NTI
      const stripped = stripGalenicalSuffixes(name);
      const baseResult = matchDrug(stripped, ntiSet);
      if (baseResult !== null) {
        dubious.push({
          med_drug_id: drug.med_drug_id,
          generic_name: name,
          reason: `Forma tópica/oftálmica excluida; base '${stripped}' es NTI (${baseResult.inn})`,
        });
      }
      continue;
    }

    let result: { inn: string; method: MatchedEntry["match_method"] } | null =
      null;

    if (isCombo) {
      result = matchCombo(name, ntiSet);
    } else {
      result = matchDrug(name, ntiSet);
    }

    if (result !== null) {
      matched.push({
        med_drug_id: drug.med_drug_id,
        generic_name: name,
        matched_inn: result.inn,
        match_method: result.method,
      });
    }
  }

  // ── 4. Aplicar el flag en la DB (idempotente) ──────────────────────────
  console.log(`Matches encontrados: ${matched.length}`);
  console.log(
    "Reseteando therapeutic_margin_narrow = false en todos los fármacos..."
  );

  // Paso 1: reset completo (garantiza idempotencia)
  await prisma.drug.updateMany({
    data: { therapeutic_margin_narrow: false },
  });

  // Paso 2: setea true solo en los matcheados
  const matchedIds = matched.map((m) => m.med_drug_id);

  console.log(
    `Aplicando therapeutic_margin_narrow = true en ${matchedIds.length} fármacos...\n`
  );

  if (matchedIds.length > 0) {
    await prisma.drug.updateMany({
      where: { med_drug_id: { in: matchedIds } },
      data: { therapeutic_margin_narrow: true },
    });
  }

  // ── 5. Verificación post-update ────────────────────────────────────────
  const countNti = await prisma.drug.count({
    where: { therapeutic_margin_narrow: true },
  });
  const totalDrugs = await prisma.drug.count();

  // ── 6. Escribir archivos de auditoría ──────────────────────────────────
  const matchedPath = path.join(dataDir, "nti.matched.json");

  writeFileSync(
    matchedPath,
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        source_note: ntiFile.source_note,
        nti_substances_in_list: ntiFile.substances.length,
        db_drugs_marked_nti: countNti,
        dubious_excluded: dubious.length,
        matches: matched,
        dubious_for_review: dubious,
      },
      null,
      2
    ),
    "utf-8"
  );

  // ── 7. Reporte final en consola ────────────────────────────────────────
  console.log("════════════════════════════════════════");
  console.log("RESULTADO FINAL");
  console.log("════════════════════════════════════════");
  console.log(`Sustancias NTI en lista:          ${ntiFile.substances.length}`);
  console.log(`Fármacos en DB:                   ${totalDrugs}`);
  console.log(`Marcados therapeutic_margin_narrow = true: ${countNti}`);
  console.log(`Excluidos por política (tópicos): ${dubious.length}`);
  console.log("");
  console.log("Matches aplicados:");
  matched.forEach((m) => {
    console.log(`  [${m.match_method}] ${m.generic_name} → ${m.matched_inn}`);
  });

  if (dubious.length > 0) {
    console.log("\nExcluidos (revisar si ampliar criterio):");
    dubious.forEach((d) => {
      console.log(`  [EXCLUIDO] ${d.generic_name} — ${d.reason}`);
    });
  }

  console.log("");
  console.log(`Archivo de auditoría: ${matchedPath}`);
  console.log("════════════════════════════════════════\n");
}

main()
  .catch((error: unknown) => {
    console.error("Error en flag-nti:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
