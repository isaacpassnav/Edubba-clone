/**
 * Cliente HTTP para el módulo de solicitudes de prueba de Edubba.
 *
 * Consume los endpoints `/api/demo-requests` definidos en el contrato del backend.
 * - `POST /api/demo-requests`  → público, sin auth (cualquier visitante puede solicitar).
 * - `GET  /api/demo-requests`  → solo admin (Bearer token).
 * - `PATCH /api/demo-requests/:id` → solo admin (Bearer token).
 *
 * Manejo de errores:
 *   - 4xx/5xx → lanza Error con código y mensaje descriptivo.
 *   - Error de red → lanza Error.
 */

import type {
  DemoRequest,
  DemoRequestInput,
  DemoRequestStatus,
} from "@medex/types";

import { env } from "@/env";

// Fuente de verdad del contrato = @medex/types (definido por el backend).
// Se re-exporta para los consumidores que ya importan desde este módulo.
export type { DemoRequest, DemoRequestInput, DemoRequestStatus };

// ---------------------------------------------------------------------------
// Helpers internos
// ---------------------------------------------------------------------------

/** Base de la API, sin barra final. */
const API_BASE = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");

/**
 * Construye los headers comunes para peticiones autenticadas.
 *
 * @param token token de acceso Supabase
 * @returns cabeceras con Authorization, Accept y Content-Type
 */
function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

/**
 * Lanza un error descriptivo si el código HTTP indica fallo.
 *
 * @param response respuesta de fetch
 * @param context descripción de la operación para el mensaje de error
 */
async function assertOk(response: Response, context: string): Promise<void> {
  if (response.ok) return;
  let detail = "";
  try {
    const body = (await response.json()) as { message?: string };
    detail = body.message ?? "";
  } catch {
    // Cuerpo no es JSON — se usa solo el código HTTP.
  }
  throw new Error(
    `[Edubba] ${context}: HTTP ${response.status}${detail ? ` — ${detail}` : ""}`,
  );
}

/**
 * Obtiene el access token de Supabase desde el cliente del navegador.
 * Solo disponible en contexto cliente (window definido).
 *
 * @returns el access token JWT, o null si no hay sesión
 */
async function getBrowserToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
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

// ---------------------------------------------------------------------------
// Endpoints públicos
// ---------------------------------------------------------------------------

/**
 * Crea una nueva solicitud de prueba (público, sin auth).
 * Llama a `POST /api/demo-requests`.
 *
 * @param body datos del formulario de solicitud
 * @returns la solicitud creada
 * @throws Error ante fallo HTTP o de red
 */
export async function createDemoRequest(
  body: DemoRequestInput,
): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_BASE}/api/demo-requests`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  await assertOk(response, "crear solicitud de prueba");
  // El backend responde { ok: true }; la creación se confirma por ausencia de error.
  return (await response.json()) as { ok: boolean };
}

// ---------------------------------------------------------------------------
// Endpoints de administración (server-side)
// ---------------------------------------------------------------------------

/**
 * Lista todas las solicitudes de prueba (admin, server-side).
 * Llama a `GET /api/demo-requests`.
 *
 * @param token token de acceso Supabase del servidor (debe ser admin)
 * @returns array de solicitudes ordenadas por fecha descendente
 * @throws Error con HTTP 403 si el usuario no es admin
 * @throws Error ante fallo HTTP o de red
 */
export async function listDemoRequests(
  token: string,
): Promise<DemoRequest[]> {
  const response = await fetch(`${API_BASE}/api/demo-requests`, {
    headers: authHeaders(token),
    cache: "no-store",
  });
  await assertOk(response, "listar solicitudes de prueba");
  return (await response.json()) as DemoRequest[];
}

// ---------------------------------------------------------------------------
// Endpoints de administración (client-side)
// ---------------------------------------------------------------------------

/**
 * Actualiza el estado de una solicitud de prueba (admin, client-side).
 * Llama a `PATCH /api/demo-requests/:id`.
 * Obtiene el token automáticamente desde la sesión del navegador.
 *
 * @param id identificador de la solicitud a actualizar
 * @param status nuevo estado de la solicitud
 * @returns la solicitud actualizada
 * @throws Error ante fallo HTTP o de red
 */
export async function patchDemoRequestStatus(
  id: string,
  status: DemoRequestStatus,
): Promise<DemoRequest> {
  const token = await getBrowserToken();
  const response = await fetch(
    `${API_BASE}/api/demo-requests/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: authHeaders(token ?? ""),
      body: JSON.stringify({ status }),
    },
  );
  await assertOk(response, "actualizar estado de solicitud");
  return (await response.json()) as DemoRequest;
}
