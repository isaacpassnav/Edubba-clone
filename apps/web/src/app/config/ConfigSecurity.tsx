"use client";

/**
 * ConfigSecurity — sección de seguridad en /config (3 columnas).
 *
 * Columnas:
 *   1. Cambiar contraseña: formulario inline colapsable (lógica de AccountSettings).
 *   2. Sesiones activas: DESHABILITADO — Próximamente.
 *   3. Recomendaciones: 3 tips de seguridad estáticos.
 *
 * Reutiliza la lógica de cambio de contraseña de `AccountSettings` extrayendo
 * el formulario en un componente propio para no duplicar código.
 * La sección Cuenta (nombre/email) de AccountSettings queda en ConfigProfile.
 *
 * Accesibilidad:
 *   - Cada columna tiene su `aria-labelledby`.
 *   - El botón de sesiones deshabilitado tiene `aria-disabled`.
 */

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, AlertCircle, Loader2, ShieldCheck, KeyRound, Monitor } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { validateNewPassword, validateConfirmPassword } from "@/lib/validation";

/** Estado de feedback de un formulario. */
type Feedback = { type: "ok" | "error"; message: string } | null;

/** Props del componente de seguridad. */
interface ConfigSecurityProps {
  /** Email del usuario (necesario para el campo username oculto en el form de contraseña). */
  initialEmail: string;
  /** Si es la cuenta demo, la edición queda deshabilitada. */
  isDemo: boolean;
}

/**
 * Línea de feedback (éxito/error) para los formularios de seguridad.
 *
 * @param props feedback a mostrar
 * @returns la línea de estado accesible
 */
function FeedbackLine({ feedback }: { feedback: NonNullable<Feedback> }): JSX.Element {
  const isOk = feedback.type === "ok";
  return (
    <p
      role={isOk ? "status" : "alert"}
      className={`flex items-start gap-2 text-sm ${isOk ? "text-severity-none" : "text-severity-severe"}`}
    >
      {isOk ? (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <span>{feedback.message}</span>
    </p>
  );
}

/**
 * Sección de seguridad: cambio de contraseña, sesiones y recomendaciones.
 *
 * @param props email e indicador de cuenta demo
 * @returns las 3 columnas de seguridad
 */
export function ConfigSecurity({ initialEmail, isDemo }: ConfigSecurityProps): JSX.Element {
  const router = useRouter();
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const inputClass =
    "min-h-[44px] w-full rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60";

  /**
   * Cambia la contraseña del usuario autenticado vía Supabase.
   */
  async function handleChangePassword(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFeedback(null);

    const pwError = validateNewPassword(password);
    const confirmError = validateConfirmPassword(password, confirmPassword);
    if (pwError ?? confirmError) {
      setFeedback({ type: "error", message: pwError ?? confirmError ?? "" });
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setFeedback({ type: "error", message: error.message });
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setFeedback({ type: "ok", message: "Contraseña actualizada correctamente." });
      router.refresh();
    } catch {
      setFeedback({ type: "error", message: "No se pudo actualizar. Intentá de nuevo." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-6 sm:grid-cols-3">
      {/* ---- Columna 1: Cambiar contraseña ---- */}
      <div aria-labelledby="sec-password-label" className="space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound aria-hidden="true" className="h-4 w-4 text-text-muted" />
          <p id="sec-password-label" className="text-sm font-semibold text-text">
            Cambiar contraseña
          </p>
        </div>

        <p className="text-xs text-text-muted">
          Actualiza tu contraseña de acceso a Edubba.
        </p>

        {!showPasswordForm ? (
          <button
            type="button"
            onClick={() => setShowPasswordForm(true)}
            disabled={isDemo}
            aria-disabled={isDemo}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 text-sm font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            <KeyRound aria-hidden="true" className="h-4 w-4" />
            {isDemo ? "No disponible (demo)" : "Cambiar contraseña"}
          </button>
        ) : (
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="space-y-3"
            aria-label="Formulario de cambio de contraseña"
          >
            {/* Campo username oculto para gestores de contraseñas */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={initialEmail}
              readOnly
              aria-hidden="true"
              tabIndex={-1}
              className="hidden"
            />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sec-password" className="text-xs font-medium text-text-muted">
                Nueva contraseña
              </label>
              <input
                id="sec-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isDemo}
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                className={inputClass}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="sec-password2" className="text-xs font-medium text-text-muted">
                Confirmar contraseña
              </label>
              <input
                id="sec-password2"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isDemo}
                autoComplete="new-password"
                placeholder="Repetí la contraseña"
                className={inputClass}
              />
            </div>

            {feedback && <FeedbackLine feedback={feedback} />}

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              >
                {loading && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                Guardar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPasswordForm(false);
                  setFeedback(null);
                  setPassword("");
                  setConfirmPassword("");
                }}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-border px-4 text-sm font-medium text-text-muted transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ---- Columna 2: Sesiones activas — PRÓXIMAMENTE ---- */}
      {/* TODO(sessions): implementar gestión de sesiones activas */}
      <div aria-labelledby="sec-sessions-label" className="space-y-3">
        <div className="flex items-center gap-2">
          <Monitor aria-hidden="true" className="h-4 w-4 text-text-muted" />
          <p id="sec-sessions-label" className="text-sm font-semibold text-text">
            Sesiones activas
          </p>
        </div>

        <p className="text-xs text-text-muted">
          Visualiza y cierra las sesiones abiertas en otros dispositivos.
        </p>

        <button
          type="button"
          disabled
          aria-disabled="true"
          aria-label="Gestionar sesiones activas (próximamente disponible)"
          className="inline-flex min-h-[40px] cursor-not-allowed items-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 text-sm font-medium text-text-muted opacity-60"
        >
          <Monitor aria-hidden="true" className="h-4 w-4" />
          Gestionar sesiones
        </button>

        <p className="rounded-lg bg-surface-elevated px-3 py-2 text-xs text-text-muted">
          {/* Próximamente: gestión de sesiones */}
          Próximamente disponible.
        </p>
      </div>

      {/* ---- Columna 3: Recomendaciones de seguridad ---- */}
      <div aria-labelledby="sec-tips-label" className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 text-primary" />
          <p id="sec-tips-label" className="text-sm font-semibold text-text">
            Recomendaciones
          </p>
        </div>

        <ul className="space-y-2.5 text-xs text-text-muted" aria-label="Consejos de seguridad">
          <li className="flex items-start gap-2">
            <CheckCircle2
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
            />
            <span>
              Usa una contraseña fuerte (mínimo 8 caracteres, con letras y números).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
            />
            <span>
              No compartas tu cuenta con terceros — cada profesional debe tener
              su propio acceso.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
            />
            <span>
              Cerrá sesión en equipos compartidos (computadoras de hospitales
              o clínicas).
            </span>
          </li>
        </ul>
      </div>
    </div>
  );
}
