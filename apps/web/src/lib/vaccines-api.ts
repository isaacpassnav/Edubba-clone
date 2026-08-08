/**
 * Cliente HTTP para el módulo de Fichas de Vacunas de Edubba.
 *
 * Consume los endpoints:
 *   - GET /api/vaccines             → listado slim de vacunas publicadas
 *   - GET /api/vaccines/:vaccineKey → ficha completa de una vacuna
 *
 * Diseñado para usarse desde Server Components (token explícito del servidor).
 * El token se pasa explícitamente — no depende del browser client.
 *
 * Manejo de errores: cualquier fallo de red o respuesta no-OK devuelve `[]`
 * (listado) o `null` (detalle) para que la UI muestre estado vacío sin romper
 * el render.
 */

import type {
  VaccineFicha,
  VaccineFichaListItem,
  VaccineByDrugResponse,
} from "@medex/types";
import { env } from "@/env";

/** Base de la API (validada vía zod en `env.ts`), sin barra final. */
const API_BASE = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");

/**
 * Obtiene el listado slim de todas las vacunas publicadas.
 *
 * Consume `GET /api/vaccines`. Requiere autenticación Bearer.
 * El token debe obtenerse del server client de Supabase en Server Components.
 *
 * @param token token Bearer de Supabase (requerido)
 * @returns lista de ítems con `vaccine_key`, `name` y `short_name`, o `[]`
 *   si ocurre un error de red, 401 o cualquier respuesta no-OK
 */
export async function listVaccines(
  token: string,
): Promise<VaccineFichaListItem[]> {
  try {
    const url = `${API_BASE}/api/vaccines`;

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // Sin caché: el listado puede cambiar al publicar/despublicar fichas.
      cache: "no-store",
    });

    if (!response.ok) {
      console.error(
        `[Edubba] Listado de vacunas: HTTP ${response.status} ${response.statusText}`,
      );
      return [];
    }

    return (await response.json()) as VaccineFichaListItem[];
  } catch (error) {
    console.error(
      "[Edubba] Error de red al cargar el listado de vacunas:",
      error,
    );
    return [];
  }
}

/**
 * Obtiene la ficha completa de una vacuna por su clave slug.
 *
 * Consume `GET /api/vaccines/:vaccineKey`. Requiere autenticación Bearer.
 * Devuelve `null` cuando la respuesta es 404 (vacuna no publicada o slug
 * desconocido) o ante cualquier error de red.
 *
 * @param vaccineKey slug del biológico (ej. "vacuna-bcg")
 * @param token token Bearer de Supabase (requerido)
 * @returns la ficha completa `VaccineFicha` o `null` en 404/error de red
 */
export async function getVaccineFicha(
  vaccineKey: string,
  token: string,
): Promise<VaccineFicha | null> {
  try {
    const url = `${API_BASE}/api/vaccines/${encodeURIComponent(vaccineKey)}`;

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // Sin caché: la ficha puede actualizarse tras una revisión médica.
      cache: "no-store",
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error(
        `[Edubba] Ficha de vacuna (${vaccineKey}): HTTP ${response.status} ${response.statusText}`,
      );
      return null;
    }

    return (await response.json()) as VaccineFicha;
  } catch (error) {
    console.error(
      `[Edubba] Error de red al cargar la ficha de vacuna (${vaccineKey}):`,
      error,
    );
    return null;
  }
}

/**
 * Resuelve el `vaccine_key` de la ficha de vacuna publicada para un biológico
 * del catálogo de fármacos.
 *
 * Consume `GET /api/vaccines/by-drug/:medDrugId`. Requiere autenticación Bearer.
 * Diseñado para Server Components: permite redirigir `/medicamento/[id]` a
 * `/vacunas/[key]` cuando el fármaco es una vacuna con ficha publicada.
 *
 * Manejo de errores: devuelve `null` en 404 (sin ficha publicada para ese
 * biológico) y ante cualquier error de red, para que el llamador decida cómo
 * degradar (sin romper el render).
 *
 * @param medDrugId identificador interno del biológico (ej. "MED-VACUNA-BCG")
 * @param token token Bearer de Supabase (requerido)
 * @returns el `vaccine_key` si existe ficha publicada, o `null` en 404/error
 */
export async function resolveVaccineKeyByDrug(
  medDrugId: string,
  token: string,
): Promise<string | null> {
  try {
    const url = `${API_BASE}/api/vaccines/by-drug/${encodeURIComponent(medDrugId)}`;

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // Sin caché: la ficha puede publicarse o despublicarse en cualquier momento.
      cache: "no-store",
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error(
        `[Edubba] Resolución drug→vaccine (${medDrugId}): HTTP ${response.status} ${response.statusText}`,
      );
      return null;
    }

    const data = (await response.json()) as VaccineByDrugResponse;
    return data.vaccine_key;
  } catch (error) {
    console.error(
      `[Edubba] Error de red al resolver drug→vaccine (${medDrugId}):`,
      error,
    );
    return null;
  }
}
