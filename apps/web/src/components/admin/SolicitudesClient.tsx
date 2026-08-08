"use client";

/**
 * SolicitudesClient — vista interactiva de solicitudes de prueba en /admin/solicitudes.
 *
 * Client Component que recibe la lista inicial desde el Server Component padre
 * y permite cambiar el estado de cada solicitud via PATCH /api/demo-requests/:id.
 *
 * Accesibilidad:
 *   - Lista con aria-label.
 *   - Select de estado con label asociado y aria-busy durante la actualización.
 *   - Feedback de error por ítem con aria-live="assertive".
 *   - Controles ≥ 44px.
 */

import { useState } from "react";
import { AlertCircle, Inbox, Loader2, Mail, User } from "lucide-react";
import {
  patchDemoRequestStatus,
  type DemoRequest,
  type DemoRequestStatus,
} from "@/lib/demo-requests-api";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Etiquetas visuales para cada estado de solicitud. */
const STATUS_LABELS: Record<DemoRequestStatus, string> = {
  pendiente: "Pendiente",
  contactado: "Contactado",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};

/** Clases de color para el badge de estado. */
const STATUS_BADGE_CLASS: Record<DemoRequestStatus, string> = {
  pendiente: "bg-amber-500/10 text-amber-400",
  contactado: "bg-primary/10 text-primary",
  aprobado: "bg-emerald-500/10 text-emerald-400",
  rechazado: "bg-severity-severe/10 text-severity-severe",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Formatea una fecha ISO 8601 a formato legible en español peruano.
 *
 * @param iso cadena ISO 8601
 * @returns fecha formateada, ej. "17 jun 2026, 14:30"
 */
function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-PE", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

// ---------------------------------------------------------------------------
// Sub-componente: selector de estado por ítem
// ---------------------------------------------------------------------------

/** Props del selector de estado de una solicitud. */
interface StatusSelectProps {
  /** Solicitud cuyo estado se puede cambiar. */
  item: DemoRequest;
  /** Callback invocado cuando el estado cambia exitosamente. */
  onStatusChange: (id: string, newStatus: DemoRequestStatus) => void;
}

/**
 * Selector accesible de estado para una solicitud de prueba individual.
 * Llama a PATCH /api/demo-requests/:id cuando el usuario elige un nuevo estado.
 *
 * @param props item y callback de actualización
 * @returns el select con los 4 estados posibles
 */
function StatusSelect({ item, onStatusChange }: StatusSelectProps): JSX.Element {
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  /**
   * Maneja el cambio de estado de la solicitud via PATCH.
   *
   * @param newStatus nuevo estado seleccionado por el admin
   */
  async function handleChange(newStatus: DemoRequestStatus): Promise<void> {
    if (newStatus === item.status) return;
    setIsUpdating(true);
    setUpdateError(null);
    try {
      await patchDemoRequestStatus(item.id, newStatus);
      onStatusChange(item.id, newStatus);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Error al actualizar el estado.";
      console.error("[Edubba Admin] Error al cambiar estado de solicitud:", err);
      setUpdateError(msg);
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        {isUpdating && (
          <Loader2
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin text-primary"
          />
        )}
        <label
          htmlFor={`status-${item.id}`}
          className="sr-only"
        >
          Estado de la solicitud de {item.full_name}
        </label>
        <select
          id={`status-${item.id}`}
          value={item.status}
          disabled={isUpdating}
          aria-busy={isUpdating}
          onChange={(e) => {
            void handleChange(e.target.value as DemoRequestStatus);
          }}
          className="min-h-[36px] rounded-lg border border-border bg-surface px-2 py-1 text-xs font-medium text-text transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {(
            Object.keys(STATUS_LABELS) as DemoRequestStatus[]
          ).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      {updateError !== null && (
        <p
          role="alert"
          aria-live="assertive"
          className="flex items-center gap-1 text-xs text-severity-severe"
        >
          <AlertCircle aria-hidden="true" className="h-3 w-3 shrink-0" />
          {updateError}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/** Props del SolicitudesClient. */
export interface SolicitudesClientProps {
  /** Lista inicial de solicitudes (provista por el Server Component). */
  initialItems: DemoRequest[];
}

/**
 * Vista interactiva del listado de solicitudes de prueba.
 *
 * Permite cambiar el estado de cada solicitud sin recargar la página.
 * La lista se actualiza localmente tras cada PATCH exitoso.
 *
 * @param props lista inicial de solicitudes
 * @returns el listado con selectores de estado
 */
export function SolicitudesClient({
  initialItems,
}: SolicitudesClientProps): JSX.Element {
  // Estado local de la lista — se actualiza tras cada PATCH exitoso.
  const [items, setItems] = useState<DemoRequest[]>(initialItems);

  /**
   * Actualiza el estado de un ítem en la lista local.
   *
   * @param id identificador de la solicitud
   * @param newStatus nuevo estado a aplicar
   */
  function handleStatusChange(id: string, newStatus: DemoRequestStatus): void {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: newStatus } : item,
      ),
    );
  }

  // Estado vacío.
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface py-16 text-center">
        <Inbox
          aria-hidden="true"
          className="h-10 w-10 text-text-muted opacity-40"
        />
        <p className="font-medium text-text">Sin solicitudes aún</p>
        <p className="max-w-xs text-sm text-text-muted">
          Cuando alguien solicite una cuenta de prueba desde la web,
          aparecerá aquí.
        </p>
      </div>
    );
  }

  return (
    <ul aria-label="Lista de solicitudes de prueba" className="flex flex-col gap-3">
      {items.map((item) => (
        <li
          key={item.id}
          className="rounded-2xl border border-border bg-surface px-5 py-4"
        >
          {/* Fila superior: badge de estado + fecha */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASS[item.status]}`}
            >
              {STATUS_LABELS[item.status]}
            </span>
            <time
              dateTime={item.created_at}
              className="ml-auto text-xs text-text-muted"
              title={item.created_at}
            >
              {formatDate(item.created_at)}
            </time>
          </div>

          {/* Datos principales: nombre + email */}
          <div className="mt-3 flex flex-col gap-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-text">
              <User aria-hidden="true" className="h-4 w-4 shrink-0 text-text-muted" />
              {item.full_name}
            </div>
            <div className="flex items-center gap-2 text-sm text-text-muted">
              <Mail aria-hidden="true" className="h-4 w-4 shrink-0" />
              <a
                href={`mailto:${item.email}`}
                className="underline-offset-2 transition-colors hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {item.email}
              </a>
            </div>
          </div>

          {/* Profesión y mensaje */}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
            {item.profession !== null && (
              <span>
                Profesión:{" "}
                <span className="font-medium text-text">{item.profession}</span>
              </span>
            )}
          </div>

          {item.message !== null && item.message.length > 0 && (
            <p className="mt-3 text-sm leading-relaxed text-text whitespace-pre-wrap break-words">
              {item.message}
            </p>
          )}

          {/* Selector de estado */}
          <div className="mt-4 border-t border-border pt-3">
            <StatusSelect item={item} onStatusChange={handleStatusChange} />
          </div>
        </li>
      ))}
    </ul>
  );
}
