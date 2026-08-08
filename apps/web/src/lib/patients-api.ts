"use client";

/**
 * patients-api — capa de acceso a la API de pacientes (EHR-lite).
 *
 * Encapsula las llamadas autenticadas a `GET/POST/PATCH /api/patients` con el
 * token Bearer de Supabase. Todas las funciones obtienen la sesión activa
 * en el momento de la llamada (nunca cachean el token). Los tipos provienen de
 * `@medex/types` y son la fuente de verdad del contrato.
 *
 * Manejo de errores:
 *   - Lanza `PatientApiError` (con código HTTP y message en español) para
 *     cualquier respuesta no 2xx. El llamador decide cómo mostrarlo.
 *   - La clave 503 se convierte en el mensaje canónico del módulo no disponible.
 */

import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";
import type {
  CreatePatientInput,
  CreateScaleMeasurementInput,
  CreateSessionNoteInput,
  PatientDetail,
  PatientSummary,
  ScaleMeasurementDetail,
  ScaleMeasurementSummary,
  SessionNoteDetail,
  SessionNoteSummary,
  UpdatePatientInput,
  UpdateScaleMeasurementInput,
  UpdateSessionNoteInput,
} from "@medex/types";

// ---------------------------------------------------------------------------
// Error tipado
// ---------------------------------------------------------------------------

/**
 * Error de la API de pacientes con código HTTP y mensaje traducido.
 */
export class PatientApiError extends Error {
  /** Código HTTP de la respuesta. */
  readonly status: number;

  /**
   * @param message mensaje en español listo para mostrar en la UI
   * @param status código HTTP de la respuesta (400, 403, 404, 503…)
   */
  constructor(message: string, status: number) {
    super(message);
    this.name = "PatientApiError";
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Helper interno
// ---------------------------------------------------------------------------

/**
 * Obtiene el Bearer token de la sesión activa de Supabase.
 * Lanza PatientApiError 401 si no hay sesión.
 *
 * @returns token de acceso JWT
 */
async function getToken(): Promise<string> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session === null || session.access_token.length === 0) {
    throw new PatientApiError("Sesión no encontrada. Inicia sesión.", 401);
  }
  return session.access_token;
}

/**
 * Construye la URL base de la API sin trailing slash.
 *
 * @returns URL base (ej. "https://api.example.com")
 */
function apiBase(): string {
  return env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
}

/**
 * Traduce un código HTTP no-2xx al mensaje canónico de error.
 *
 * @param status código HTTP
 * @param body cuerpo de la respuesta (puede ser null si no se pudo parsear)
 * @returns PatientApiError listo para lanzar
 */
async function toApiError(response: Response): Promise<PatientApiError> {
  if (response.status === 503) {
    return new PatientApiError(
      "El módulo de pacientes aún no está disponible. Contacta al administrador.",
      503,
    );
  }
  if (response.status === 403) {
    return new PatientApiError(
      "No tienes permiso para acceder a esta sección.",
      403,
    );
  }
  if (response.status === 404) {
    return new PatientApiError("Paciente no encontrado.", 404);
  }

  // 400: puede traer un `message` de validación zod.
  let detail = "";
  try {
    const json = (await response.json()) as { message?: string };
    detail = json.message ?? "";
  } catch {
    // cuerpo no parseable — dejamos detalle vacío
  }

  return new PatientApiError(
    detail.length > 0
      ? detail
      : `Error ${response.status}. Intenta de nuevo.`,
    response.status,
  );
}

// ---------------------------------------------------------------------------
// Funciones públicas
// ---------------------------------------------------------------------------

/**
 * Lista los pacientes del clínico autenticado.
 *
 * @param archived si `true`, trae los pacientes archivados; por defecto activos
 * @returns array de resúmenes de paciente (campos no sensibles)
 */
export async function listPatients(
  archived = false,
): Promise<PatientSummary[]> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients?archived=${archived ? "true" : "false"}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as PatientSummary[];
}

/**
 * Obtiene la ficha completa del paciente (campos sensibles ya descifrados).
 *
 * @param id UUID del paciente
 * @returns detalle completo del paciente
 */
export async function getPatient(id: string): Promise<PatientDetail> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(id)}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as PatientDetail;
}

/**
 * Crea un paciente nuevo con consentimiento informado obligatorio.
 *
 * @param input datos del nuevo paciente (incluye `consent`)
 * @returns objeto con el `id` del paciente creado, su alias y `created_at`
 */
export async function createPatient(
  input: CreatePatientInput,
): Promise<{ id: string; display_alias: string; created_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as {
    id: string;
    display_alias: string;
    created_at: string;
  };
}

/**
 * Actualiza los campos del paciente (parcial — solo envía lo que cambió).
 *
 * @param id UUID del paciente
 * @param input campos a actualizar (sin `consent`)
 * @returns objeto con el `id` y `updated_at` resultante
 */
export async function updatePatient(
  id: string,
  input: UpdatePatientInput,
): Promise<{ id: string; updated_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(id)}`;

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; updated_at: string };
}

/**
 * Archiva (soft-delete) un paciente. La acción es reversible desde el backend
 * pero la UI no expone restauración.
 *
 * @param id UUID del paciente a archivar
 * @returns objeto con el `id` y `archived_at`
 */
export async function archivePatient(
  id: string,
): Promise<{ id: string; archived_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(id)}/archive`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; archived_at: string };
}

// ---------------------------------------------------------------------------
// Notas de sesión (SOAP)
// ---------------------------------------------------------------------------

/**
 * Lista las notas de sesión de un paciente ordenadas por fecha (más reciente primero).
 *
 * @param patientId UUID del paciente
 * @param archived si `true`, trae las notas archivadas; por defecto solo activas
 * @returns array de resúmenes de nota (sin campos SOAP descifrados)
 */
export async function listNotes(
  patientId: string,
  archived = false,
): Promise<SessionNoteSummary[]> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/notes?archived=${archived ? "true" : "false"}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as SessionNoteSummary[];
}

/**
 * Obtiene el detalle completo de una nota de sesión (SOAP descifrado).
 *
 * @param patientId UUID del paciente
 * @param noteId UUID de la nota
 * @returns detalle completo con los 4 campos SOAP ya descifrados
 */
export async function getNote(
  patientId: string,
  noteId: string,
): Promise<SessionNoteDetail> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as SessionNoteDetail;
}

/**
 * Crea una nueva nota de sesión SOAP para el paciente.
 * Al menos un campo SOAP debe tener contenido (validado también en la API).
 *
 * @param patientId UUID del paciente
 * @param input datos de la nota (fecha, tipo y al menos un campo SOAP)
 * @returns objeto con el `id` de la nota creada y `created_at`
 */
export async function createNote(
  patientId: string,
  input: CreateSessionNoteInput,
): Promise<{ id: string; created_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/notes`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; created_at: string };
}

/**
 * Actualiza una nota de sesión existente (parcial — solo los campos cambiados).
 *
 * @param patientId UUID del paciente
 * @param noteId UUID de la nota a editar
 * @param input campos a actualizar (al menos uno)
 * @returns objeto con el `id` y `updated_at` resultante
 */
export async function updateNote(
  patientId: string,
  noteId: string,
  input: UpdateSessionNoteInput,
): Promise<{ id: string; updated_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`;

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; updated_at: string };
}

/**
 * Archiva (soft-delete) una nota de sesión.
 * La nota deja de aparecer en la lista activa del paciente.
 *
 * @param patientId UUID del paciente
 * @param noteId UUID de la nota a archivar
 * @returns objeto con el `id` y `archived_at`
 */
export async function archiveNote(
  patientId: string,
  noteId: string,
): Promise<{ id: string; archived_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}/archive`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; archived_at: string };
}

// ---------------------------------------------------------------------------
// Mediciones de escalas (seguimiento de síntomas)
// ---------------------------------------------------------------------------

/**
 * Lista las mediciones de escalas de un paciente, ordenadas por fecha (ASC).
 * Filtra opcionalmente por escala y/o estado archivado.
 *
 * @param patientId UUID del paciente
 * @param opts.scale id de escala para filtrar (ej. "phq9"); omitir para todas
 * @param opts.archived si `true`, trae solo mediciones archivadas; por defecto activas
 * @returns array de resúmenes de medición (sin nota descifrada)
 */
export async function listMeasurements(
  patientId: string,
  opts: { scale?: string; archived?: boolean } = {},
): Promise<ScaleMeasurementSummary[]> {
  const token = await getToken();
  const params = new URLSearchParams();
  if (opts.scale !== undefined && opts.scale.length > 0) {
    params.set("scale", opts.scale);
  }
  params.set("archived", opts.archived === true ? "true" : "false");

  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/measurements?${params.toString()}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as ScaleMeasurementSummary[];
}

/**
 * Obtiene el detalle completo de una medición (con la nota descifrada).
 *
 * @param patientId UUID del paciente
 * @param measurementId UUID de la medición
 * @returns detalle de la medición con la nota libre descifrada
 */
export async function getMeasurement(
  patientId: string,
  measurementId: string,
): Promise<ScaleMeasurementDetail> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/measurements/${encodeURIComponent(measurementId)}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as ScaleMeasurementDetail;
}

/**
 * Registra una nueva medición de escala para el paciente.
 *
 * @param patientId UUID del paciente
 * @param input datos de la medición (scale_id, score, measured_at obligatorios)
 * @returns objeto con el `id` de la medición creada y `created_at`
 */
export async function createMeasurement(
  patientId: string,
  input: CreateScaleMeasurementInput,
): Promise<{ id: string; created_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/measurements`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; created_at: string };
}

/**
 * Actualiza una medición de escala existente (parcial — solo los campos cambiados).
 *
 * @param patientId UUID del paciente
 * @param measurementId UUID de la medición a editar
 * @param input campos a actualizar (al menos uno)
 * @returns objeto con el `id` y `updated_at` resultante
 */
export async function updateMeasurement(
  patientId: string,
  measurementId: string,
  input: UpdateScaleMeasurementInput,
): Promise<{ id: string; updated_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/measurements/${encodeURIComponent(measurementId)}`;

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; updated_at: string };
}

/**
 * Archiva (soft-delete) una medición de escala.
 * La medición deja de aparecer en la lista activa y en la gráfica.
 *
 * @param patientId UUID del paciente
 * @param measurementId UUID de la medición a archivar
 * @returns objeto con el `id` y `archived_at`
 */
export async function archiveMeasurement(
  patientId: string,
  measurementId: string,
): Promise<{ id: string; archived_at: string }> {
  const token = await getToken();
  const url = `${apiBase()}/api/patients/${encodeURIComponent(patientId)}/measurements/${encodeURIComponent(measurementId)}/archive`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  return (await response.json()) as { id: string; archived_at: string };
}
