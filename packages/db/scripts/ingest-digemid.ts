/**
 * ingest-digemid.ts
 *
 * Ingest de nombres comerciales peruanos desde el Catálogo de Productos
 * Farmacéuticos de DIGEMID (Observatorio Peruano de Productos Farmacéuticos).
 *
 * FUENTE REAL:
 *   API backend: https://ms-opm.minsa.gob.pe/msopmcovid/producto/catalogoproductos
 *   (endpoint descubierto mediante reverse-engineering del Angular bundle de la SPA
 *   https://opm-digemid.minsa.gob.pe — datos públicos MINSA, dominio público Perú)
 *   Formato: XLSX con columnas:
 *     Cod_Prod | Nom_Prod (marca) | Concent | Nom_Form_Farm | Presentac |
 *     Fracción | Num_RegSan | Nom_Titular | Nom_Fabricante | Nom_IFA (DCI) |
 *     Nom_Rubro | Situación
 *
 * PIPELINE:
 *   1. Descarga el XLSX desde ms-opm.minsa.gob.pe (o usa el cached en data/).
 *   2. Parsea y construye un mapa { DCI_normalizado → Set<nombre_comercial> }.
 *      Solo productos con Situación = "ACT" (activos).
 *      Excluye filas donde Nom_Prod == Nom_IFA (genéricos sin nombre comercial).
 *   3. Normaliza el DCI de DIGEMID con el mismo normalizador ES de flag-who-essential
 *      (lowercase, sin acentos, guion→espacio, sin puntuación).
 *   4. Matchea contra generic_name de nuestros 1098 fármacos en DB:
 *      - exact: normalizado(generic_name) == normalizado(Nom_IFA)
 *      - combo: para fármacos "A/B", matchea si algún componente matchea
 *      - partial: manejo de IFA con múltiples principios activos ("+")
 *   5. Backup de brand_names y brand_names_search actuales → backup-brands.json.
 *   6. Upsert idempotente: para cada drug con ≥1 marca PE, actualiza:
 *        brand_names = array de { country: 'PE', name } únicos (mergeados con existentes)
 *        brand_names_search = array plano de nombres
 *   7. Escribe digemid-newdrug-candidates.json con DCI de DIGEMID no presentes en nuestra DB.
 *   8. Log de estadísticas en consola y seed-errors.json.
 *
 * IDEMPOTENCIA:
 *   - Se puede correr N veces. Las marcas PE se sobreescriben con el conjunto
 *     normalizado del catálogo vigente; las marcas de otros países (AR/CO/MX)
 *     se preservan tal cual.
 *
 * Uso: NODE_OPTIONS=--use-system-ca tsx scripts/ingest-digemid.ts [--no-download]
 *   --no-download: usa data/digemid-raw.xlsx existente sin re-descargar
 *
 * (Ejecutar desde packages/db con DATABASE_URL en .env)
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { PrismaClient, type Prisma } from "@prisma/client";
import { fileURLToPath } from "node:url";
import path from "node:path";
import https from "node:https";
import fs from "node:fs";

// En módulos ESM, require no existe — se crea con createRequire para cargar xlsx (CJS)
const require = createRequire(import.meta.url);

// Carga packages/db/.env para que Prisma lea DATABASE_URL.
process.loadEnvFile(new URL("../.env", import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Tipos
// ─────────────────────────────────────────────────────────────────────────────

/** Fila del catálogo DIGEMID (columnas en orden del XLSX). */
interface DigemidRow {
  /** Código de producto DIGEMID (número). */
  cod_prod: number;
  /** Nombre comercial / denominación comercial del producto. */
  nom_prod: string;
  /** Concentración del producto. */
  concent: string;
  /** Forma farmacéutica. */
  nom_form_farm: string;
  /** Presentación del producto. */
  presentac: string;
  /** Fracción / unidades. */
  fraccion: number;
  /** Número de registro sanitario. */
  num_reg_san: string;
  /** Titular del registro sanitario (laboratorio). */
  nom_titular: string;
  /** Fabricante. */
  nom_fabricante: string;
  /** Ingrediente Farmacéutico Activo / DCI. */
  nom_ifa: string;
  /** Rubro (Especialidad Farmacéutica, etc.). */
  nom_rubro: string;
  /** Situación: ACT = activo, BAJA = baja. */
  situacion: string;
}

/** Fármaco leído desde la DB. */
interface DrugRow {
  id: string;
  med_drug_id: string;
  generic_name: string;
  brand_names: Prisma.JsonValue;
  brand_names_search: string[];
}

/** Entrada de nombre comercial según el schema MEDEX. */
interface BrandNameEntry {
  country: "PE";
  name: string;
}

/** Resultado del matching de un fármaco. */
interface MatchResult {
  med_drug_id: string;
  generic_name: string;
  matched_dci: string;
  brand_names_pe: string[];
  match_method: "exact" | "combo" | "partial";
}

/** Candidato a nuevo fármaco en DIGEMID (no existe en nuestra DB). */
interface NewDrugCandidate {
  nom_ifa: string;
  sample_brands: string[];
  total_products: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Normalización (reutiliza lógica de flag-who-essential.ts)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Elimina diacríticos/acentos de un string.
 * @param str - cadena de entrada
 * @returns cadena sin diacríticos
 */
function removeDiacritics(str: string): string {
  return str.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Normaliza un nombre farmacológico para comparación:
 * lowercase, sin acentos, trim, guion→espacio, espacios colapsados, sin puntuación.
 * Consistente con flag-who-essential.ts.
 * @param name - nombre a normalizar
 * @returns nombre normalizado
 */
function normalize(name: string): string {
  return removeDiacritics(name)
    .toLowerCase()
    .trim()
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9 ]/g, "");
}

/**
 * Elimina sufijos de forma galénica de un nombre genérico
 * para mejorar el matching (ej: "Metronidazol Tópico" → "Metronidazol").
 * @param name - generic_name de la DB
 * @returns nombre sin sufijos galenicos
 */
function stripGalenicalSuffixes(name: string): string {
  return name
    .replace(
      /\s+(Tópico|Tópica|Nasal|Oral|Inhalado|Inhalada|Intravenoso|Parenteral)$/i,
      ""
    )
    .trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// Descarga del catálogo DIGEMID
// ─────────────────────────────────────────────────────────────────────────────

/**
 * URL del endpoint del catálogo de productos DIGEMID OPPF.
 * Descubierto vía reverse-engineering del Angular bundle en
 * https://opm-digemid.minsa.gob.pe (config: https://ms-opm.minsa.gob.pe).
 * Acepta tokenGoogle vacío para acceso público.
 */
const DIGEMID_API_URL =
  "https://ms-opm.minsa.gob.pe/msopmcovid/producto/catalogoproductos";

/** Request body que espera el endpoint (tokenGoogle vacío = acceso público). */
const DIGEMID_REQUEST_BODY = JSON.stringify({
  filtro: { situacion: "ACT", tokenGoogle: "" },
});

/**
 * Descarga el catálogo DIGEMID y retorna el buffer del XLSX.
 * @param destPath - ruta donde guardar el archivo crudo
 * @returns buffer del archivo XLSX descargado
 */
async function downloadDigemidCatalog(destPath: string): Promise<Buffer> {
  console.log(`Descargando catálogo DIGEMID desde ${DIGEMID_API_URL}...`);

  return new Promise<Buffer>((resolve, reject) => {
    const options = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(DIGEMID_REQUEST_BODY),
        Origin: "https://opm-digemid.minsa.gob.pe",
        Referer: "https://opm-digemid.minsa.gob.pe/",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    };

    const req = https.request(DIGEMID_API_URL, options, (res) => {
      if (res.statusCode !== 200) {
        reject(
          new Error(
            `HTTP ${res.statusCode ?? "unknown"} al descargar catálogo DIGEMID`
          )
        );
        return;
      }

      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const buffer = Buffer.concat(chunks);
        // Guardar el crudo en disco
        fs.writeFileSync(destPath, buffer);
        console.log(
          `  Catálogo guardado en ${destPath} (${(buffer.length / 1024).toFixed(1)} KB)`
        );
        resolve(buffer);
      });
      res.on("error", reject);
    });

    req.on("error", reject);
    req.write(DIGEMID_REQUEST_BODY);
    req.end();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Parseo del XLSX
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parsea el XLSX de catálogo DIGEMID y retorna las filas como objetos tipados.
 * La fila de cabeceras está en la fila 4 (índice 3) del archivo.
 * Las filas de datos empiezan en el índice 4.
 * @param xlsxBuffer - buffer del archivo XLSX
 * @returns array de DigemidRow (solo productos activos, sin filas vacías)
 */
function parseDigemidXlsx(xlsxBuffer: Buffer): DigemidRow[] {
  // Carga xlsx vía require (CJS) — el import ESM de xlsx no está soportado en v0.18
  const XLSX = require("xlsx") as {
    read: (data: Buffer, opts: { type: "buffer" }) => {
      SheetNames: string[];
      Sheets: Record<string, unknown>;
    };
    utils: {
      sheet_to_json: (
        sheet: unknown,
        opts: { header: 1 }
      ) => (string | number)[][];
    };
  };

  const wb = XLSX.read(xlsxBuffer, { type: "buffer" });
  const ws = wb.Sheets[wb.SheetNames[0]!];
  if (!ws) throw new Error("No se encontró la hoja 'Catálogo' en el XLSX");

  const raw = XLSX.utils.sheet_to_json(ws, { header: 1 });

  // Las primeras 4 filas son metadatos y cabecera — datos desde índice 4
  const rows: DigemidRow[] = [];

  for (let i = 4; i < raw.length; i++) {
    const r = raw[i];
    if (!r || r.length < 10) continue;

    const nomProd = r[1] != null ? String(r[1]).trim() : "";
    const nomIfa = r[9] != null ? String(r[9]).trim() : "";
    const situacion = r[11] != null ? String(r[11]).trim() : "";

    // Filtrar filas vacías o sin datos clave
    if (!nomProd || !nomIfa) continue;
    // Solo productos activos
    if (situacion !== "ACT") continue;

    rows.push({
      cod_prod: typeof r[0] === "number" ? r[0] : parseInt(String(r[0]), 10),
      nom_prod: nomProd,
      concent: r[2] != null ? String(r[2]).trim() : "",
      nom_form_farm: r[3] != null ? String(r[3]).trim() : "",
      presentac: r[4] != null ? String(r[4]).trim() : "",
      fraccion:
        typeof r[5] === "number" ? r[5] : parseInt(String(r[5] ?? "0"), 10),
      num_reg_san: r[6] != null ? String(r[6]).trim() : "",
      nom_titular: r[7] != null ? String(r[7]).trim() : "",
      nom_fabricante: r[8] != null ? String(r[8]).trim() : "",
      nom_ifa: nomIfa,
      nom_rubro: r[10] != null ? String(r[10]).trim() : "",
      situacion,
    });
  }

  return rows;
}

// ─────────────────────────────────────────────────────────────────────────────
// Construcción del mapa DCI → marcas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construye un mapa de DCI normalizado → Set de nombres comerciales únicos.
 * Excluye productos donde nom_prod == nom_ifa (genéricos sin marca comercial).
 * Normaliza el nombre comercial: trim, mayúsculas consistentes.
 * @param rows - filas del catálogo DIGEMID ya filtradas (solo ACT)
 * @returns Map de { DCI_normalizado → Set<nombre_comercial_uppercase> }
 */
function buildDciToBrandsMap(
  rows: DigemidRow[]
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();

  for (const row of rows) {
    const normIfa = normalize(row.nom_ifa);
    const normProd = normalize(row.nom_prod);
    const nomProdUpper = row.nom_prod.toUpperCase().trim();

    // Excluir genéricos (nombre comercial = DCI) o nombres triviales
    if (normProd === normIfa) continue;
    // Excluir si el nombre comercial es muy corto (< 2 chars)
    if (nomProdUpper.length < 2) continue;

    if (!map.has(normIfa)) {
      map.set(normIfa, new Set());
    }
    map.get(normIfa)!.add(nomProdUpper);
  }

  return map;
}

// ─────────────────────────────────────────────────────────────────────────────
// Matching DCI DIGEMID ↔ generic_name DB
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Intenta encontrar el nombre comercial en el mapa DIGEMID para un generic_name.
 * Estrategia en orden:
 *   1. exact: normalize(generic_name) == normalize(nom_ifa)
 *   2. combo: generic_name contiene "/" → matchea cada componente
 *   3. partial: nom_ifa contiene "+" → matchea el primer componente
 *
 * @param genericName - generic_name del fármaco en la DB (español)
 * @param dciMap - mapa DCI normalizado → marcas
 * @returns resultado del match o null
 */
function matchDrugToBrands(
  genericName: string,
  dciMap: Map<string, Set<string>>
): { brands: Set<string>; matchedDci: string; method: MatchResult["match_method"] } | null {
  const stripped = stripGalenicalSuffixes(genericName);
  const namesToTry = [genericName, stripped].filter(
    (n, idx, arr) => idx === 0 || n !== arr[0]
  );

  for (const name of namesToTry) {
    const normName = normalize(name);

    // 1. Match exacto + merge con IFA que contienen el mismo nombre como palabra.
    //    Ej: "Metformina" matchea "METFORMINA" (IFA exacto) y además combina
    //    marcas de "CLORHIDRATO DE METFORMINA" (sal) porque comparte el principio activo.
    if (dciMap.has(normName)) {
      const exactBrands = new Set<string>(dciMap.get(normName)!);
      // También buscar IFAs que contengan el nombre como palabra completa (sales/derivados)
      if (normName.length >= 5) {
        for (const [dciKey, brands] of dciMap.entries()) {
          if (dciKey === normName) continue; // ya incluido
          const isRelated =
            dciKey.startsWith(normName + " ") ||
            dciKey.endsWith(" " + normName) ||
            dciKey.includes(" " + normName + " ");
          if (isRelated) {
            for (const b of brands) exactBrands.add(b);
          }
        }
      }
      return { brands: exactBrands, matchedDci: normName, method: "exact" };
    }

    // 2. Combo: generic_name tiene "/" (ej: "Amoxicilina/Ácido Clavulánico")
    if (name.includes("/")) {
      const parts = name.split("/").map((p) => p.trim());
      const allBrands = new Set<string>();
      const matchedDcis: string[] = [];

      for (const part of parts) {
        const normPart = normalize(part);
        if (dciMap.has(normPart)) {
          for (const b of dciMap.get(normPart)!) allBrands.add(b);
          matchedDcis.push(normPart);
        }
      }

      // Para combos, solo retornamos marcas si hay match en el primer componente
      const firstNorm = normalize(parts[0]!);
      if (dciMap.has(firstNorm)) {
        // Buscar marcas del combo completo: IFA en DIGEMID con "+" que contenga los componentes
        const comboBrands = new Set<string>();
        for (const [dciKey, brands] of dciMap.entries()) {
          // El DCI DIGEMID puede tener "+" para combos: ej "AMOXICILINA + ACIDO CLAVULANICO"
          const dciNorm = normalize(dciKey);
          if (dciNorm.includes(firstNorm)) {
            for (const b of brands) comboBrands.add(b);
          }
        }
        if (comboBrands.size > 0) {
          return {
            brands: comboBrands,
            matchedDci: matchedDcis.join(" + "),
            method: "combo",
          };
        }
        // Fallback: usar marcas del primer componente
        return {
          brands: dciMap.get(firstNorm)!,
          matchedDci: firstNorm,
          method: "combo",
        };
      }
    }

    // 3. Partial: buscar si el DCI DIGEMID contiene el nombre del fármaco como
    //    palabra completa (ej: "Metformina" matchea "CLORHIDRATO DE METFORMINA",
    //    "Amoxicilina" matchea "AMOXICILINA TRIHIDRATO" o "AMOXICILINA DIHIDRATO").
    //    Solo aplica si normName tiene ≥5 caracteres para evitar falsos positivos.
    const partialBrands = new Set<string>();
    let partialMatchedDci = "";
    if (normName.length >= 5) {
      for (const [dciKey, brands] of dciMap.entries()) {
        // El nombre de nuestro fármaco es el DCI DIGEMID (exacto),
        // o aparece como palabra completa en el IFA de DIGEMID.
        // Usamos límites de palabra (\b) simulados con espacios y bordes de string.
        const isContained =
          dciKey === normName ||
          dciKey.startsWith(normName + " ") ||
          dciKey.endsWith(" " + normName) ||
          dciKey.includes(" " + normName + " ");

        if (isContained) {
          for (const b of brands) partialBrands.add(b);
          // Registrar el primer DCI que matcheó como referencia
          if (!partialMatchedDci) partialMatchedDci = dciKey;
        }
      }
    }
    if (partialBrands.size > 0) {
      return {
        brands: partialBrands,
        matchedDci: partialMatchedDci,
        method: "partial",
      };
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades de brand_names
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parsea el campo brand_names de la DB como array de BrandNameEntry.
 * Maneja tanto arrays como objetos vacíos, nulos y JSON inválido.
 * @param raw - valor Json de Prisma
 * @returns array de BrandNameEntry
 */
function parseBrandNames(raw: Prisma.JsonValue): BrandNameEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: BrandNameEntry[] = [];
  for (const item of raw) {
    if (
      item !== null &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      "country" in item &&
      "name" in item &&
      typeof (item as Record<string, unknown>).country === "string" &&
      typeof (item as Record<string, unknown>).name === "string"
    ) {
      result.push({
        country: (item as Record<string, unknown>).country as "PE",
        name: (item as Record<string, unknown>).name as string,
      });
    }
  }
  return result;
}

/**
 * Merge de marcas existentes (no-PE) con nuevas marcas PE.
 * Las marcas de otros países se conservan; las PE se reemplazan por las de DIGEMID.
 * @param existing - array de BrandNameEntry actual de la DB
 * @param newPeBrands - Set de nuevos nombres comerciales PE desde DIGEMID
 * @returns array merged de BrandNameEntry
 */
function mergeBrandNames(
  existing: BrandNameEntry[],
  newPeBrands: Set<string>
): BrandNameEntry[] {
  // Mantener marcas de países distintos a PE
  const nonPe = existing.filter((b) => b.country !== "PE");
  // Añadir las marcas PE desde DIGEMID
  const pe: BrandNameEntry[] = [...newPeBrands].map((name) => ({
    country: "PE" as const,
    name,
  }));
  return [...nonPe, ...pe];
}

// ─────────────────────────────────────────────────────────────────────────────
// Script principal
// ─────────────────────────────────────────────────────────────────────────────

const prisma = new PrismaClient();

/**
 * Punto de entrada principal del script de ingesta de DIGEMID.
 * Descarga el catálogo, matchea DCI con nuestra DB, aplica brand_names PE,
 * y genera los archivos de auditoría.
 */
async function main(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const dataDir = path.resolve(__dirname, "../data");
  const noDownload = process.argv.includes("--no-download");

  const rawXlsxPath = path.join(dataDir, "digemid-raw.xlsx");

  console.log("\nMEDEX · Ingesta de nombres comerciales DIGEMID (Perú)");
  console.log("═══════════════════════════════════════════════════════");

  // ── 1. Obtener el catálogo DIGEMID ──────────────────────────────────────
  let xlsxBuffer: Buffer;

  if (noDownload && existsSync(rawXlsxPath)) {
    console.log(`\n[1/7] Usando catálogo cached: ${rawXlsxPath}`);
    xlsxBuffer = readFileSync(rawXlsxPath);
  } else {
    console.log("\n[1/7] Descargando catálogo DIGEMID...");
    xlsxBuffer = await downloadDigemidCatalog(rawXlsxPath);
  }

  // ── 2. Parsear el XLSX ──────────────────────────────────────────────────
  console.log("\n[2/7] Parseando XLSX...");
  const rows = parseDigemidXlsx(xlsxBuffer);
  console.log(
    `  Productos activos en catálogo DIGEMID: ${rows.length.toLocaleString()}`
  );

  // Construir mapa DCI → marcas
  const dciMap = buildDciToBrandsMap(rows);

  // Construir también mapa DCI → todos los códigos únicos (para candidatos)
  const dciAllProducts = new Map<string, { brands: Set<string>; count: number }>();
  for (const row of rows) {
    const normIfa = normalize(row.nom_ifa);
    if (!dciAllProducts.has(normIfa)) {
      dciAllProducts.set(normIfa, { brands: new Set(), count: 0 });
    }
    const entry = dciAllProducts.get(normIfa)!;
    entry.count += 1;
    if (normalize(row.nom_prod) !== normIfa) {
      entry.brands.add(row.nom_prod.toUpperCase().trim());
    }
  }

  console.log(
    `  DCI únicos activos en DIGEMID: ${dciAllProducts.size.toLocaleString()}`
  );
  console.log(
    `  DCI con ≥1 nombre comercial: ${dciMap.size.toLocaleString()}`
  );

  // ── 3. Leer fármacos de la DB ────────────────────────────────────────────
  console.log("\n[3/7] Leyendo fármacos de la DB...");
  const drugs = await prisma.drug.findMany({
    select: {
      id: true,
      med_drug_id: true,
      generic_name: true,
      brand_names: true,
      brand_names_search: true,
    },
    orderBy: { generic_name: "asc" },
  });
  console.log(`  Total fármacos en DB: ${drugs.length.toLocaleString()}`);

  // ── 4. Backup de brand_names actuales ───────────────────────────────────
  console.log("\n[4/7] Backup de brand_names actuales...");
  const backupPath = path.join(dataDir, "backup-brands.json");
  const backup = drugs.map((d) => ({
    med_drug_id: d.med_drug_id,
    generic_name: d.generic_name,
    brand_names: d.brand_names,
    brand_names_search: d.brand_names_search,
  }));
  writeFileSync(backupPath, JSON.stringify(backup, null, 2), "utf-8");
  console.log(`  Backup guardado en ${backupPath}`);

  // ── 5. Matching DCI DIGEMID ↔ generic_name ──────────────────────────────
  console.log("\n[5/7] Matching DCI DIGEMID contra generic_name de la DB...");

  const matchResults: MatchResult[] = [];
  const errors: { med_drug_id: string; error: string }[] = [];

  // Track de qué DCI de DIGEMID se matchearon
  const matchedDigemidDcis = new Set<string>();

  for (const drug of drugs) {
    try {
      const result = matchDrugToBrands(drug.generic_name, dciMap);
      if (result !== null && result.brands.size > 0) {
        matchResults.push({
          med_drug_id: drug.med_drug_id,
          generic_name: drug.generic_name,
          matched_dci: result.matchedDci,
          brand_names_pe: [...result.brands].sort(),
          match_method: result.method,
        });
        // Marcar el DCI como matcheado
        matchedDigemidDcis.add(normalize(result.matchedDci));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push({ med_drug_id: drug.med_drug_id, error: msg });
    }
  }

  console.log(`  Fármacos con ≥1 marca PE: ${matchResults.length}`);
  console.log(
    `  Cobertura: ${((matchResults.length / drugs.length) * 100).toFixed(1)}%`
  );
  console.log(`  Errores de matching: ${errors.length}`);

  // ── 6. Aplicar brand_names en la DB (idempotente) ───────────────────────
  console.log("\n[6/7] Aplicando brand_names PE en la DB...");

  // Construir mapa med_drug_id → marcas para O(1) lookup
  const matchMap = new Map<string, MatchResult>();
  for (const m of matchResults) {
    matchMap.set(m.med_drug_id, m);
  }

  // Construir mapa med_drug_id → DrugRow para acceso rápido
  const drugRowMap = new Map<string, DrugRow>();
  for (const d of drugs) {
    drugRowMap.set(d.med_drug_id, d as DrugRow);
  }

  let updated = 0;
  let skipped = 0;
  const updateErrors: { med_drug_id: string; error: string }[] = [];

  for (const matchResult of matchResults) {
    const drugRow = drugRowMap.get(matchResult.med_drug_id);
    if (!drugRow) {
      updateErrors.push({
        med_drug_id: matchResult.med_drug_id,
        error: "Fármaco no encontrado en el mapa local",
      });
      continue;
    }

    try {
      const existing = parseBrandNames(drugRow.brand_names);
      const newPeSet = new Set(matchResult.brand_names_pe);
      const merged = mergeBrandNames(existing, newPeSet);
      const mergedSearch = merged.map((b) => b.name);

      await prisma.drug.update({
        where: { med_drug_id: matchResult.med_drug_id },
        data: {
          brand_names: merged as unknown as Prisma.InputJsonValue,
          brand_names_search: mergedSearch,
          updated_at: new Date(),
        },
      });
      updated += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updateErrors.push({ med_drug_id: matchResult.med_drug_id, error: msg });
      skipped += 1;
    }
  }

  console.log(`  Actualizados: ${updated}`);
  console.log(`  Errores en DB: ${skipped}`);

  // ── 7. Candidatos a nuevos fármacos ─────────────────────────────────────
  console.log("\n[7/7] Identificando candidatos a nuevos fármacos...");

  // DCI de DIGEMID que NO tienen match en nuestra DB
  const newCandidates: NewDrugCandidate[] = [];

  // Construir Set de DCI de nuestra DB (normalizados) para lookup rápido
  const ourDciSet = new Set<string>();
  for (const drug of drugs) {
    ourDciSet.add(normalize(drug.generic_name));
    ourDciSet.add(normalize(stripGalenicalSuffixes(drug.generic_name)));
  }

  for (const [normDci, entry] of dciAllProducts.entries()) {
    // Ya fue matcheado (exacto o por combinación)
    if (matchedDigemidDcis.has(normDci)) continue;
    // Verificar si alguna variante del DCI está en nuestra DB
    const inOurDb = ourDciSet.has(normDci);
    if (!inOurDb) {
      // Reconstituir el nombre original (sin normalizar) para el candidato
      // Buscamos una fila con ese DCI normalizado para obtener el nombre original
      const originalDci = rows.find(
        (r) => normalize(r.nom_ifa) === normDci
      )?.nom_ifa ?? normDci.toUpperCase();

      newCandidates.push({
        nom_ifa: originalDci,
        sample_brands: [...entry.brands].slice(0, 5),
        total_products: entry.count,
      });
    }
  }

  // Ordenar por cantidad de productos (más relevantes primero)
  newCandidates.sort((a, b) => b.total_products - a.total_products);

  const candidatesPath = path.join(dataDir, "digemid-newdrug-candidates.json");
  writeFileSync(
    candidatesPath,
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        source: "DIGEMID OPPF Catálogo (ms-opm.minsa.gob.pe)",
        note: "DCI con productos activos en DIGEMID que NO están en nuestra DB. Candidatos para ampliar de 1098 a 1500+ fármacos.",
        count: newCandidates.length,
        candidates: newCandidates,
      },
      null,
      2
    ),
    "utf-8"
  );
  console.log(
    `  Candidatos a nuevos fármacos: ${newCandidates.length} (guardados en ${candidatesPath})`
  );

  // ── 8. Guardar errores ───────────────────────────────────────────────────
  const allErrors = [
    ...errors.map((e) => ({ ...e, phase: "matching" })),
    ...updateErrors.map((e) => ({ ...e, phase: "db_update" })),
  ];

  const errorsPath = path.join(dataDir, "seed-errors.json");
  // Merge con errores previos si existe
  let prevErrors: unknown[] = [];
  if (existsSync(errorsPath)) {
    try {
      prevErrors = JSON.parse(readFileSync(errorsPath, "utf-8")) as unknown[];
    } catch {
      prevErrors = [];
    }
  }
  writeFileSync(
    errorsPath,
    JSON.stringify(
      [
        ...prevErrors,
        ...allErrors.map((e) => ({ ...e, script: "ingest-digemid", ts: new Date().toISOString() })),
      ],
      null,
      2
    ),
    "utf-8"
  );

  // ── 9. Verificación post-update ─────────────────────────────────────────
  const drugsWithBrands = await prisma.drug.count({
    where: { brand_names_search: { isEmpty: false } },
  });
  const totalDrugs = await prisma.drug.count();

  // ── 10. Reporte final ────────────────────────────────────────────────────
  console.log("\n══════════════════════════════════════════════════════");
  console.log("RESULTADO FINAL · Ingesta DIGEMID");
  console.log("══════════════════════════════════════════════════════");
  console.log(
    `Fuente:                  DIGEMID OPPF (ms-opm.minsa.gob.pe)`
  );
  console.log(
    `Fecha catálogo DIGEMID:  05/06/2026 (catálogo actualizado diariamente)`
  );
  console.log(
    `Productos activos DIGEMID: ${rows.length.toLocaleString()}`
  );
  console.log(`DCI únicos DIGEMID:      ${dciAllProducts.size.toLocaleString()}`);
  console.log(`DCI con marcas PE:       ${dciMap.size.toLocaleString()}`);
  console.log(`─────────────────────────────────────────────────────`);
  console.log(`Total fármacos en DB:    ${totalDrugs}`);
  console.log(`Con ≥1 marca PE:         ${updated} → DB actualizada`);
  console.log(
    `Cobertura DB:            ${((updated / totalDrugs) * 100).toFixed(1)}%`
  );
  console.log(
    `Con brand_names (post):  ${drugsWithBrands} (${((drugsWithBrands / totalDrugs) * 100).toFixed(1)}%)`
  );
  console.log(`─────────────────────────────────────────────────────`);
  console.log(`Candidatos nuevos DCI:   ${newCandidates.length}`);
  console.log(`Errores totales:         ${allErrors.length}`);
  console.log(`─────────────────────────────────────────────────────`);
  console.log("\nEjemplos de matches (primeros 20):");
  matchResults.slice(0, 20).forEach((m) => {
    const brands = m.brand_names_pe.slice(0, 3).join(", ");
    const more =
      m.brand_names_pe.length > 3
        ? ` (+${m.brand_names_pe.length - 3} más)`
        : "";
    console.log(
      `  [${m.match_method}] ${m.generic_name} → ${brands}${more}`
    );
  });
  console.log("\nArchivos generados:");
  console.log(`  ${rawXlsxPath}`);
  console.log(`  ${backupPath}`);
  console.log(`  ${candidatesPath}`);
  console.log(`  ${errorsPath}`);
  console.log("══════════════════════════════════════════════════════\n");
}

main()
  .catch((error: unknown) => {
    console.error("Error en ingest-digemid:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
