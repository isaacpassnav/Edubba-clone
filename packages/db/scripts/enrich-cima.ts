/**
 * Pasada de ENRIQUECIMIENTO ES de la semilla de fármacos vía CIMA (AEMPS España).
 *
 * Toma `packages/db/data/drugs.seed.json` (los ~100 fármacos ya ingestados desde
 * RxNorm/OpenFDA por `fetch-drugs.ts`, con el texto libre en INGLÉS) y, para cada
 * fármaco, intenta reemplazar campos por su equivalente en ESPAÑOL tomado de la
 * Ficha Técnica (FT) de CIMA:
 *
 *   - 4.1 Indicaciones terapéuticas         → `indications`        (string[] en ES)
 *   - 4.2 Posología y forma de administración → `posology`         (string en ES)
 *   - 4.3 Contraindicaciones                → `contraindications`  (string[] en ES)
 *   - 4.5 Interacción con otros medicamentos → `interactions_text` (string en ES)
 *   - 4.6 Fertilidad, embarazo y lactancia  → `lactation_safety`   (string en ES)
 *   - 4.8 Reacciones adversas               → `adverse_effects`    (AdverseEffect[] en ES)
 *   - 5.1 Propiedades farmacodinámicas      → `mechanism`          (string en ES, ~600 chars)
 *
 * El resto de campos del seed queda INTACTO. Si un fármaco no está en CIMA (sin
 * resultados o sin FT), se DEJA tal cual (texto inglés de OpenFDA) — nunca se
 * borra. Se añade el flag de trazabilidad `source_es_cima_nregistro` cuando hubo
 * enriquecimiento (el seed JSON es nuestro formato, así que lo extendemos).
 *
 * Idempotente: re-correr produce el MISMO output (orden estable del seed,
 * selección determinista del medicamento CIMA por nregistro mínimo).
 *
 * API CIMA (REST pública, sin key):
 *   1) Buscar por principio activo (usa `generic_name`, ya en español):
 *        GET /cima/rest/medicamentos?nombre={generic_name}
 *      → { totalFilas, resultados: [{ nregistro, nombre, docs:[{tipo}] }] }
 *      Elegimos un mono-fármaco (nombre empieza por el principio activo, sin "/")
 *      que tenga FT (doc tipo:1), con nregistro mínimo para determinismo.
 *   2) Secciones de la FT (HTML en `contenido`):
 *        GET /cima/rest/docSegmentado/contenido/1?nregistro={nregistro}&seccion=4.1|4.2|4.3|4.5|4.6|4.8|5.1
 *
 * Uso:  pnpm --filter @medex/db enrich:cima
 *       (el entorno requiere NODE_OPTIONS=--use-system-ca por el proxy TLS local;
 *        lo ejecuta el arquitecto — este script NO lanza shell.)
 *
 * --------------------------------------------------------------------------
 * REUTILIZACIÓN DE `fetch-drugs.ts`:
 *   Los helpers de limpieza (`stripSectionHeader`, `cleanLabelText`, `truncate`,
 *   `extractTextList`) y el patrón fetch/retry/throttle de `fetch-drugs.ts` NO
 *   están EXPORTADOS por ese módulo (son funciones locales y `fetch-drugs.ts`
 *   ejecuta `main()` al importarse). Para no modificar `fetch-drugs.ts` ni lanzar
 *   su pipeline como efecto secundario, REPLICAMOS aquí, de forma mínima y con la
 *   misma lógica, los helpers necesarios:
 *     - `delay`, `isRecord`, `fetchJson` (retry/backoff/timeout idéntico patrón),
 *       `isNotFound`, `stripSectionHeader`, `cleanLabelText`, `truncate`.
 *   La FUENTE aquí es HTML (CIMA) en lugar de texto plano (OpenFDA), así que se
 *   añade un `htmlToText` específico antes de aplicar los helpers compartidos.
 * --------------------------------------------------------------------------
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { AdverseEffect, AdverseEffectClass, Drug } from "@medex/types";

// --- Configuración -----------------------------------------------------------

/** Base de la API REST de CIMA (AEMPS). Sin key. */
const CIMA_BASE = "https://cima.aemps.es/cima/rest";

/** Endpoint de búsqueda de medicamentos por nombre/principio activo. */
const CIMA_MEDICAMENTOS_URL = `${CIMA_BASE}/medicamentos`;

/** Endpoint de contenido segmentado de la Ficha Técnica (tipo doc = 1). */
const CIMA_SECCION_URL = `${CIMA_BASE}/docSegmentado/contenido/1`;

/** Secciones FT que mapeamos. */
const SECCION_INDICACIONES = "4.1";
const SECCION_POSOLOGIA = "4.2";
const SECCION_CONTRAINDICACIONES = "4.3";
const SECCION_INTERACCIONES = "4.5";
const SECCION_EMBARAZO_LACTANCIA = "4.6";
const SECCION_REACCIONES = "4.8";
const SECCION_FARMACODINAMICA = "5.1";

/** Longitud máxima (chars) a la que recortamos cada fragmento de texto. */
const MAX_TEXT_LEN = 600;

/** Delay entre requests (ms) para respetar el rate limit de CIMA (~300ms). */
const REQUEST_DELAY_MS = 300;

/** Máximo de intentos por request ante 429/5xx/errores de red. */
const MAX_RETRIES = 3;

/** Backoff base (ms); crece exponencialmente por intento. */
const BACKOFF_BASE_MS = 800;

/** Timeout por request (ms). */
const REQUEST_TIMEOUT_MS = 15_000;

// --- Shapes de la API CIMA (narrowing sobre `unknown`, sin `any`) ------------

/** Un documento asociado a un medicamento (FT = tipo 1, prospecto = tipo 2). */
interface CimaDoc {
  tipo?: number;
  url?: string;
  urlHtml?: string;
  secc?: boolean;
}

/** Un resultado de la búsqueda `/medicamentos`. */
interface CimaMedicamento {
  nregistro?: string;
  nombre?: string;
  /** Principio(s) activo(s) en texto (p.ej. "SALBUTAMOL"); útil para matching. */
  practiv1?: string;
  labtitular?: string;
  docs?: CimaDoc[];
}

/** Respuesta de `GET /medicamentos?nombre=...`. */
interface CimaMedicamentosResponse {
  totalFilas?: number;
  resultados?: CimaMedicamento[];
}

/** Una sección de la FT devuelta por `/docSegmentado/contenido/1`. */
interface CimaSeccion {
  seccion?: string;
  titulo?: string;
  contenido?: string;
}

/** Registro de un fallo individual, persistido en cima-errors.json. */
interface CimaError {
  /** Nombre genérico (español) del fármaco que se procesaba. */
  drug: string;
  /** Etapa donde ocurrió el fallo. */
  stage:
    | "buscar"
    | "seccion-4.1"
    | "seccion-4.2"
    | "seccion-4.3"
    | "seccion-4.5"
    | "seccion-4.6"
    | "seccion-4.8"
    | "seccion-5.1";
  /** Motivo legible del fallo. */
  reason: string;
}

/**
 * Forma del seed JSON. Es NUESTRO formato (no el contrato `Drug` puro), igual que
 * en `fetch-drugs.ts`: extiende `Drug` con metadatos de trazabilidad de ingesta.
 * Aquí añadimos además `source_es_cima_nregistro` cuando el texto libre fue
 * enriquecido desde una FT de CIMA. Todos los extra son opcionales para tolerar
 * seeds previos que no los tengan.
 */
interface SeedDrug extends Drug {
  /** Nombre genérico en inglés de la fuente (RxNorm/OpenFDA). */
  source_name_en?: string;
  /** true si el label OpenFDA elegido era combinado (dato potencialmente sucio). */
  source_label_is_combo?: boolean;
  /** nregistro de la FT de CIMA usada para el texto ES; ausente si no enriquecido. */
  source_es_cima_nregistro?: string;
}

// --- Utilidades genéricas (replicadas de fetch-drugs.ts, ver nota de cabecera) -

/**
 * Espera el número de milisegundos indicado.
 * @param ms milisegundos a esperar
 */
function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Type guard: comprueba que un valor sea un objeto plano (no null, no array).
 * @param value valor a inspeccionar
 * @returns true si es un Record indexable por string
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Realiza un fetch JSON con timeout, retry y backoff exponencial.
 *
 * Reintenta ante respuestas 429/5xx y errores de red/timeout (máx MAX_RETRIES).
 * Devuelve un sentinel `{ __notFound: true }` ante 404 (sin resultados). Lanza un
 * Error explícito si se agotan los intentos o ante 4xx no recuperables.
 *
 * @param url URL absoluta a consultar
 * @returns el cuerpo parseado como `unknown` (a validar por el caller)
 * @throws Error si la respuesta no es recuperable o se agotan los reintentos
 */
async function fetchJson(url: string): Promise<unknown> {
  let lastError = "desconocido";

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });

      // 404 = "sin resultados"; no es recuperable por retry → ausencia de datos.
      if (response.status === 404) {
        return { __notFound: true };
      }

      // 429 o 5xx → recuperable con backoff.
      if (response.status === 429 || response.status >= 500) {
        lastError = `HTTP ${response.status}`;
        throw new Error(lastError);
      }

      // Otros 4xx → fallo no recuperable; abortamos los reintentos.
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} (no recuperable)`);
      }

      const json: unknown = await response.json();
      return json;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);

      // 4xx no recuperable: propagar sin reintentar.
      if (lastError.includes("no recuperable")) {
        throw error instanceof Error ? error : new Error(lastError);
      }

      // Último intento agotado: propagar.
      if (attempt === MAX_RETRIES) {
        throw new Error(`Fallo tras ${MAX_RETRIES} intentos: ${lastError}`);
      }

      // Backoff exponencial antes de reintentar.
      await delay(BACKOFF_BASE_MS * 2 ** (attempt - 1));
    } finally {
      clearTimeout(timer);
    }
  }

  // Inalcanzable, pero satisface el control de flujo del compilador.
  throw new Error(`Fallo inesperado: ${lastError}`);
}

/**
 * Indica si una respuesta corresponde al sentinel de "404 / sin resultados".
 * @param value respuesta cruda de `fetchJson`
 */
function isNotFound(value: unknown): boolean {
  return isRecord(value) && value.__notFound === true;
}

/**
 * Quita el prefijo numérico/encabezado de sección al inicio del texto.
 *
 * Replica `stripSectionHeader` de `fetch-drugs.ts` pero adaptado a CIMA: las
 * secciones FT en español empiezan a veces por su número y título ("4.1
 * Indicaciones terapéuticas"). Eliminamos un posible "N.N Título Con Capitales"
 * o un número de sección suelto, de forma conservadora (sólo si queda texto).
 *
 * @param text texto ya colapsado en una línea
 * @returns texto sin el encabezado de sección inicial
 */
function stripSectionHeader(text: string): string {
  // 1) "4.1 Indicaciones terapéuticas ..." → quitamos número + título.
  const headerRe =
    /^\s*\d+(?:\.\d+)*\s+(?:[A-ZÁÉÍÓÚÑ][\wáéíóúñ'/-]*(?:\s+(?:y|o|de|del|la|las|los|el)\s+|\s+)){1,8}/u;
  const withoutHeader = text.replace(headerRe, "").trim();
  if (withoutHeader.length > 0 && withoutHeader !== text) {
    return withoutHeader;
  }
  // 2) Número de sección suelto al inicio.
  const numOnly = text.replace(/^\s*\d+(?:\.\d+)*\s+/, "").trim();
  return numOnly.length > 0 ? numOnly : text;
}

/**
 * Limpia un fragmento de texto: colapsa espacios y elimina encabezado de sección.
 * Replica `cleanLabelText` de `fetch-drugs.ts`.
 * @param raw texto crudo (ya sin HTML)
 * @returns texto normalizado en una sola línea, sin encabezado
 */
function cleanLabelText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return stripSectionHeader(collapsed);
}

/**
 * Recorta un texto a una longitud máxima sin partir palabras, con elipsis.
 * Replica `truncate` de `fetch-drugs.ts`.
 * @param text texto a recortar
 * @param max longitud máxima en caracteres
 * @returns texto recortado
 */
function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const slice = text.slice(0, max);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/**
 * Normaliza un texto para comparaciones laxas: minúsculas, sin acentos
 * (diacríticos NFD) y espacios colapsados. Permite emparejar "Ácido Fólico" con
 * "acido folico" o "SALBUTAMOL" con "salbutamol" en el matching CIMA.
 * @param text texto a normalizar
 * @returns texto en minúsculas, sin acentos, con espacios colapsados
 */
function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// --- Limpieza específica de HTML (CIMA) --------------------------------------

/** Mapa mínimo de entidades HTML nombradas que aparecen en las FT. */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  deg: "°",
  micro: "µ",
  ge: "≥",
  le: "≤",
};

/**
 * Decodifica entidades HTML (numéricas decimales/hex y un set nombrado mínimo).
 * @param text texto con posibles entidades
 * @returns texto con las entidades resueltas
 */
function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name: string) => NAMED_ENTITIES[name] ?? m);
}

/**
 * Convierte el HTML de una sección FT de CIMA a texto plano, PRESERVANDO la
 * estructura de bloques: cierres de `</p>`, `</li>`, `</div>`, `<br>` y `</tr>`
 * se traducen a saltos de línea para poder trocear luego en ítems. El resto de
 * etiquetas se elimina y se decodifican las entidades.
 *
 * @param html contenido HTML crudo de la sección
 * @returns texto plano con saltos de línea como separadores de bloque
 */
function htmlToText(html: string): string {
  const withBreaks = html
    // Saltos explícitos.
    .replace(/<br\s*\/?>/gi, "\n")
    // Cierres de bloque → salto de línea (delimitan ítems lógicos).
    .replace(/<\/(p|li|div|tr|h[1-6]|td|th)\s*>/gi, "\n")
    // Apertura de lista/párrafo también marca frontera.
    .replace(/<(p|li|div|tr|h[1-6])\b[^>]*>/gi, "\n");
  // Quitamos el resto de etiquetas.
  const noTags = withBreaks.replace(/<[^>]+>/g, " ");
  return decodeEntities(noTags);
}

/**
 * Trocea texto-de-bloque (ya sin HTML, con saltos de línea por bloque) en ítems:
 * separa por saltos de línea y viñetas, limpia cada uno y recorta. Descarta
 * fragmentos triviales (< 4 chars). Análogo a `extractTextList` de
 * `fetch-drugs.ts` (modo splitItems) pero partiendo de los saltos que insertó
 * `htmlToText` en vez de detectar viñetas en texto plano.
 *
 * @param blockText texto con saltos de línea como separadores de bloque
 * @returns lista de ítems limpios, no vacíos y recortados
 */
function splitBlocksToItems(blockText: string): string[] {
  return blockText
    .split(/\n+|(?:^|\s)[•·‣▪◦]\s*/u)
    .map((p) => cleanLabelText(p))
    .filter((p) => p.length > 3)
    .map((p) => truncate(p, MAX_TEXT_LEN));
}

/** Longitud máxima (chars) para campos de texto LIBRE largos (posología, etc.). */
const MAX_FREE_TEXT_LEN = 2000;

/**
 * Aplana una sección (texto-de-bloque con saltos por bloque) en UN solo string
 * limpio: trocea en bloques, limpia cada uno (colapsa espacios, quita encabezado
 * de sección), descarta triviales y los une con " · " como separador de ítems.
 * Finalmente recorta al máximo indicado sin partir palabras.
 *
 * A diferencia de `splitBlocksToItems` (pensado para campos `string[]`), esto
 * produce el `string` único que esperan `posology`, `interactions_text`,
 * `lactation_safety` y `mechanism`.
 *
 * @param blockText texto de la sección sin HTML, con saltos por bloque
 * @param max longitud máxima del string resultante (default MAX_FREE_TEXT_LEN)
 * @returns string limpio en ES, o null si no quedó contenido útil
 */
function joinSectionToText(blockText: string, max = MAX_FREE_TEXT_LEN): string | null {
  const bloques = blockText
    .split(/\n+/u)
    .map((p) => cleanLabelText(p))
    .filter((p) => p.length > 3);
  if (bloques.length === 0) {
    return null;
  }
  return truncate(bloques.join(" · "), max);
}

// --- Clasificación de frecuencia (sección 4.8) -------------------------------

/**
 * Cabeceras de frecuencia de CIMA → clasificación `AdverseEffectClass`.
 * "Muy frecuentes"/"Frecuentes" → common; "Poco frecuentes"/"Raras"/"Muy raras"
 * → rare. "Frecuencia no conocida" se trata como common (default conservador).
 */
const FREQ_HEADERS: ReadonlyArray<{ re: RegExp; cls: AdverseEffectClass }> = [
  // El orden importa: las más específicas ("Muy frecuentes"/"Poco frecuentes")
  // antes que la genérica "Frecuentes".
  { re: /^\s*muy\s+frecuentes\b/i, cls: "common" },
  { re: /^\s*poco\s+frecuentes\b/i, cls: "rare" },
  { re: /^\s*muy\s+raras\b/i, cls: "rare" },
  { re: /^\s*raras\b/i, cls: "rare" },
  { re: /^\s*frecuentes\b/i, cls: "common" },
  { re: /^\s*frecuencia\s+no\s+conocida\b/i, cls: "common" },
];

/**
 * Si un ítem ES una cabecera de frecuencia, devuelve su clasificación y el resto
 * del texto que pueda venir tras los dos puntos en la misma línea; si no, null.
 *
 * Las FT de CIMA suelen poner la cabecera como "Poco frecuentes:" seguida (a
 * veces en la misma línea, a veces aparte) de la lista de reacciones.
 *
 * @param item ítem de texto ya limpio
 * @returns { cls, rest } si es cabecera; null en caso contrario
 */
function matchFrequencyHeader(item: string): { cls: AdverseEffectClass; rest: string } | null {
  for (const { re, cls } of FREQ_HEADERS) {
    if (re.test(item)) {
      // Texto tras la cabecera (y sus dos puntos), si lo hay en la misma línea.
      const rest = item.replace(re, "").replace(/^\s*:?\s*/, "").trim();
      return { cls, rest };
    }
  }
  return null;
}

/**
 * Convierte la sección 4.8 (texto-de-bloque) en una lista de `AdverseEffect`,
 * clasificando por la última cabecera de frecuencia vista. Si no hay cabecera
 * previa, el ítem es `common` (default solicitado).
 *
 * @param blockText texto de la sección 4.8 sin HTML, con saltos por bloque
 * @returns lista de efectos adversos clasificados (ES)
 */
function parseAdverseEffects(blockText: string): AdverseEffect[] {
  const items = splitBlocksToItems(blockText);
  const out: AdverseEffect[] = [];
  let current: AdverseEffectClass = "common"; // default antes de ver cabeceras

  for (const item of items) {
    const header = matchFrequencyHeader(item);
    if (header) {
      current = header.cls;
      // Si la cabecera trae texto en la misma línea, lo guardamos como efecto.
      if (header.rest.length > 3) {
        out.push({ description: truncate(header.rest, MAX_TEXT_LEN), classification: current });
      }
      continue;
    }
    out.push({ description: item, classification: current });
  }

  return out;
}

// --- Integración CIMA --------------------------------------------------------

/**
 * Indica si un medicamento CIMA tiene Ficha Técnica (doc tipo 1).
 * @param med medicamento de la respuesta de búsqueda
 * @returns true si existe un doc con tipo === 1
 */
function hasFichaTecnica(med: CimaMedicamento): boolean {
  return Array.isArray(med.docs) && med.docs.some((d) => d.tipo === 1);
}

/**
 * Indica si un medicamento CIMA es una COMBINACIÓN obvia (varios principios
 * activos). Detecta "/" o " + " en `nombre`, y `practiv1` con separadores
 * típicos de combinación ("/", "+", " y ", ","). Conservador: ante la duda lo
 * trata como mono (no penaliza nombres con guiones de marca, etc.).
 * @param m medicamento CIMA
 * @returns true si parece una combinación de varios principios activos
 */
function esCombinacion(m: CimaMedicamento): boolean {
  const nombre = (m.nombre ?? "").toLowerCase();
  if (nombre.includes("/") || nombre.includes(" + ")) {
    return true;
  }
  const pa = (m.practiv1 ?? "").toLowerCase();
  return pa.includes("/") || pa.includes(" + ") || /\s+y\s+/.test(pa) || pa.includes(",");
}

/**
 * Selecciona un medicamento CIMA REPRESENTATIVO para un principio activo dado,
 * de forma DETERMINISTA (idempotencia) y con matching MEJORADO (esta iteración).
 *
 * Estrategia, en orden de preferencia (siempre exige Ficha Técnica, doc tipo 1):
 *   1. MONO-fármaco cuyo `nombre` o `practiv1` empieza por el principio activo
 *      (comparación SIN acentos, vía `normalizeForMatch`). Es el match ideal.
 *   2. MONO-fármaco que CONTIENE el principio activo en `nombre`/`practiv1` (por
 *      si el nombre comercial antepone otra palabra). Sigue excluyendo combos.
 *   3. RELAJADO: si no hubo ningún mono que empiece/contenga el activo, aceptamos
 *      igual el PRIMER medicamento NO-combinación con FT — "mejor algo en español
 *      que nada" (antes se descartaba y quedaba en inglés).
 *   4. ÚLTIMO recurso: si TODO lo que hay con FT son combinaciones, aceptamos la
 *      combinación (no degradamos salvo que sea la única opción).
 *
 * En cada nivel elegimos el `nregistro` mínimo (lexicográfico) para determinismo.
 *
 * @param resultados lista de medicamentos de la búsqueda
 * @param principioActivo nombre del principio activo (generic_name, español)
 * @returns el medicamento elegido, o null si ninguno tiene FT
 */
function selectMedicamento(
  resultados: CimaMedicamento[],
  principioActivo: string,
): CimaMedicamento | null {
  const goal = normalizeForMatch(principioActivo);

  /** Candidato válido = tiene FT y nregistro. */
  const conFt = resultados.filter(
    (m): m is CimaMedicamento & { nregistro: string } =>
      typeof m.nregistro === "string" && m.nregistro.length > 0 && hasFichaTecnica(m),
  );
  if (conFt.length === 0) {
    return null;
  }

  // Orden determinista por nregistro en todos los pools.
  const byNregistro = (a: CimaMedicamento & { nregistro: string }, b: typeof a): number =>
    a.nregistro.localeCompare(b.nregistro);
  const ftOrdenado = [...conFt].sort(byNregistro);

  /** Texto normalizado (nombre + practiv1) para comparar contra `goal`. */
  const campos = (m: CimaMedicamento): { nombre: string; pa: string } => ({
    nombre: normalizeForMatch(m.nombre ?? ""),
    pa: normalizeForMatch(m.practiv1 ?? ""),
  });

  const noCombo = ftOrdenado.filter((m) => !esCombinacion(m));

  // Nivel 1: mono que EMPIEZA por el activo (nombre o practiv1).
  const empieza = noCombo.find((m) => {
    const { nombre, pa } = campos(m);
    return nombre.startsWith(goal) || pa.startsWith(goal);
  });
  if (empieza) {
    return empieza;
  }

  // Nivel 2: mono que CONTIENE el activo (nombre o practiv1).
  const contiene = noCombo.find((m) => {
    const { nombre, pa } = campos(m);
    return nombre.includes(goal) || pa.includes(goal);
  });
  if (contiene) {
    return contiene;
  }

  // Nivel 3 (RELAJADO): primer no-combinación con FT, aunque no matchee el nombre.
  if (noCombo.length > 0) {
    return noCombo[0] ?? null;
  }

  // Nivel 4 (último recurso): todo eran combinaciones → tomamos la primera.
  return ftOrdenado[0] ?? null;
}

/**
 * Lanza una búsqueda CIMA con un parámetro dado y devuelve los resultados crudos.
 * @param param nombre del query param ("nombre" o "practiv1")
 * @param valor valor a buscar (principio activo)
 * @returns lista de medicamentos (posiblemente vacía)
 * @throws Error si la API falla de forma no recuperable
 */
async function buscarPor(param: "nombre" | "practiv1", valor: string): Promise<CimaMedicamento[]> {
  const url = `${CIMA_MEDICAMENTOS_URL}?${param}=${encodeURIComponent(valor)}`;
  const raw = await fetchJson(url);

  if (isNotFound(raw) || !isRecord(raw)) {
    return [];
  }
  const data = raw as CimaMedicamentosResponse;
  return Array.isArray(data.resultados) ? data.resultados : [];
}

/**
 * Busca en CIMA el medicamento representativo de un principio activo, con
 * matching MEJORADO (esta iteración):
 *   1. Búsqueda por `nombre` (comportamiento original).
 *   2. Si no hay match utilizable, REINTENTA por `practiv1` (principio activo):
 *      a veces el activo no figura al inicio del nombre comercial pero sí indexa
 *      como principio activo. Combinamos ambos conjuntos de resultados (dedup por
 *      nregistro) antes de seleccionar, para maximizar el recall sin perder
 *      determinismo (la selección sigue siendo por nregistro mínimo).
 *
 * NOTA DE MERCADO (algunos NO existen en CIMA por el catálogo español):
 *   - Warfarina: España usa mayoritariamente acenocumarol → es esperable que NO
 *     haya FT de warfarina; quedará en inglés (se reporta).
 *   - Insulinas (Insulina, Glargina, Lispro, Aspart, Detemir): registro especial,
 *     el nombre comercial rara vez empieza por "insulina" → el reintento por
 *     `practiv1` y el nivel relajado ayudan, pero pueden seguir sin FT.
 *   - Salbutamol: SÍ suele estar en CIMA como "Salbutamol ..."; el reintento por
 *     `practiv1` y el matching sin acentos deberían recuperarlo.
 *
 * @param principioActivo generic_name del seed (ya en español)
 * @returns el medicamento elegido (con nregistro y FT), o null si no hay match
 * @throws Error si la API falla de forma no recuperable
 */
async function buscarMedicamento(principioActivo: string): Promise<CimaMedicamento | null> {
  // 1) Por nombre.
  const porNombre = await buscarPor("nombre", principioActivo);
  const elegidoNombre = porNombre.length > 0 ? selectMedicamento(porNombre, principioActivo) : null;
  if (elegidoNombre !== null) {
    return elegidoNombre;
  }

  // 2) Reintento por principio activo (practiv1). Throttle entre ambas búsquedas.
  await delay(REQUEST_DELAY_MS);
  const porActivo = await buscarPor("practiv1", principioActivo);

  // Combinamos resultados de ambas búsquedas, deduplicando por nregistro, para
  // que la selección considere el universo completo de candidatos.
  const combinados: CimaMedicamento[] = [...porNombre];
  const vistos = new Set<string>(
    porNombre.map((m) => m.nregistro ?? "").filter((n) => n.length > 0),
  );
  for (const m of porActivo) {
    const n = m.nregistro ?? "";
    if (n.length > 0 && !vistos.has(n)) {
      vistos.add(n);
      combinados.push(m);
    }
  }
  if (combinados.length === 0) {
    return null;
  }

  return selectMedicamento(combinados, principioActivo);
}

/**
 * Trae el contenido HTML de una sección de la FT y lo convierte a texto-de-bloque.
 * @param nregistro identificador de registro del medicamento en CIMA
 * @param seccion código de sección ("4.1" | "4.3" | "4.8")
 * @returns texto de la sección con saltos por bloque, o null si la sección no existe
 * @throws Error si la API falla de forma no recuperable
 */
async function fetchSeccionTexto(nregistro: string, seccion: string): Promise<string | null> {
  const url = `${CIMA_SECCION_URL}?nregistro=${encodeURIComponent(
    nregistro,
  )}&seccion=${encodeURIComponent(seccion)}`;
  const raw = await fetchJson(url);

  if (isNotFound(raw) || !Array.isArray(raw)) {
    return null;
  }

  // La respuesta es un array de secciones; concatenamos el `contenido` de las que
  // coincidan con la sección pedida (normalmente una sola).
  const partes: string[] = [];
  for (const item of raw) {
    if (isRecord(item)) {
      const sec = item as CimaSeccion;
      if (typeof sec.contenido === "string" && sec.contenido.length > 0) {
        partes.push(htmlToText(sec.contenido));
      }
    }
  }

  if (partes.length === 0) {
    return null;
  }
  return partes.join("\n");
}

// --- Procesamiento por fármaco ----------------------------------------------

/** Resultado de enriquecer un fármaco. */
interface EnrichResult {
  /** El fármaco (mutado in-place si hubo enriquecimiento). */
  drug: SeedDrug;
  /** true si se reemplazó al menos un campo con texto ES de CIMA. */
  enriched: boolean;
  /** nregistro usado, si hubo enriquecimiento. */
  nregistro: string | null;
}

/**
 * Enriquece un fármaco del seed con texto ES de CIMA.
 *
 * Idempotente y conservador: si CIMA no tiene el fármaco (sin resultados o sin
 * FT), devuelve el drug intacto (`enriched=false`). Sólo reemplaza un campo si la
 * sección correspondiente devolvió ítems no vacíos; si una sección concreta
 * falla, se registra el error y se conserva el campo inglés original.
 *
 * @param drug fármaco del seed (con generic_name en español)
 * @param errors acumulador de errores (se muta)
 * @returns el resultado del enriquecimiento
 */
async function enrichDrug(drug: SeedDrug, errors: CimaError[]): Promise<EnrichResult> {
  const principioActivo = drug.generic_name;

  // 1) Buscar el medicamento representativo en CIMA.
  let med: CimaMedicamento | null = null;
  try {
    med = await buscarMedicamento(principioActivo);
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "buscar",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  const nregistro = med?.nregistro;
  if (typeof nregistro !== "string" || nregistro.length === 0) {
    // No está en CIMA / sin FT → dejamos el inglés intacto.
    return { drug, enriched: false, nregistro: null };
  }

  let enriched = false;

  // 2) Sección 4.1 → indications.
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_INDICACIONES);
    if (texto !== null) {
      const items = splitBlocksToItems(texto);
      if (items.length > 0) {
        drug.indications = items;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-4.1",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  // 3) Sección 4.2 → posology (string libre en ES).
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_POSOLOGIA);
    if (texto !== null) {
      const posologia = joinSectionToText(texto);
      if (posologia !== null) {
        drug.posology = posologia;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-4.2",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  // 4) Sección 4.3 → contraindications.
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_CONTRAINDICACIONES);
    if (texto !== null) {
      const items = splitBlocksToItems(texto);
      if (items.length > 0) {
        drug.contraindications = items;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-4.3",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  // 5) Sección 4.5 → interactions_text (string libre en ES).
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_INTERACCIONES);
    if (texto !== null) {
      const interacciones = joinSectionToText(texto);
      if (interacciones !== null) {
        drug.interactions_text = interacciones;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-4.5",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  // 6) Sección 4.6 (fertilidad, embarazo y lactancia) → lactation_safety (ES completo).
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_EMBARAZO_LACTANCIA);
    if (texto !== null) {
      const lactancia = joinSectionToText(texto);
      if (lactancia !== null) {
        drug.lactation_safety = lactancia;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-4.6",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  // 7) Sección 4.8 → adverse_effects.
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_REACCIONES);
    if (texto !== null) {
      const efectos = parseAdverseEffects(texto);
      if (efectos.length > 0) {
        drug.adverse_effects = efectos;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-4.8",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  // 8) Sección 5.1 (propiedades farmacodinámicas) → mechanism (ES, ~600 chars).
  try {
    const texto = await fetchSeccionTexto(nregistro, SECCION_FARMACODINAMICA);
    if (texto !== null) {
      // Mecanismo de acción: recortado a MAX_TEXT_LEN (~600 chars) por ser un
      // resumen breve, no el texto farmacodinámico completo.
      const mecanismo = joinSectionToText(texto, MAX_TEXT_LEN);
      if (mecanismo !== null) {
        drug.mechanism = mecanismo;
        enriched = true;
      }
    }
  } catch (error) {
    errors.push({
      drug: principioActivo,
      stage: "seccion-5.1",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  await delay(REQUEST_DELAY_MS);

  if (enriched) {
    drug.source_es_cima_nregistro = nregistro;
  }

  return { drug, enriched, nregistro: enriched ? nregistro : null };
}

// --- Persistencia ------------------------------------------------------------

/** Directorio raíz de este paquete (packages/db). */
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(SCRIPT_DIR, "..", "data");
const SEED_PATH = join(DATA_DIR, "drugs.seed.json");
const ERRORS_PATH = join(DATA_DIR, "cima-errors.json");

/**
 * Escribe un objeto como JSON con 2 espacios de indentación y newline final.
 * @param path ruta destino
 * @param value valor serializable
 */
async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

/**
 * Lee y parsea el seed JSON como un array de SeedDrug.
 * @returns la lista de fármacos del seed
 * @throws Error si el archivo no existe o no es un array JSON válido
 */
async function readSeed(): Promise<SeedDrug[]> {
  const text = await readFile(SEED_PATH, "utf-8");
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error(`El seed ${SEED_PATH} no es un array JSON`);
  }
  // Confiamos en la forma del seed (lo generó fetch-drugs.ts); narrowing mínimo.
  return parsed.filter((d): d is SeedDrug => isRecord(d) && typeof d.generic_name === "string");
}

// --- Orquestación ------------------------------------------------------------

/**
 * Punto de entrada de la pasada de enriquecimiento. Lee el seed, enriquece cada
 * fármaco con CIMA (en secuencia, con throttling), preserva el orden original del
 * seed (idempotencia) y reescribe el mismo archivo + el log de errores.
 */
async function main(): Promise<void> {
  const drugs = await readSeed();

  console.log(`MEDEX · enriquecimiento ES (CIMA/AEMPS) — ${drugs.length} fármacos`);
  console.log(
    `Reemplaza indications/posology/contraindications/interactions_text/` +
      `lactation_safety/adverse_effects/mechanism con texto ES\n`,
  );

  const errors: CimaError[] = [];
  let enrichedCount = 0;
  const sinMatch: string[] = [];

  for (const [i, drug] of drugs.entries()) {
    const idx = `${String(i + 1).padStart(3, "0")}/${drugs.length}`;
    try {
      const { enriched, nregistro } = await enrichDrug(drug, errors);
      if (enriched) {
        enrichedCount += 1;
        console.log(`  ✓ [${idx}] ${drug.generic_name.padEnd(22)} → CIMA nreg ${nregistro}`);
      } else {
        sinMatch.push(drug.generic_name);
        console.log(`  ✗ [${idx}] ${drug.generic_name.padEnd(22)} → sin match en CIMA (intacto)`);
      }
    } catch (error) {
      // Fallo inesperado del fármaco: lo registramos y seguimos (queda intacto).
      sinMatch.push(drug.generic_name);
      errors.push({
        drug: drug.generic_name,
        stage: "buscar",
        reason: `inesperado: ${error instanceof Error ? error.message : String(error)}`,
      });
      console.log(`  ✗ [${idx}] ${drug.generic_name.padEnd(22)} → error inesperado (intacto)`);
    }
  }

  // Errores ordenados de forma estable (drug, luego stage).
  errors.sort((a, b) => a.drug.localeCompare(b.drug) || a.stage.localeCompare(b.stage));

  // Reescribimos el MISMO seed (orden original preservado → idempotente).
  await writeJson(SEED_PATH, drugs);
  await writeJson(ERRORS_PATH, errors);

  // Stats finales.
  console.log("\n— Estadísticas —");
  console.log(`  Total fármacos:        ${drugs.length}`);
  console.log(`  Enriquecidos (ES):     ${enrichedCount}`);
  console.log(`  Sin match en CIMA:     ${sinMatch.length}`);
  if (sinMatch.length > 0) {
    console.log(`  → sin match: ${sinMatch.join(", ")}`);
  }
  console.log(`  Errores:               ${errors.length}`);
  console.log(`  Seed JSON:             ${SEED_PATH}`);
  console.log(`  Errores JSON:          ${ERRORS_PATH}`);
}

main().catch((error: unknown) => {
  // Fallo catastrófico (p.ej. no se puede leer/escribir el seed): salida no-cero.
  console.error("\nFallo catastrófico del enriquecimiento:");
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
