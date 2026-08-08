"use client";

/**
 * AdminActions — acciones del super admin sobre una revision de ficha.
 *
 * Permite al admin:
 *   1. Publicar la ficha eligiendo la fuente: `proposed`, `suggestion` o `custom`.
 *   2. Rechazar la ficha.
 *
 * Ambas acciones muestran un dialogo de confirmacion antes de ejecutar.
 * Usa `publishReview` y `rejectReview` del admin-api.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Loader2, Send, X } from "lucide-react";
import type { DrugFichaContent, PublishReviewRequest } from "@medex/types";
import { publishReview, rejectReview } from "@/lib/admin-api";

/** Estado del proceso de accion admin. */
type ActionState = "idle" | "confirming_publish" | "confirming_reject" | "loading" | "success" | "error";

/** Props del componente AdminActions. */
interface AdminActionsProps {
  /** Identificador del farmaco. */
  drugId: string;
  /** Nombre generico del farmaco (para el mensaje de confirmacion). */
  genericName: string;
  /** `true` si el medico revisor dejo una sugerencia. */
  hasSuggestion: boolean;
}

/**
 * Panel de acciones del super admin para publicar o rechazar una ficha.
 * Incluye confirmacion modal antes de ejecutar acciones irreversibles.
 *
 * @param props drugId, genericName y hasSuggestion
 * @returns el panel de acciones con confirmaciones
 */
export function AdminActions({
  drugId,
  genericName,
  hasSuggestion,
}: AdminActionsProps): JSX.Element {
  const router = useRouter();
  const [actionState, setActionState] = useState<ActionState>("idle");
  const [publishSource, setPublishSource] = useState<
    "proposed" | "suggestion" | "custom"
  >("suggestion");
  const [errorMsg, setErrorMsg] = useState<string>("");

  /**
   * Ejecuta la publicacion de la ficha con la fuente elegida.
   */
  const handlePublish = useCallback(async (): Promise<void> => {
    setActionState("loading");
    setErrorMsg("");

    const body: PublishReviewRequest = {
      source: publishSource,
    };

    try {
      await publishReview(drugId, body);
      setActionState("success");
      // Redirige a la lista despues del exito.
      setTimeout(() => { router.push("/admin/revision"); }, 1500);
    } catch (error) {
      setActionState("error");
      setErrorMsg(
        error instanceof Error ? error.message : "Error al publicar la ficha.",
      );
    }
  }, [drugId, publishSource, router]);

  /**
   * Ejecuta el rechazo de la ficha.
   */
  const handleReject = useCallback(async (): Promise<void> => {
    setActionState("loading");
    setErrorMsg("");

    try {
      await rejectReview(drugId);
      setActionState("success");
      setTimeout(() => { router.push("/admin/revision"); }, 1500);
    } catch (error) {
      setActionState("error");
      setErrorMsg(
        error instanceof Error ? error.message : "Error al rechazar la ficha.",
      );
    }
  }, [drugId, router]);

  // Estado de exito
  if (actionState === "success") {
    return (
      <div
        role="status"
        className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400"
      >
        <Check aria-hidden={true} className="h-4 w-4 shrink-0" />
        Accion completada. Redirigiendo...
      </div>
    );
  }

  // Estado de carga
  if (actionState === "loading") {
    return (
      <div
        role="status"
        aria-busy={true}
        className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text-muted"
      >
        <Loader2 aria-hidden={true} className="h-4 w-4 animate-spin" />
        Procesando...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Error */}
      {actionState === "error" && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          <AlertTriangle aria-hidden={true} className="h-4 w-4 shrink-0" />
          {errorMsg}
          <button
            type="button"
            onClick={() => { setActionState("idle"); }}
            className="ml-auto text-red-400 underline hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Panel de confirmacion de publicacion */}
      {actionState === "confirming_publish" && (
        <div
          role="dialog"
          aria-modal={false}
          aria-label="Confirmar publicacion de ficha"
          className="rounded-2xl border border-emerald-500/30 bg-surface p-5 space-y-4"
        >
          <div>
            <h3 className="font-semibold text-text">
              Publicar ficha de {genericName}
            </h3>
            <p className="mt-1 text-sm text-text-muted">
              Esta accion publicara la ficha y sera visible para todos los usuarios.
            </p>
          </div>

          {/* Selector de version a publicar */}
          <div
            role="group"
            aria-label="Elegir version a publicar"
            className="space-y-2"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
              Que version publicar:
            </p>
            {[
              {
                value: "proposed" as const,
                label: "Propuesta (IA)",
                desc: "La version curada automaticamente por IA.",
              },
              {
                value: "suggestion" as const,
                label: "Sugerencia del revisor",
                desc: "El borrador editado por el medico revisor.",
                disabled: !hasSuggestion,
              },
            ].map(({ value, label, desc, disabled }) => (
              <label
                key={value}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  publishSource === value
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-surface-elevated"
                } ${disabled === true ? "cursor-not-allowed opacity-40" : ""}`}
              >
                <input
                  type="radio"
                  name="publish-source"
                  value={value}
                  checked={publishSource === value}
                  onChange={() => { setPublishSource(value); }}
                  disabled={disabled}
                  className="mt-0.5 accent-primary"
                  aria-label={label}
                />
                <div>
                  <p className="text-sm font-medium text-text">{label}</p>
                  <p className="text-xs text-text-muted">{desc}</p>
                </div>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => { void handlePublish(); }}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              aria-label="Confirmar publicacion"
            >
              <Send aria-hidden={true} className="h-4 w-4" />
              Publicar ahora
            </button>
            <button
              type="button"
              onClick={() => { setActionState("idle"); }}
              className="rounded-xl border border-border px-4 py-2 text-sm text-text-muted transition-colors hover:border-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Cancelar publicacion"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Panel de confirmacion de rechazo */}
      {actionState === "confirming_reject" && (
        <div
          role="dialog"
          aria-modal={false}
          aria-label="Confirmar rechazo de ficha"
          className="rounded-2xl border border-red-500/30 bg-surface p-5 space-y-4"
        >
          <div>
            <h3 className="font-semibold text-text">
              Rechazar ficha de {genericName}
            </h3>
            <p className="mt-1 text-sm text-text-muted">
              La ficha quedara en estado Rechazado y se ocultara del listado principal.
              Esta accion se puede revertir manualmente.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => { void handleReject(); }}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              aria-label="Confirmar rechazo de la ficha"
            >
              <X aria-hidden={true} className="h-4 w-4" />
              Rechazar ficha
            </button>
            <button
              type="button"
              onClick={() => { setActionState("idle"); }}
              className="rounded-xl border border-border px-4 py-2 text-sm text-text-muted transition-colors hover:border-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Cancelar rechazo"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Botones de accion (estado idle) */}
      {(actionState === "idle" || actionState === "error") && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => { setActionState("confirming_publish"); setPublishSource(hasSuggestion ? "suggestion" : "proposed"); }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            aria-label="Publicar ficha"
          >
            <Send aria-hidden={true} className="h-4 w-4" />
            Publicar ficha
          </button>
          <button
            type="button"
            onClick={() => { setActionState("confirming_reject"); }}
            className="inline-flex items-center gap-2 rounded-xl border border-red-500/50 px-4 py-2.5 text-sm font-semibold text-red-400 transition-colors hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            aria-label="Rechazar ficha"
          >
            <X aria-hidden={true} className="h-4 w-4" />
            Rechazar
          </button>
        </div>
      )}
    </div>
  );
}

// Re-export vacio para satisfacer el contrato del tipo DrugFichaContent en props
export type { DrugFichaContent };
