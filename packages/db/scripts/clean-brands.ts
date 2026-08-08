/**
 * Limpieza de nombres comerciales (DIGEMID) — MEDEX.
 *
 * La ingesta DIGEMID guardó los nombres con la dosis/forma pegada
 * (p. ej. "BETICO 850", "ALTUXERIN DUO 100/ 1000", "ALICAM 500 MG TABLETAS"),
 * lo que genera muchos duplicados de la misma marca. Este script extrae el
 * **nombre base** de cada marca (quita los tokens finales de dosis y forma
 * farmacéutica), deduplica por fármaco y reescribe `brand_names` /
 * `brand_names_search`.
 *
 * Conservador: solo quita tokens FINALES de dosis (números/unidades/fracciones)
 * y formas farmacéuticas (tableta, jarabe, etc.). Mantiene variantes de marca
 * (FORTE, DUO, XR, KIDS…), que son productos distintos.
 *
 * Idempotente: re-ejecutar sobre nombres ya limpios no los cambia.
 * Backup previo en `data/backup-brands.json` (generado por la ingesta).
 *
 * Uso: `cd packages/db && NODE_OPTIONS=--use-system-ca npx tsx scripts/clean-brands.ts`
 */

import { PrismaClient, type Prisma } from "@prisma/client";

const prisma = new PrismaClient();

/** Unidades de dosis que aparecen como token final (con o sin número). */
const UNIT_RE =
  /^(mg|ml|g|mcg|ug|ui|u|cc|l|meq|mmol|%|mg\/ml|mg\/g|ui\/ml)$/i;

/** Formas farmacéuticas a quitar del final del nombre. */
const FORM_WORDS = new Set<string>([
  "tableta", "tabletas", "comprimido", "comprimidos", "capsula", "capsulas",
  "cápsula", "cápsulas", "jarabe", "suspension", "suspensión", "solucion",
  "solución", "crema", "gel", "ungüento", "unguento", "pomada", "gotas",
  "ampolla", "ampollas", "inyectable", "polvo", "granulado", "parche",
  "parches", "ovulo", "ovulos", "óvulo", "óvulos", "supositorio",
  "supositorios", "spray", "aerosol", "locion", "loción", "emulsion",
  "emulsión", "colirio", "oftalmica", "oftálmica", "oftalmico", "oftálmico",
  "oral", "fco", "frasco", "vial", "sobre", "sobres", "recubierto",
  "recubiertos", "recubierta", "recubiertas", "masticable", "masticables",
  "efervescente", "efervescentes", "liberacion", "liberación", "prolongada",
]);

/**
 * Indica si un token final corresponde a dosis o forma (debe quitarse).
 *
 * @param token token en minúsculas a evaluar
 * @returns `true` si es un token de dosis/forma quitable
 */
function isStrippable(token: string): boolean {
  const t = token.toLowerCase();
  // Número puro o fracción (850, 100/1000, 100/, 0.5).
  if (/^[\d.,/]+$/.test(t)) return true;
  // Número pegado a unidad (500mg, 5%, 10mg/ml).
  if (/^[\d.,/]+(mg|ml|g|mcg|ug|ui|u|cc|%|mg\/ml|mg\/g)$/i.test(t)) return true;
  if (UNIT_RE.test(t)) return true;
  if (FORM_WORDS.has(t)) return true;
  return false;
}

/**
 * Convierte una cadena a Title Case simple (primera letra de cada palabra),
 * para una presentación más legible que el UPPERCASE crudo de DIGEMID.
 *
 * @param s cadena en mayúsculas
 * @returns la cadena en Title Case
 */
function titleCase(s: string): string {
  // Se usa charAt(0).toUpperCase() (Unicode-aware) en vez de \b, que en JS no
  // trata ñ/acentos como letra de palabra y rompía "migraña" -> "MigrañA".
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/**
 * Extrae el nombre base de una marca quitando los tokens finales de dosis/forma.
 *
 * @param raw nombre comercial crudo (DIGEMID)
 * @returns el nombre base en Title Case, o el original si quedara vacío
 */
function baseName(raw: string): string {
  // Quita símbolos de marca (®, ™, ©) para que "Anaflex®" y "Anaflex" deduppen.
  const tokens = raw.replace(/[®™©]/g, "").trim().split(/\s+/);
  // `noUncheckedIndexedAccess`: el acceso por índice es `string | undefined`,
  // por eso se extrae `last` y se valida antes de pasarlo a isStrippable.
  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1];
    if (last === undefined || !isStrippable(last)) break;
    tokens.pop();
  }
  const cleaned = tokens.join(" ").trim();
  return titleCase(cleaned.length > 0 ? cleaned : raw.trim());
}

/**
 * Limpia y deduplica una lista de marcas crudas.
 *
 * @param names nombres comerciales crudos
 * @returns nombres base únicos, ordenados alfabéticamente
 */
function cleanBrandList(names: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const n of names) {
    const base = baseName(n);
    const key = base.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, base);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "es"));
}

/**
 * Punto de entrada: recorre los fármacos con marcas, las limpia y reescribe.
 */
async function main(): Promise<void> {
  const drugs = await prisma.drug.findMany({
    where: { NOT: { brand_names_search: { isEmpty: true } } },
    select: { id: true, generic_name: true, brand_names_search: true },
  });

  let updated = 0;
  let rawTotal = 0;
  let cleanTotal = 0;

  for (const d of drugs) {
    const clean = cleanBrandList(d.brand_names_search);
    rawTotal += d.brand_names_search.length;
    cleanTotal += clean.length;

    const brandNamesJson: Prisma.InputJsonValue = clean.map((name) => ({
      country: "PE",
      name,
    }));

    await prisma.drug.update({
      where: { id: d.id },
      data: {
        brand_names: brandNamesJson,
        brand_names_search: clean,
      },
    });
    updated++;
  }

  // eslint-disable-next-line no-console
  console.log(
    `Limpiados ${updated} fármacos. Marcas: ${rawTotal} crudas -> ${cleanTotal} únicas ` +
      `(${rawTotal > 0 ? Math.round((1 - cleanTotal / rawTotal) * 100) : 0}% reducción).`,
  );
}

main()
  .catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.error("Fallo en clean-brands:", err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
