/**
 * Cliente HTTP del panel de administración de Edubba.
 *
 * Consume los endpoints `/api/admin/reviews/*` definidos en el contrato
 * de `@medex/types`, y `/api/feedback` para el panel de soporte.
 * Todas las peticiones llevan el Bearer token de Supabase.
 *
 * Todos los métodos son para uso server-side (Server Components / Server
 * Actions) y reciben el token explícito de la sesión del servidor.
 *
 * Manejo de errores:
 *   - 401/403 → lanza Error (el layout ya verificó roles; esto es un anomalía)
 *   - 404 → devuelve null
 *   - Otros errores HTTP → lanza Error con código y mensaje descriptivo
 *   - Error de red → lanza Error
 */

import type {
  CreateDrugProposalRequest,
  DrugFichaContent,
  DrugProposalItem,
  DrugProposalStatus,
  DrugReviewDetail,
  DrugReviewItem,
  DrugReviewStatus,
  PublishReviewRequest,
  ResolveDrugProposalRequest,
  ReviewerSuggestionRequest,
  VaccineReviewResponse,
} from "@medex/types";
import { env } from "@/env";

/**
 * Normaliza una ficha: garantiza que los arrays sean arrays (el JSON almacenado
 * puede traer campos null/ausentes) y los escalares string|null. Evita crashes
 * por `undefined.length` en los componentes de revisión.
 *
 * @param raw ficha cruda (posiblemente con campos faltantes)
 * @returns ficha con todos los campos presentes y bien tipados
 */
function normalizeFicha(raw: Partial<DrugFichaContent> | null | undefined): DrugFichaContent {
  const f = raw ?? {};
  return {
    mechanism: f.mechanism ?? null,
    indications: Array.isArray(f.indications) ? f.indications : [],
    contraindications: Array.isArray(f.contraindications) ? f.contraindications : [],
    adverse_effects: Array.isArray(f.adverse_effects) ? f.adverse_effects : [],
    posology: f.posology ?? null,
    interactions_text: f.interactions_text ?? null,
    pregnancy_category: f.pregnancy_category ?? null,
    lactation_safety: f.lactation_safety ?? null,
    // Estructurado (CIMA) — se conserva para que el staging muestre/edite el
    // MISMO formato que producción.
    adverse_effect_groups: Array.isArray(f.adverse_effect_groups)
      ? f.adverse_effect_groups
      : null,
    posology_sections: Array.isArray(f.posology_sections)
      ? f.posology_sections
      : null,
    pregnancy: f.pregnancy ?? null,
    lactation: f.lactation ?? null,
  };
}

/** Base de la API, sin barra final. */
const API_BASE = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");

/**
 * Construye los headers comunes para peticiones al admin.
 *
 * @param token token de acceso Supabase del servidor
 * @returns cabeceras con Authorization y Content-Type
 */
function adminHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

/**
 * Lanza un error descriptivo si el código HTTP indica fallo.
 *
 * @param response respuesta fetch
 * @param context descripción de la operación para el mensaje de error
 */
async function assertOk(response: Response, context: string): Promise<void> {
  if (response.ok) return;
  let detail = "";
  try {
    const body = (await response.json()) as { message?: string };
    detail = body.message ?? "";
  } catch {
    // Cuerpo no es JSON — se usa solo el código.
  }
  throw new Error(
    `[Edubba Admin] ${context}: HTTP ${response.status}${detail ? ` — ${detail}` : ""}`,
  );
}

// ---------------------------------------------------------------------------
// Endpoints de lectura
// ---------------------------------------------------------------------------

/**
 * Obtiene la lista de revisiones de fichas filtrada por status.
 *
 * @param token token de acceso Supabase del servidor
 * @param status filtro de estado (default "pending")
 * @returns lista de ítems de revisión
 * @throws Error ante fallo HTTP o de red
 */
export async function listReviews(
  token: string,
  status: DrugReviewStatus = "pending",
): Promise<DrugReviewItem[]> {
  const params = new URLSearchParams({ status });
  const response = await fetch(
    `${API_BASE}/api/admin/reviews?${params.toString()}`,
    {
      headers: adminHeaders(token),
      cache: "no-store",
    },
  );
  await assertOk(response, "listar revisiones");
  return (await response.json()) as DrugReviewItem[];
}

/**
 * Obtiene el calendario de vacunación para la vista del revisor/admin.
 *
 * Incluye los campos INTERNOS de curación (med_drug_id, internal_notes,
 * ocr_flags, review_status) que el endpoint público no expone.
 *
 * @param token token de acceso Supabase del servidor
 * @returns grupos del calendario con campos internos
 * @throws Error ante fallo HTTP o de red
 */
export async function listVaccinationReview(
  token: string,
): Promise<VaccineReviewResponse> {
  const response = await fetch(`${API_BASE}/api/admin/vaccination-schedule`, {
    headers: adminHeaders(token),
    cache: "no-store",
  });
  await assertOk(response, "listar calendario de vacunación");
  return (await response.json()) as VaccineReviewResponse;
}

/**
 * Obtiene el detalle completo de una revisión de ficha.
 *
 * @param token token de acceso Supabase del servidor
 * @param drugId identificador del fármaco
 * @returns detalle de la revisión, o null si no existe
 * @throws Error ante fallo HTTP (distinto de 404) o de red
 */
export async function getReviewDetail(
  token: string,
  drugId: string,
): Promise<DrugReviewDetail | null> {
  const response = await fetch(
    `${API_BASE}/api/admin/reviews/${encodeURIComponent(drugId)}`,
    {
      headers: adminHeaders(token),
      cache: "no-store",
    },
  );
  if (response.status === 404) return null;
  await assertOk(response, "cargar detalle de revisión");
  const detail = (await response.json()) as DrugReviewDetail;
  // Normaliza las 3 versiones para que los componentes nunca reciban arrays nulos.
  return {
    ...detail,
    source_en: normalizeFicha(detail.source_en),
    proposed: normalizeFicha(detail.proposed),
    suggestion: detail.suggestion === null ? null : normalizeFicha(detail.suggestion),
    reviewer_flags: Array.isArray(detail.reviewer_flags) ? detail.reviewer_flags : [],
  };
}

// ---------------------------------------------------------------------------
// Endpoints de escritura (cliente — usan el token del navegador)
// ---------------------------------------------------------------------------

/**
 * Guarda la sugerencia del médico revisor para una ficha (client-side).
 * Llama a `PUT /api/admin/reviews/:drugId/suggestion`.
 * No publica la ficha; solo guarda el borrador del médico.
 *
 * @param drugId identificador del fármaco
 * @param body payload con suggestion, action y note del revisor
 * @returns Promise que resuelve void al completar
 * @throws Error ante fallo HTTP o de red
 */
export async function saveSuggestion(
  drugId: string,
  body: ReviewerSuggestionRequest,
): Promise<void> {
  const token = await getBrowserToken();
  const response = await fetch(
    `${API_BASE}/api/admin/reviews/${encodeURIComponent(drugId)}/suggestion`,
    {
      method: "PUT",
      headers: adminHeaders(token ?? ""),
      body: JSON.stringify(body),
    },
  );
  await assertOk(response, "guardar sugerencia del revisor");
}

/**
 * Publica la revisión de una ficha (solo super admin, client-side).
 * Llama a `POST /api/admin/reviews/:drugId/publish`.
 *
 * @param drugId identificador del fármaco
 * @param body qué versión publicar y el contenido custom si corresponde
 * @returns Promise que resuelve void al completar
 * @throws Error ante fallo HTTP o de red
 */
export async function publishReview(
  drugId: string,
  body: PublishReviewRequest,
): Promise<void> {
  const token = await getBrowserToken();
  const response = await fetch(
    `${API_BASE}/api/admin/reviews/${encodeURIComponent(drugId)}/publish`,
    {
      method: "POST",
      headers: adminHeaders(token ?? ""),
      body: JSON.stringify(body),
    },
  );
  await assertOk(response, "publicar revisión");
}

/**
 * Elimina la sugerencia del médico revisor para una ficha (client-side).
 * Llama a `DELETE /api/admin/reviews/:drugId/suggestion`.
 * Deja la ficha en su estado de propuesta original, sin marca del revisor.
 *
 * @param drugId identificador del fármaco
 * @returns Promise que resuelve void al completar
 * @throws Error ante fallo HTTP o de red
 */
export async function revertSuggestion(drugId: string): Promise<void> {
  const token = await getBrowserToken();
  const response = await fetch(
    `${API_BASE}/api/admin/reviews/${encodeURIComponent(drugId)}/suggestion`,
    {
      method: "DELETE",
      headers: adminHeaders(token ?? ""),
    },
  );
  await assertOk(response, "revertir sugerencia del revisor");
}

/**
 * Rechaza la revisión de una ficha (solo super admin, client-side).
 * Llama a `POST /api/admin/reviews/:drugId/reject`.
 *
 * @param drugId identificador del fármaco
 * @returns Promise que resuelve void al completar
 * @throws Error ante fallo HTTP o de red
 */
export async function rejectReview(drugId: string): Promise<void> {
  const token = await getBrowserToken();
  const response = await fetch(
    `${API_BASE}/api/admin/reviews/${encodeURIComponent(drugId)}/reject`,
    {
      method: "POST",
      headers: adminHeaders(token ?? ""),
      body: JSON.stringify({}),
    },
  );
  await assertOk(response, "rechazar revisión");
}

// ---------------------------------------------------------------------------
// Propuestas de fármaco (revisión tipo PR)
// ---------------------------------------------------------------------------

/**
 * Crea o actualiza la propuesta del revisor sobre un fármaco (client-side).
 * Llama a `POST /api/admin/proposals`.
 *
 * @param body datos de la propuesta (kind, drug_id, content, etc.)
 * @returns la propuesta creada/actualizada
 * @throws Error ante fallo HTTP o de red
 */
export async function createDrugProposal(
  body: CreateDrugProposalRequest,
): Promise<DrugProposalItem> {
  const token = await getBrowserToken();
  const response = await fetch(`${API_BASE}/api/admin/proposals`, {
    method: "POST",
    headers: adminHeaders(token ?? ""),
    body: JSON.stringify(body),
  });
  await assertOk(response, "crear propuesta");
  return (await response.json()) as DrugProposalItem;
}

/**
 * Lista las propuestas del revisor actual (server-side).
 * Llama a `GET /api/admin/proposals/mine`.
 *
 * @param token token de acceso Supabase del servidor
 * @returns las propuestas del revisor
 * @throws Error ante fallo HTTP o de red
 */
export async function listMyDrugProposals(
  token: string,
): Promise<DrugProposalItem[]> {
  const response = await fetch(`${API_BASE}/api/admin/proposals/mine`, {
    headers: adminHeaders(token),
    cache: "no-store",
  });
  await assertOk(response, "listar mis propuestas");
  return (await response.json()) as DrugProposalItem[];
}

/**
 * Lista la cola de propuestas para el super admin (server-side).
 * Llama a `GET /api/admin/proposals?status=...`.
 *
 * @param token token de acceso Supabase del servidor
 * @param status filtro opcional de estado
 * @returns lista de propuestas
 * @throws Error ante fallo HTTP o de red
 */
export async function listDrugProposals(
  token: string,
  status?: DrugProposalStatus,
): Promise<DrugProposalItem[]> {
  const params = new URLSearchParams();
  if (status !== undefined) params.set("status", status);
  const qs = params.toString();
  const response = await fetch(
    `${API_BASE}/api/admin/proposals${qs ? `?${qs}` : ""}`,
    { headers: adminHeaders(token), cache: "no-store" },
  );
  await assertOk(response, "listar propuestas");
  return (await response.json()) as DrugProposalItem[];
}

/**
 * Resuelve una propuesta: la aprueba o rechaza (client-side, solo admin).
 * Llama a `POST /api/admin/proposals/:id/resolve`.
 *
 * @param proposalId id de la propuesta
 * @param body decisión del admin (status + admin_note)
 * @returns la propuesta actualizada
 * @throws Error ante fallo HTTP o de red
 */
export async function resolveDrugProposal(
  proposalId: string,
  body: ResolveDrugProposalRequest,
): Promise<DrugProposalItem> {
  const token = await getBrowserToken();
  const response = await fetch(
    `${API_BASE}/api/admin/proposals/${encodeURIComponent(proposalId)}/resolve`,
    {
      method: "POST",
      headers: adminHeaders(token ?? ""),
      body: JSON.stringify(body),
    },
  );
  await assertOk(response, "resolver propuesta");
  return (await response.json()) as DrugProposalItem;
}

// ---------------------------------------------------------------------------
// Feedback y soporte
// ---------------------------------------------------------------------------

/**
 * Tipo de feedback registrado por un usuario.
 * Corresponde a la respuesta de GET /api/feedback (solo admin).
 */
export interface FeedbackItem {
  /** Identificador único del registro de feedback. */
  id: string;
  /** Tipo: "bug", "sugerencia" o "rating". */
  type: "bug" | "sugerencia" | "rating";
  /** Calificación numérica 1-5, presente solo cuando type === "rating". */
  rating: number | null;
  /** Texto del mensaje (obligatorio para bug/sugerencia, opcional para rating). */
  message: string | null;
  /** Ruta de la app desde donde se envió el feedback. */
  route: string | null;
  /** Correo del usuario que envió el feedback. */
  email: string | null;
  /** ID de usuario de Supabase. */
  user_id: string | null;
  /** User-Agent del navegador del usuario. */
  user_agent: string | null;
  /** Estado del ítem: "nuevo", "revisado", etc. */
  status: string;
  /** Fecha y hora de creación (ISO 8601). */
  created_at: string;
}

/**
 * Estado de filtro de feedback para la query GET /api/feedback.
 * Undefined omite el parámetro (trae todos los estados).
 */
export type FeedbackStatus = string | undefined;

/**
 * Obtiene la lista de feedback para el panel de administración (server-side).
 * Llama a `GET /api/feedback`.
 *
 * @param token token de acceso Supabase del servidor (debe ser super admin)
 * @param status filtro opcional de estado (undefined = todos)
 * @returns array de ítems de feedback ordenados por fecha descendente
 * @throws Error con status 403 si el usuario no es admin
 * @throws Error ante fallo HTTP o de red
 */
export async function listFeedback(
  token: string,
  status?: FeedbackStatus,
): Promise<FeedbackItem[]> {
  const params = new URLSearchParams();
  if (status !== undefined) params.set("status", status);
  const qs = params.toString();
  const response = await fetch(
    `${API_BASE}/api/feedback${qs ? `?${qs}` : ""}`,
    { headers: adminHeaders(token), cache: "no-store" },
  );
  await assertOk(response, "listar feedback");
  return (await response.json()) as FeedbackItem[];
}

// ---------------------------------------------------------------------------
// Helper de token del navegador
// ---------------------------------------------------------------------------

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
