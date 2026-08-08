/**
 * Cliente HTTP para el módulo de Calendario de Vacunación de Edubba.
 *
 * Consume el endpoint:
 *   - GET /api/vaccination-schedule        → esquema completo (todos los grupos)
 *   - GET /api/vaccination-schedule?group= → filtrado por ciclo de vida
 *
 * Diseñado para usarse desde Server Components (token explícito del servidor)
 * ya que el token se pasa explícitamente — no depende del browser client.
 *
 * Manejo de errores: cualquier fallo de red o respuesta no-OK devuelve [] para
 * que la UI muestre el estado vacío sin romper el render.
 */

import type {
  VaccinationScheduleResponse,
  VaccineLifeCourse,
  VaccineScheduleEntry,
} from "@medex/types";
import { env } from "@/env";

/** Base de la API (validada vía zod en `env.ts`), sin barra final. */
const API_BASE = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");

/**
 * Obtiene el esquema de vacunación desde la API de Edubba.
 *
 * El endpoint requiere autenticación Bearer. El token debe obtenerse del
 * server client de Supabase (en Server Components) o del browser client
 * (en Client Components).
 *
 * @param token token Bearer de Supabase (requerido)
 * @param group filtro opcional por ciclo de vida (`VaccineLifeCourse`); si se
 *   omite, devuelve todos los grupos en el orden canónico de la API
 * @returns array de grupos del calendario en orden canónico, o `[]` en caso de
 *   error de red, 401, o cualquier respuesta no OK
 */
export async function getVaccinationSchedule(
  token: string,
  group?: VaccineLifeCourse,
): Promise<VaccinationScheduleResponse> {
  try {
    const params = new URLSearchParams();
    if (group !== undefined) {
      params.set("group", group);
    }
    const qs = params.toString();
    const url = `${API_BASE}/api/vaccination-schedule${qs.length > 0 ? `?${qs}` : ""}`;

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // Sin caché: el calendario puede actualizarse al publicar nuevas NTS.
      cache: "no-store",
    });

    if (!response.ok) {
      console.error(
        `[Edubba] Calendario de vacunación: HTTP ${response.status} ${response.statusText}`,
      );
      return [];
    }

    return (await response.json()) as VaccinationScheduleResponse;
  } catch (error) {
    console.error(
      "[Edubba] Error de red al cargar el calendario de vacunación:",
      error,
    );
    return [];
  }
}

/**
 * Obtiene todas las entradas publicadas del calendario para una vacuna
 * identificada por su `vaccine_key` (slug).
 *
 * Consume `GET /api/vaccination-schedule/by-vaccine/:vaccineKey`.
 * Devuelve `[]` ante cualquier error de red o respuesta no-OK, para que
 * el componente consumidor omita la sección sin interrumpir el render.
 * Mismo patrón de degradación graceful que `getScheduleByDrug`.
 *
 * @param token token Bearer de Supabase (requerido)
 * @param vaccineKey slug de la vacuna en formato `[a-z0-9-]` (ej. "vacuna-bcg")
 * @returns array de entradas del calendario para esa vacuna, o `[]` en caso de error
 */
export async function getScheduleByVaccine(
  token: string,
  vaccineKey: string,
): Promise<VaccineScheduleEntry[]> {
  try {
    const url = `${API_BASE}/api/vaccination-schedule/by-vaccine/${encodeURIComponent(vaccineKey)}`;

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // Sin caché: misma política que getVaccinationSchedule.
      cache: "no-store",
    });

    if (!response.ok) {
      console.error(
        `[Edubba] Calendario por vacuna (${vaccineKey}): HTTP ${response.status} ${response.statusText}`,
      );
      return [];
    }

    return (await response.json()) as VaccineScheduleEntry[];
  } catch (error) {
    console.error(
      `[Edubba] Error de red al cargar el calendario para vacuna ${vaccineKey}:`,
      error,
    );
    return [];
  }
}

/**
 * Obtiene todas las entradas publicadas del calendario para una vacuna
 * identificada por su `med_drug_id`.
 *
 * Consume `GET /api/vaccination-schedule/by-drug/:medDrugId`.
 * Devuelve `[]` ante cualquier error de red o respuesta no-OK, para que
 * el componente consumidor omita la sección sin interrumpir el render.
 *
 * @param token token Bearer de Supabase (requerido)
 * @param medDrugId identificador médico del biológico (ej. "MED-VACUNA-BCG")
 * @returns array de entradas del calendario para ese biológico, o `[]` en caso de error
 */
export async function getScheduleByDrug(
  token: string,
  medDrugId: string,
): Promise<VaccineScheduleEntry[]> {
  try {
    const url = `${API_BASE}/api/vaccination-schedule/by-drug/${encodeURIComponent(medDrugId)}`;

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // Sin caché: misma política que getVaccinationSchedule.
      cache: "no-store",
    });

    if (!response.ok) {
      console.error(
        `[Edubba] Calendario por fármaco (${medDrugId}): HTTP ${response.status} ${response.statusText}`,
      );
      return [];
    }

    return (await response.json()) as VaccineScheduleEntry[];
  } catch (error) {
    console.error(
      `[Edubba] Error de red al cargar el calendario para ${medDrugId}:`,
      error,
    );
    return [];
  }
}
