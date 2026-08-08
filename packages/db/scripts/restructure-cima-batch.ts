/**
 * restructure-cima-batch.ts
 *
 * CURACIÓN ESTRUCTURADA por tandas (modelo CIMA, migración 0016). Para cada
 * fármaco de la tanda: lo empareja con su Ficha Técnica en CIMA (AEMPS) y
 * PARSEA EL HTML COMPLETO de las secciones — SIN los topes de enrich-cima — a la
 * estructura nativa:
 *   - 4.8 → adverse_effect_groups (tabla SOC × frecuencia × efecto; o párrafos).
 *   - 4.2 → posology_sections (por población).
 *   - 4.6 → pregnancy + lactation (separados).
 *   - 5.1 → mechanism (texto completo).
 *   - 4.5 → interactions_text (texto completo).
 *
 * Escribe DIRECTO a los campos estructurados del Drug (decisión: directo a Drug +
 * revisión posterior). NO toca los campos planos legacy. Idempotente por fármaco.
 *
 * Uso:
 *   NODE_OPTIONS=--use-system-ca tsx scripts/restructure-cima-batch.ts [--limit N] [--dry] [--name "Ibuprofeno"]
 *     --limit N   tamaño de la tanda (default 12). Filtra por is_essential_who=true.
 *     --dry       parsea e imprime, NO escribe en BD.
 *     --name X    procesa solo ese fármaco (prueba puntual; ignora el filtro OMS).
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient, Prisma } from "@prisma/client";
import type {
  AdverseEffectFrequency,
  AdverseEffectGroup,
  PosologySection,
} from "@medex/types";

// ── Constantes CIMA ───────────────────────────────────────────────────────────
const CIMA_BASE = "https://cima.aemps.es/cima/rest";
const CIMA_MEDS = `${CIMA_BASE}/medicamentos`;
const CIMA_SECCION = `${CIMA_BASE}/docSegmentado/contenido/1`;
const REQUEST_TIMEOUT_MS = 20_000;
const REQUEST_DELAY_MS = 350;
const MAX_RETRIES = 3;

// ── HTTP (replicado de enrich-cima) ──────────────────────────────────────────
function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
async function fetchJson(url: string): Promise<unknown> {
  let last = "desconocido";
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      if (res.status === 404) return { __notFound: true };
      if (res.status === 429 || res.status >= 500) { last = `HTTP ${res.status}`; throw new Error(last); }
      if (!res.ok) throw new Error(`HTTP ${res.status} (no recuperable)`);
      return await res.json();
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
      if (last.includes("no recuperable")) throw e instanceof Error ? e : new Error(last);
      if (attempt === MAX_RETRIES) throw new Error(`Fallo tras ${MAX_RETRIES} intentos: ${last}`);
      await delay(500 * 2 ** (attempt - 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Fallo inesperado: ${last}`);
}
function isNotFound(v: unknown): boolean {
  return isRecord(v) && v.__notFound === true;
}
function normalizeForMatch(t: string): string {
  return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}

// ── Decodificación / limpieza de HTML ────────────────────────────────────────
const NAMED: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–",
  mdash: "—", hellip: "…", laquo: "«", raquo: "»", deg: "°", micro: "µ", ge: "≥", le: "≤",
};
function decodeEntities(t: string): string {
  return t
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number.parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, n: string) => NAMED[n] ?? m);
}
/** Quita TODAS las etiquetas y normaliza espacios (texto de una celda/bloque). */
function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
/** Convierte HTML a texto preservando saltos por bloque (p/li/br/tr/td). */
function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|tr|h[1-6]|td|th)\s*>/gi, "\n")
    .replace(/<(p|li|div|tr|h[1-6])\b[^>]*>/gi, "\n");
  return decodeEntities(withBreaks.replace(/<[^>]+>/g, " "))
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0)
    .join("\n");
}

// ── Matching CIMA (replicado de enrich-cima) ─────────────────────────────────
interface CimaMed { nregistro?: string; nombre?: string; practiv1?: string; docs?: { tipo: number }[]; }
function hasFt(m: CimaMed): boolean {
  return Array.isArray(m.docs) && m.docs.some((d) => d.tipo === 1);
}
function esCombo(m: CimaMed): boolean {
  const n = (m.nombre ?? "").toLowerCase();
  if (n.includes("/") || n.includes(" + ")) return true;
  const pa = (m.practiv1 ?? "").toLowerCase();
  return pa.includes("/") || pa.includes(" + ") || /\s+y\s+/.test(pa) || pa.includes(",");
}
async function buscarPor(param: "nombre" | "practiv1", valor: string): Promise<CimaMed[]> {
  const raw = await fetchJson(`${CIMA_MEDS}?${param}=${encodeURIComponent(valor)}`);
  if (isNotFound(raw) || !isRecord(raw)) return [];
  const r = (raw as { resultados?: CimaMed[] }).resultados;
  return Array.isArray(r) ? r : [];
}
/**
 * Devuelve hasta `max` nregistros candidatos ordenados por calidad de match,
 * combinando búsqueda por nombre y por principio activo. Permite que el batch
 * PREFIERA la ficha cuyo 4.8 trae tabla (mejor estructura).
 */
async function buscarCandidatos(activo: string, max = 4): Promise<string[]> {
  const goal = normalizeForMatch(activo);
  const porNombre = await buscarPor("nombre", activo);
  await delay(REQUEST_DELAY_MS);
  const porActivo = await buscarPor("practiv1", activo);
  const all = [...porNombre, ...porActivo].filter(
    (m): m is CimaMed & { nregistro: string } =>
      typeof m.nregistro === "string" && m.nregistro.length > 0 && hasFt(m),
  );
  const score = (m: CimaMed): number => {
    const n = normalizeForMatch(m.nombre ?? "");
    const pa = normalizeForMatch(m.practiv1 ?? "");
    const combo = esCombo(m) ? 1 : 0;
    if (n.startsWith(goal) || pa.startsWith(goal)) return combo;
    if (n.includes(goal) || pa.includes(goal)) return 2 + combo;
    return 4 + combo;
  };
  const ordered = [...all].sort((a, b) => score(a) - score(b) || a.nregistro.localeCompare(b.nregistro));
  return [...new Set(ordered.map((m) => m.nregistro))].slice(0, max);
}
/** Trae el HTML CRUDO de una sección FT (o null si no existe). */
async function fetchSeccionHtml(nregistro: string, seccion: string): Promise<string | null> {
  const url = `${CIMA_SECCION}?nregistro=${encodeURIComponent(nregistro)}&seccion=${encodeURIComponent(seccion)}`;
  const raw = await fetchJson(url);
  if (isNotFound(raw)) return null;
  // La respuesta es un objeto indexado {"0": {seccion, contenido}}.
  const obj = raw as Record<string, { contenido?: string }>;
  const partes = Object.values(obj)
    .map((s) => (typeof s?.contenido === "string" ? s.contenido : ""))
    .filter((s) => s.length > 0);
  return partes.length > 0 ? partes.join("\n") : null;
}

// ── Parser 4.8: efectos adversos por sistema/órgano × frecuencia ─────────────
/** Mapa de cabecera de frecuencia (ES) → frecuencia del modelo. */
const FREQ_MAP: ReadonlyArray<{ re: RegExp; freq: AdverseEffectFrequency }> = [
  // Se admiten ambos géneros: "frecuentes"/"raros"/"raras" (CIMA varía según FT).
  { re: /^muy\s+frecuentes?/i, freq: "muy_frecuente" },
  { re: /^poco\s+frecuentes?/i, freq: "poco_frecuente" },
  { re: /^muy\s+rar[oa]s?/i, freq: "muy_rara" },
  { re: /^frecuentes?/i, freq: "frecuente" },
  { re: /^rar[oa]s?/i, freq: "rara" },
  { re: /^frecuencia\s+no\s+conocida|^no\s+conocida|^desconocida/i, freq: "desconocida" },
];

/** Texto boilerplate de 4.8 a descartar (no es un efecto adverso). */
const AE_BOILERPLATE_RE =
  /notificaci[oó]n de sospechas|es importante notificar|sistema espa[ñn]ol de farmacovigilancia|notificaram|se presentan? (por|seg[uú]n) (clase|la convención)|clasificación siguiente/i;
function matchFreq(text: string): AdverseEffectFrequency | null {
  const t = text.trim();
  for (const { re, freq } of FREQ_MAP) if (re.test(t)) return freq;
  return null;
}
/** ¿La celda/línea es una cabecera de Clase de Órgano y Sistema (SOC)? */
function isSOC(text: string): boolean {
  const t = normalizeForMatch(text);
  if (t.length < 5 || t.length > 90) return false;
  return (
    t.startsWith("trastornos ") ||
    /^(infecciones e infestaciones|exploraciones complementarias|neoplasias|lesiones (traumaticas|e intoxicaciones)|circunstancias sociales|procedimientos (medicos|quirurgicos|terapeuticos)|problemas de productos|embarazo, puerperio)/.test(t)
  );
}
/** Palabras clave que marcan un efecto como GRAVE (heurística conservadora). */
const SERIOUS_RE =
  /anafila|stevens-?johnson|necr[oó]lisis|epid[eé]rmica t[oó]xica|hemorrag|perforaci[oó]n|insuficiencia (hep[aá]tica|renal|card[ií]aca)|agranulocitosis|pancitopenia|anemia apl[aá]sica|meningitis|infarto|ictus|\bshock\b|angioedema|broncoespasmo|mortal|\bgrave|dress|sepsis|convuls|s[ií]ndrome de kounis|pancreatitis|lupus/i;
function deriveSerious(text: string): boolean {
  return SERIOUS_RE.test(text);
}
/** Divide el HTML de una celda en efectos individuales (por <br>/<p>/<li>). */
function splitCellEffects(cellHtml: string): string[] {
  return cellHtml
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div)\s*>/gi, "\n")
    .split("\n")
    .map((s) => stripTags(s))
    .filter((s) => s.length > 2);
}

/**
 * Parsea la sección 4.8 a grupos por sistema/órgano. Estrategia tabla-primero
 * (Clase de órgano y sistema | Frecuencia | Efecto adverso); si no hay tabla,
 * usa los párrafos con cabecera de sistema (em+u) y de frecuencia.
 */
function parseAdverseGroups(html: string): AdverseEffectGroup[] {
  const groups = new Map<string, AdverseEffectGroup>();
  const cleanSystem = (s: string): string => s.replace(/\s*:\s*$/, "").replace(/\s+/g, " ").trim();
  const push = (system: string, desc: string, freq: AdverseEffectFrequency): void => {
    const key = cleanSystem(system);
    if (key.length === 0) return;
    if (!groups.has(key)) groups.set(key, { system: key, effects: [] });
    for (const d of splitCellEffects(desc)) {
      if (AE_BOILERPLATE_RE.test(d)) continue; // descarta boilerplate de farmacovigilancia
      // Quita un marcador de frecuencia inline al inicio ("Raros: ...") ya consumido.
      const clean = d.replace(/^(muy\s+)?(frecuentes?|poco\s+frecuentes?|rar[oa]s?|muy\s+rar[oa]s?|frecuencia\s+no\s+conocida)\s*:\s*/i, "").trim();
      if (clean.length < 3) continue;
      groups.get(key)?.effects.push({ description: clean, frequency: freq, serious: deriveSerious(clean) });
    }
  };

  if (/<table/i.test(html)) {
    // Recorre las celdas en orden y mantiene SOC + frecuencia "actuales".
    const cells = [...html.matchAll(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2] ?? "");
    let curSystem: string | null = null;
    let curFreq: AdverseEffectFrequency = "desconocida";
    for (const cellHtml of cells) {
      const text = stripTags(cellHtml);
      if (text.length === 0) continue;
      if (/^(clase de [oó]rgano|frecuencia|efecto[s]? adverso)/i.test(text)) continue; // cabeceras de tabla
      if (isSOC(text)) { curSystem = text; continue; }
      const freq = matchFreq(text);
      if (freq) { curFreq = freq; continue; }
      if (curSystem) push(curSystem, cellHtml, curFreq);
    }
  }

  if (groups.size === 0) {
    // Fallback: bloques. SOC detectado por PATRÓN en cualquier bloque (p/li/td/th):
    // hay FT que ponen el sistema en <li> con bold (p. ej. Largactil), no en <p>.
    // OJO: no incluir <div> — el <div> exterior envuelve todo y el no-greedy lo
    // capturaría como un único bloque, tragándose los <p>/<li> internos.
    const blocks = [...html.matchAll(/<(p|li|td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
    let curSystem: string | null = null;
    let curFreq: AdverseEffectFrequency = "desconocida";
    for (const m of blocks) {
      const inner = m[2] ?? "";
      const text = stripTags(inner);
      if (text.length < 3) continue;
      // SOC: por PATRÓN (no por formato em+u), así cubrimos las FT que no marcan
      // el sistema en cursiva/subrayado (p. ej. aciclovir).
      if (isSOC(text)) { curSystem = text; curFreq = "desconocida"; continue; }
      const freq = matchFreq(text);
      if (freq) {
        curFreq = freq;
        // Tras "Frecuentes: X, Y…" el efecto es el resto de la línea.
        const rest = text.replace(/^[^:]*:\s*/, "").trim();
        if (curSystem && rest.length > 3 && rest !== text) push(curSystem, rest, curFreq);
        continue;
      }
      if (curSystem) push(curSystem, inner, curFreq);
    }
  }

  // Limpia grupos sin efectos.
  return [...groups.values()].filter((g) => g.effects.length > 0);
}

// ── Parser 4.2: posología por población ──────────────────────────────────────
/** Cabeceras de población conocidas (regex sobre línea normalizada) → etiqueta. */
const POP_HEADERS: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /^adultos/, label: "Adultos y adolescentes" },
  { re: /^poblaci[oó]n pedi[aá]trica|^ni[ñn]os|^uso en ni[ñn]os/, label: "Población pediátrica" },
  { re: /^pacientes de edad avanzada|^edad avanzada|^ancianos|^personas de edad/, label: "Pacientes de edad avanzada" },
  { re: /^insuficiencia renal|^pacientes con insuficiencia renal/, label: "Insuficiencia renal" },
  { re: /^insuficiencia hep[aá]tica|^pacientes con insuficiencia hep[aá]tica/, label: "Insuficiencia hepática" },
  { re: /^forma de administraci[oó]n/, label: "Forma de administración" },
];
function matchPopHeader(line: string): string | null {
  const t = normalizeForMatch(line);
  if (t.length > 70) return null; // las cabeceras son líneas cortas
  for (const { re, label } of POP_HEADERS) if (re.test(t)) return label;
  return null;
}
/** Líneas-divisor a ignorar (no aportan contenido). */
const POP_SKIP = /^(posolog[ií]a|poblaci[oó]n especial|grupos especiales de pacientes)$/i;
function parsePosologySections(html: string): PosologySection[] {
  const lines = htmlToText(html).split("\n").map((l) => l.trim()).filter(Boolean);
  const sections: PosologySection[] = [];
  let current: PosologySection | null = null;
  for (const line of lines) {
    if (POP_SKIP.test(line.replace(/[:.]$/, "").trim())) continue;
    const header = matchPopHeader(line);
    if (header) {
      current = { population: header, text: "" };
      sections.push(current);
      continue;
    }
    if (current) current.text += (current.text ? "\n" : "") + line;
    else {
      // Texto antes de la primera cabecera → "Generalidades".
      if (sections.length === 0 || sections[0]?.population !== "Generalidades") {
        current = { population: "Generalidades", text: line };
        sections.unshift(current);
      }
    }
  }
  return sections.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text.length > 0);
}

// ── Parser 4.6: embarazo / lactancia ─────────────────────────────────────────
function parsePregnancyLactation(html: string): { pregnancy: string | null; lactation: string | null } {
  const lines = htmlToText(html).split("\n").map((l) => l.trim()).filter(Boolean);
  const buckets: Record<"embarazo" | "lactancia" | "fertilidad" | "otros", string[]> = {
    embarazo: [], lactancia: [], fertilidad: [], otros: [],
  };
  let cur: keyof typeof buckets = "otros";
  for (const line of lines) {
    const t = normalizeForMatch(line.replace(/[:.]$/, ""));
    if (t.length <= 30 && /^embarazo/.test(t)) { cur = "embarazo"; continue; }
    if (t.length <= 30 && /^lactancia/.test(t)) { cur = "lactancia"; continue; }
    if (t.length <= 30 && /^fertilidad/.test(t)) { cur = "fertilidad"; continue; }
    buckets[cur].push(line);
  }
  const join = (a: string[]): string | null => (a.length > 0 ? a.join("\n").trim() || null : null);
  // Si no se detectaron cabeceras, todo cae en "otros" → va a embarazo.
  const pregnancy = join(buckets.embarazo) ?? join(buckets.otros);
  return { pregnancy, lactation: join(buckets.lactancia) };
}

// ── Resultado por fármaco ────────────────────────────────────────────────────
interface BatchRow {
  generic_name: string;
  med_drug_id: string;
  status: "ok" | "sin-cima" | "error";
  nregistro?: string;
  groups: number;
  posSections: number;
  pregnancy: boolean;
  lactation: boolean;
  note?: string;
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const all = args.includes("--all"); // procesa TODOS los pendientes (no solo esenciales OMS)
  const retryEmpty = args.includes("--retry-empty"); // re-procesa los marcados vacíos ([])
  const pending = args.includes("--pending"); // procesa los fármacos en estado pending (ENG→ESP)
  const nameArg = (() => { const i = args.indexOf("--name"); return i >= 0 ? args[i + 1] : undefined; })();
  const nregArg = (() => { const i = args.indexOf("--nreg"); return i >= 0 ? args[i + 1] : undefined; })();
  const limit = (() => { const i = args.indexOf("--limit"); return i >= 0 ? Number(args[i + 1]) || 12 : 12; })();

  // En modo prueba (--dry --name) NO se necesita la BD: se parsea e imprime.
  const noDb = dry && nameArg !== undefined;
  const prisma = noDb ? null : new PrismaClient();
  const rows: BatchRow[] = [];
  try {
    const drugs = nameArg
      ? prisma
        ? await prisma.drug.findMany({ where: { generic_name: { equals: nameArg, mode: "insensitive" } }, select: { generic_name: true, med_drug_id: true } })
        : [{ generic_name: nameArg, med_drug_id: "(dry)" }]
      : retryEmpty
      ? await prisma!.$queryRawUnsafe<{ generic_name: string; med_drug_id: string }[]>(
          `SELECT generic_name, med_drug_id FROM drugs
           WHERE review_status='published' AND adverse_effect_groups IS NOT NULL
             AND jsonb_array_length(adverse_effect_groups)=0
           ORDER BY generic_name ASC LIMIT ${Math.max(1, Math.min(limit, 2000))}`,
        )
      : await prisma!.drug.findMany({
          where: {
            ...(all || pending ? {} : { is_essential_who: true }),
            review_status: pending ? "pending" : "published",
            adverse_effect_groups: { equals: Prisma.AnyNull },
          },
          orderBy: { generic_name: "asc" },
          take: limit,
          select: { generic_name: true, med_drug_id: true },
        });

    console.log(`[cima-batch] Tanda de ${drugs.length} fármaco(s)${dry ? " (DRY RUN)" : ""}.\n`);

    for (const d of drugs) {
      const row: BatchRow = { generic_name: d.generic_name, med_drug_id: d.med_drug_id, status: "error", groups: 0, posSections: 0, pregnancy: false, lactation: false };
      try {
        // Elige nregistro PREFIRIENDO la ficha cuyo 4.8 trae tabla (mejor estructura).
        let nregistro: string | null = nregArg ?? null;
        let html48: string | null = null;
        if (nregistro) {
          html48 = await fetchSeccionHtml(nregistro, "4.8");
          await delay(REQUEST_DELAY_MS);
        } else {
          const cands = await buscarCandidatos(d.generic_name);
          for (const c of cands.slice(0, 3)) {
            const h = await fetchSeccionHtml(c, "4.8");
            await delay(REQUEST_DELAY_MS);
            if (!nregistro) { nregistro = c; html48 = h; } // primer candidato = fallback
            if (h && /<table/i.test(h)) { nregistro = c; html48 = h; break; } // tabla = preferido
          }
        }
        if (!nregistro) {
          row.status = "sin-cima";
          row.note = "Sin Ficha Técnica en CIMA";
          // Marca como procesado (array vacío) para que NO re-aparezca como
          // pendiente en futuras tandas. Render cae a legacy. El log es el audit.
          if (!dry && prisma) {
            await prisma.drug.updateMany({
              where: { med_drug_id: d.med_drug_id },
              data: { adverse_effect_groups: [] as unknown as Prisma.InputJsonValue },
            });
          }
          rows.push(row);
          console.log(`  ⚠ ${d.generic_name}: sin CIMA`);
          continue;
        }
        row.nregistro = nregistro;

        const html42 = await fetchSeccionHtml(nregistro, "4.2");
        await delay(REQUEST_DELAY_MS);
        const html46 = await fetchSeccionHtml(nregistro, "4.6");
        await delay(REQUEST_DELAY_MS);
        const html51 = await fetchSeccionHtml(nregistro, "5.1");
        await delay(REQUEST_DELAY_MS);
        const html45 = await fetchSeccionHtml(nregistro, "4.5");
        await delay(REQUEST_DELAY_MS);

        const groups = html48 ? parseAdverseGroups(html48) : [];
        const posSections = html42 ? parsePosologySections(html42) : [];
        const { pregnancy, lactation } = html46 ? parsePregnancyLactation(html46) : { pregnancy: null, lactation: null };
        const mechanism = html51 ? htmlToText(html51).replace(/\n/g, " ").replace(/\s+/g, " ").trim() || null : null;
        const interactions = html45 ? htmlToText(html45).trim() || null : null;

        row.groups = groups.length;
        row.posSections = posSections.length;
        row.pregnancy = pregnancy !== null;
        row.lactation = lactation !== null;
        row.status = "ok";

        if (!dry && prisma) {
          await prisma.drug.updateMany({
            where: { med_drug_id: d.med_drug_id },
            data: {
              // 0 grupos → array vacío (marca "procesado, sin estructura") para
              // no re-churn en futuras tandas. Render cae a legacy.
              adverse_effect_groups: (groups.length > 0 ? groups : []) as unknown as Prisma.InputJsonValue,
              posology_sections: posSections.length > 0 ? (posSections as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
              pregnancy,
              lactation,
              ...(mechanism ? { mechanism } : {}),
              ...(interactions ? { interactions_text: interactions } : {}),
            },
          });
        }
        rows.push(row);
        console.log(`  ✓ ${d.generic_name} [${nregistro}]: ${groups.length} grupos, ${posSections.length} posología, emb:${row.pregnancy} lact:${row.lactation}`);

        // En prueba puntual (--dry --name) volcamos el contenido para validarlo a ojo.
        if (dry && nameArg) {
          console.log("\n--- EFECTOS ADVERSOS (grupos) ---");
          for (const g of groups) {
            console.log(`  ▸ ${g.system}`);
            for (const e of g.effects.slice(0, 4)) console.log(`     • [${e.frequency}${e.serious ? ", GRAVE" : ""}] ${e.description.slice(0, 80)}`);
            if (g.effects.length > 4) console.log(`     … (+${g.effects.length - 4})`);
          }
          console.log("\n--- POSOLOGÍA (secciones) ---");
          for (const s of posSections) console.log(`  ▸ ${s.population}: ${s.text.slice(0, 90).replace(/\n/g, " ")}…`);
          console.log("\n--- EMBARAZO ---\n  " + (pregnancy ?? "(null)").slice(0, 200).replace(/\n/g, " ") + "…");
          console.log("--- LACTANCIA ---\n  " + (lactation ?? "(null)").slice(0, 200).replace(/\n/g, " ") + "…");
          console.log("--- MECANISMO (len " + (mechanism?.length ?? 0) + ") ---\n  " + (mechanism ?? "(null)").slice(0, 160) + "…");
          console.log("--- INTERACCIONES (len " + (interactions?.length ?? 0) + ") ---\n");
        }
      } catch (e) {
        row.note = e instanceof Error ? e.message : String(e);
        rows.push(row);
        console.log(`  ✗ ${d.generic_name}: ${row.note}`);
      }
    }

    // Resumen final.
    const ok = rows.filter((r) => r.status === "ok");
    const sin = rows.filter((r) => r.status === "sin-cima");
    const err = rows.filter((r) => r.status === "error");
    console.log(`\n[cima-batch] RESUMEN: ${ok.length} ok · ${sin.length} sin CIMA · ${err.length} error.`);
    console.log("\n=== LISTA PARA REVISIÓN MANUAL ===");
    for (const r of rows) {
      const flag = r.status === "ok" ? (r.groups === 0 || r.posSections === 0 ? "REVISAR (estructura parcial)" : "ok") : r.status.toUpperCase();
      console.log(`- ${r.generic_name} (${r.med_drug_id}) — ${flag}` + (r.status === "ok" ? ` [${r.groups} grupos, ${r.posSections} posología, emb:${r.pregnancy}, lact:${r.lactation}]` : r.note ? ` — ${r.note}` : ""));
    }
  } finally {
    await prisma?.$disconnect();
  }
}

void main();
