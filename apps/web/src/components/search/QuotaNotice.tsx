"use client";

/**
 * QuotaNotice — aviso de cuota agotada (HTTP 429) con "CAPTCHA step-up".
 *
 * Cuando la API devuelve 429, en vez de cortar en seco ofrecemos al usuario
 * resolver un desafío Cloudflare Turnstile. Si lo resuelve, el backend renueva la
 * cuota (sube el techo un bloque) y el padre reintenta la búsqueda. Un humano sigue
 * buscando; un bot que no pasa el CAPTCHA queda frenado.
 *
 * Lógica de presentación:
 *   - `captcha.available` (Turnstile configurado en backend) Y quedan renovaciones
 *     (`renewals_used < renewals_max`) → muestra el widget Turnstile.
 *   - Si se agotaron las renovaciones, o el step-up no está disponible → muestra el
 *     aviso clásico con CTA "Mejora tu plan".
 *
 * El componente verifica el token automáticamente al obtenerlo (sin botón extra):
 * Turnstile resuelve sin fricción en la mayoría de casos.
 */

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, X } from "lucide-react";
import type { QuotaExceededError } from "@medex/types";
import { verifyCaptcha } from "@/lib/drug-api";
import { env } from "@/env";
import {
  TurnstileWidget,
  type TurnstileWidgetRef,
} from "@/components/auth/TurnstileWidget";

/** Props de `QuotaNotice`. */
interface QuotaNoticeProps {
  /** Detalles del 429 devueltos por la API. */
  quotaError: QuotaExceededError;
  /** Cierra el aviso (lo descarta). */
  onDismiss: () => void;
  /**
   * Invocado tras renovar la cuota con éxito (CAPTCHA válido o cuota no consumida).
   * El padre debe reintentar la búsqueda (p. ej. bumpeando un `reloadKey`).
   */
  onRenewed: () => void;
}

/** Estado del flujo de verificación del CAPTCHA. */
type VerifyState = "idle" | "verifying" | "failed" | "cap_reached" | "unavailable";

/**
 * Aviso de cuota agotada con renovación opcional vía CAPTCHA.
 *
 * @param props error de cuota y callbacks de descarte/renovación
 * @returns el banner de aviso (con widget Turnstile cuando aplica)
 */
export function QuotaNotice({
  quotaError,
  onDismiss,
  onRenewed,
}: QuotaNoticeProps): JSX.Element {
  const widgetRef = useRef<TurnstileWidgetRef>(null);
  const [verifyState, setVerifyState] = useState<VerifyState>("idle");

  // ¿Debemos ofrecer el step-up? Requiere: site key en el cliente, backend con
  // Turnstile configurado (captcha.available) y renovaciones disponibles.
  const captcha = quotaError.captcha;
  const hasSiteKey = Boolean(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const renewalsLeft =
    captcha !== undefined && captcha.renewals_used < captcha.renewals_max;
  const stepUpOffered =
    hasSiteKey &&
    captcha?.available === true &&
    renewalsLeft &&
    verifyState !== "cap_reached" &&
    verifyState !== "unavailable";

  /**
   * Maneja el token del widget: lo verifica server-side y, según el resultado,
   * renueva (y reintenta vía onRenewed) o muestra el error correspondiente.
   */
  const handleVerify = useCallback(
    async (token: string | null): Promise<void> => {
      // Token nulo (expiró o error del widget): volvemos a idle y dejamos reintentar.
      if (token === null) {
        return;
      }

      setVerifyState("verifying");
      const result = await verifyCaptcha(token);

      if (!result.ok) {
        // Sin Turnstile en backend o error de red/auth → ofrecer el CTA de plan.
        setVerifyState("unavailable");
        return;
      }

      switch (result.data.status) {
        case "renewed":
        case "not_needed":
          // Cuota renovada (o no había nada que renovar): reintentar la búsqueda.
          onRenewed();
          onDismiss();
          return;
        case "cap_reached":
          setVerifyState("cap_reached");
          return;
        case "captcha_failed":
        default:
          // Token rechazado: reseteamos el widget para un nuevo intento.
          setVerifyState("failed");
          widgetRef.current?.reset();
          return;
      }
    },
    [onRenewed, onDismiss],
  );

  return (
    <div
      role="alert"
      aria-live="polite"
      className="mt-3 rounded-xl border border-severity-mild/40 bg-severity-mild/10 px-4 py-3 text-sm text-text"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-mild"
          />
          <span>
            {stepUpOffered ? (
              <>
                Alcanzaste tu límite de {quotaError.limit} búsquedas. Verifica que
                eres una persona para seguir buscando.
              </>
            ) : (
              <>
                Alcanzaste tu límite diario ({quotaError.limit} búsquedas).{" "}
                <Link
                  href="/config"
                  className="font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
                >
                  Mejora tu plan
                </Link>{" "}
                para búsquedas ilimitadas.
              </>
            )}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso de cuota"
          className="shrink-0 rounded-lg p-0.5 text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>

      {/* Step-up: widget Turnstile + estados de verificación */}
      {stepUpOffered && (
        <div className="mt-3 flex flex-col items-center gap-2">
          {verifyState === "verifying" ? (
            <p className="flex items-center gap-2 text-text-muted">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              Verificando…
            </p>
          ) : (
            <TurnstileWidget ref={widgetRef} onVerify={handleVerify} />
          )}
          {verifyState === "failed" && (
            <p role="status" className="text-xs text-severity-mild">
              No pudimos verificar el desafío. Inténtalo de nuevo.
            </p>
          )}
        </div>
      )}

      {/* Renovaciones agotadas o step-up no disponible → CTA de plan */}
      {(verifyState === "cap_reached" || verifyState === "unavailable") && (
        <p className="mt-2 text-text-muted">
          {verifyState === "cap_reached"
            ? "Llegaste al máximo de verificaciones por hoy. "
            : "La verificación no está disponible ahora mismo. "}
          <Link
            href="/config"
            className="font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
          >
            Mejora tu plan
          </Link>{" "}
          para búsquedas ilimitadas.
        </p>
      )}
    </div>
  );
}
