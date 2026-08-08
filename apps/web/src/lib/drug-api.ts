/**
 * Cliente HTTP de la API real de medicamentos de Edubba.
 *
 * Consume los endpoints definidos por `backend` en `@medex/types`:
 *   - `GET /api/drugs/search` → búsqueda de fármacos.
 *   - `GET /api/drugs/:id`    → ficha (monografía) de un fármaco.
 *   - `POST /api/drugs/interactions` → verificación de interacciones.
 *
 * Todas las peticiones incluyen el Bearer token de Supabase obtenido desde
 * el cliente browser. Si el token no está disponible (sin sesión), las
 * peticiones se envían sin Authorization y el middleware protege la ruta.
 *
 * Manejo de errores explícito:
 *   - 401 → redirige a /login (sin sesión válida).
 *   - 429 → lanza `QuotaExceededError` tipado para que la UI muestre el aviso.
 *   - Otros errores → degrada a `[]` / `null` / respuesta vacía según el endpoint.
 */

import type {
  CaptchaRenewalResponse,
  Drug,
  DrugSearchResponse,
  InteractionCheckResponse,
  QuotaExceededError,
} from "@medex/types";
import { env } from "@/env";
import {
  matchDrug,
  normalize,
  rankResults,
  type DrugSearchResult,
} from "./drug-match";

/** Base de la API (validada vía zod en `env.ts`), sin barra final. */
const API_BASE = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");

// ---------------------------------------------------------------------------
// Helpers de autenticación
// ---------------------------------------------------------------------------

/**
 * Obtiene el access token de Supabase del browser client.
 *
 * Se importa dinámicamente para evitar problemas con Server Components que no
 * necesitan auth (las rutas de servidor no usan este módulo directamente).
 * Devuelve `null` si no hay sesión activa o si se ejecuta fuera del navegador.
 *
 * @returns el access token JWT o `null`
 */
async function getAccessToken(): Promise<string | null> {
  // Solo disponible en el cliente.
  if (typeof window === "undefined") {
    return null;
  }
  try {
    // Importación dinámica para evitar que el bundle del servidor incluya el
    // cliente browser de Supabase.
    const { createClient } = await import("./supabase/client");
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Construye los headers HTTP comunes incluyendo el Bearer token si existe.
 *
 * En componentes cliente el token se obtiene del browser client. En Server
 * Components no hay `window`, por lo que el llamador debe pasar `explicitToken`
 * (obtenido del server client de Supabase vía cookies); de lo contrario la
 * petición iría sin Authorization y la API respondería 401.
 *
 * @param explicitToken token a usar (p. ej. desde un Server Component); si se
 *   omite, se intenta obtener del browser client
 * @returns cabeceras listas para enviar con fetch
 */
async function buildAuthHeaders(
  explicitToken?: string | null,
): Promise<Record<string, string>> {
  const token = explicitToken ?? (await getAccessToken());
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

// ---------------------------------------------------------------------------
// Manejo de errores de autenticación y cuota
// ---------------------------------------------------------------------------

/**
 * Redirige al login cuando la respuesta es 401.
 * Solo actúa en el cliente; en el servidor no hace nada (el middleware maneja esto).
 */
function handleUnauthorized(): void {
  if (typeof window !== "undefined") {
    window.location.href = "/login";
  }
}

/**
 * Tipo discriminado para el resultado de las operaciones de la API.
 * Permite a la UI distinguir éxito, cuota agotada y otros errores.
 */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; type: "quota_exceeded"; error: QuotaExceededError }
  | { ok: false; type: "network_error" }
  | { ok: false; type: "auth_error" };

// ---------------------------------------------------------------------------
// Helpers internos
// ---------------------------------------------------------------------------

/**
 * Convierte un `Drug` de la API en un `DrugSearchResult` con su contexto de
 * coincidencia. Si `matchDrug` no encuentra coincidencia explícita (p. ej. el
 * backend ya filtró por relevancia con un criterio distinto), cae a un match
 * "generic" usando el nombre genérico, para no descartar resultados válidos.
 *
 * @param drug fármaco devuelto por la API
 * @param normalizedQuery término de búsqueda ya normalizado
 * @returns el resultado con su tipo de coincidencia
 */
function toSearchResult(drug: Drug, normalizedQuery: string): DrugSearchResult {
  const matched = matchDrug(drug, normalizedQuery);
  if (matched) {
    return matched;
  }
  // Fallback: el backend lo consideró relevante aunque no coincida por campo.
  return { drug, matchType: "generic", matchText: drug.generic_name };
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

/**
 * Filtros clínicos opcionales para refinar la búsqueda de fármacos.
 *
 * Cada propiedad activa el query param homónimo en `GET /api/drugs/search`.
 * Si el campo vale `false` o `undefined`, el param no se envía (el backend
 * devuelve resultados sin restricción para ese criterio).
 */
export interface SearchFilters {
  /** Sólo medicamentos de la lista esencial de la OMS (`essential=true`). */
  essential?: boolean;
  /** Sólo fármacos de margen terapéutico estrecho (`nti=true`). */
  nti?: boolean;
  /** Sólo psicofármacos (`psychotropic=true`). */
  psychotropic?: boolean;
}

/**
 * Busca fármacos contra la API real, adjuntando el Bearer token de Supabase.
 *
 * Maneja 429 (cuota agotada) retornando un resultado discriminado para que la
 * UI muestre el aviso sin romper el flujo.
 *
 * @param query término de búsqueda introducido por el usuario
 * @param country país opcional para localizar nombres comerciales (PE/AR/CO/MX)
 * @param filters filtros clínicos opcionales (essential, nti, psychotropic)
 * @returns lista de fármacos coincidentes ordenados por relevancia
 */
export async function searchDrugs(
  query: string,
  country?: string,
  filters?: SearchFilters,
): Promise<DrugSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const params = new URLSearchParams({ q: trimmed });
  if (country) {
    params.set("country", country);
  }
  // Solo agregamos params cuando el filtro está activo (true); omitir si false
  // o undefined para no contaminar la URL con parámetros innecesarios.
  if (filters?.essential === true) {
    params.set("essential", "true");
  }
  if (filters?.nti === true) {
    params.set("nti", "true");
  }
  if (filters?.psychotropic === true) {
    params.set("psychotropic", "true");
  }

  try {
    const headers = await buildAuthHeaders();
    const response = await fetch(
      `${API_BASE}/api/drugs/search?${params.toString()}`,
      { headers },
    );

    if (response.status === 401) {
      handleUnauthorized();
      return [];
    }

    if (response.status === 429) {
      // Cuota agotada: propagar el error para que la UI lo muestre.
      const body = (await response.json()) as QuotaExceededError;
      // Lanzamos para que `useDrugSearch` (catch) lo capture y la UI reaccione.
      throw Object.assign(new Error("quota_exceeded"), { quotaError: body });
    }

    if (!response.ok) {
      console.error(
        `[Edubba] Búsqueda de fármacos falló: HTTP ${response.status} ${response.statusText}`,
      );
      return [];
    }

    const data = (await response.json()) as DrugSearchResponse;
    const normalizedQuery = normalize(trimmed);

    const results = data.results.map((drug) =>
      toSearchResult(drug, normalizedQuery),
    );
    return rankResults(results);
  } catch (error) {
    // Re-lanzar errores de cuota para que la capa superior los maneje.
    if (
      error instanceof Error &&
      error.message === "quota_exceeded"
    ) {
      throw error;
    }
    // Error de red (offline, CORS, JSON inválido…): se loguea y se devuelve [].
    console.error("[Edubba] Error de red al buscar fármacos:", error);
    return [];
  }
}

/**
 * Obtiene la ficha completa de un fármaco por su id desde la API real,
 * adjuntando el Bearer token de Supabase.
 *
 * @param id identificador del fármaco
 * @param token token de Supabase a usar (obligatorio desde un Server Component,
 *   donde no hay sesión de navegador disponible); si se omite, se intenta el
 *   browser client
 * @returns el `Drug` real, o `null` si no existe (404) o ante error de red
 */
export async function getDrugById(
  id: string,
  token?: string | null,
): Promise<Drug | null> {
  try {
    const headers = await buildAuthHeaders(token);
    const response = await fetch(
      `${API_BASE}/api/drugs/${encodeURIComponent(id)}`,
      { headers },
    );

    if (response.status === 401) {
      handleUnauthorized();
      return null;
    }

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error(
        `[Edubba] Carga de ficha falló: HTTP ${response.status} ${response.statusText}`,
      );
      return null;
    }

    return (await response.json()) as Drug;
  } catch (error) {
    console.error("[Edubba] Error de red al cargar la ficha del fármaco:", error);
    return null;
  }
}

/**
 * Resultado del intento de renovar la cuota vía CAPTCHA (step-up).
 * Discrimina éxito (con la respuesta del backend) de los errores de transporte.
 */
export type VerifyCaptchaResult =
  | { ok: true; data: CaptchaRenewalResponse }
  | { ok: false; type: "not_configured" }
  | { ok: false; type: "network_error" }
  | { ok: false; type: "auth_error" };

/**
 * Verifica un token de Cloudflare Turnstile contra el backend para RENOVAR la
 * cuota diaria de búsqueda agotada (CAPTCHA step-up).
 *
 * Llama a `POST /api/quota/verify-captcha` con el Bearer token de Supabase y el
 * token del widget. El backend valida el CAPTCHA server-side y, si es válido,
 * sube el techo de cuota un bloque.
 *
 * @param token token de Turnstile obtenido del widget (cf-turnstile-response)
 * @returns resultado discriminado: éxito con la respuesta, o el tipo de error
 */
export async function verifyCaptcha(token: string): Promise<VerifyCaptchaResult> {
  try {
    const authHeaders = await buildAuthHeaders();
    const response = await fetch(`${API_BASE}/api/quota/verify-captcha`, {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token }),
    });

    if (response.status === 401) {
      handleUnauthorized();
      return { ok: false, type: "auth_error" };
    }

    // 503: el backend no tiene Turnstile configurado → el step-up no está disponible.
    if (response.status === 503) {
      return { ok: false, type: "not_configured" };
    }

    if (!response.ok) {
      console.error(
        `[Edubba] Verificación de CAPTCHA falló: HTTP ${response.status} ${response.statusText}`,
      );
      return { ok: false, type: "network_error" };
    }

    const data = (await response.json()) as CaptchaRenewalResponse;
    return { ok: true, data };
  } catch (error) {
    console.error("[Edubba] Error de red al verificar el CAPTCHA:", error);
    return { ok: false, type: "network_error" };
  }
}

/** Respuesta vacía de interacciones (degradación ante error). */
const EMPTY_INTERACTION_CHECK: InteractionCheckResponse = {
  pairs: [],
  summary: { total_pairs: 0, severe_count: 0, contraindicated_count: 0 },
};

/**
 * Verifica las interacciones REALES (curadas) entre un conjunto de fármacos,
 * adjuntando el Bearer token de Supabase.
 *
 * Llama a `POST ${NEXT_PUBLIC_API_URL}/api/drugs/interactions` con el body
 * `{ drug_ids }`. El backend devuelve únicamente los pares CON interacción
 * conocida; los pares ausentes deben tratarse como "sin interacción conocida".
 *
 * @param drugIds ids de los fármacos a comparar (se espera 2 a 5)
 * @returns los pares con interacción y el resumen agregado, o la respuesta vacía
 *   ante error
 */
export async function checkDrugInteractions(
  drugIds: string[],
): Promise<InteractionCheckResponse> {
  try {
    const authHeaders = await buildAuthHeaders();
    const response = await fetch(`${API_BASE}/api/drugs/interactions`, {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ drug_ids: drugIds }),
    });

    if (response.status === 401) {
      handleUnauthorized();
      return EMPTY_INTERACTION_CHECK;
    }

    if (!response.ok) {
      console.error(
        `[Edubba] Chequeo de interacciones falló: HTTP ${response.status} ${response.statusText}`,
      );
      return EMPTY_INTERACTION_CHECK;
    }

    return (await response.json()) as InteractionCheckResponse;
  } catch (error) {
    console.error("[Edubba] Error de red al verificar interacciones:", error);
    return EMPTY_INTERACTION_CHECK;
  }
}
