"use client";

/**
 * Formulario de inicio de sesión de Edubba.
 *
 * Componente cliente que gestiona:
 *   - Validación de campos (email y contraseña) con feedback inmediato.
 *   - Llamada a `supabase.auth.signInWithPassword`.
 *   - Manejo de errores por credenciales incorrectas y email no confirmado,
 *     con opción de reenviar el correo de verificación en este último caso.
 *   - Redirección a `/app` (o la URL `next`) tras login exitoso.
 *
 * No contiene lógica de negocio médico; solo flujo de autenticación.
 */

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";
import { BrandSplash } from "@/components/layout/BrandSplash";
import {
  TurnstileWidget,
  type TurnstileWidgetRef,
} from "@/components/auth/TurnstileWidget";
import {
  validateEmail,
  validateLoginPassword,
  safeRelativePath,
} from "@/lib/validation";
import { SIGNUP_ENABLED } from "@/lib/featureFlags";

/** Errores de validación por campo del formulario de login. */
interface LoginFieldErrors {
  email: string | null;
  password: string | null;
}

/** Causas de error distinguidas para mostrar mensajes contextuales. */
type LoginError =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "verification_failed"
  | "unknown";

/**
 * Devuelve el mensaje de error legible por el usuario según la causa.
 *
 * @param errorType tipo de error de login
 * @returns mensaje descriptivo en español
 */
function getErrorMessage(errorType: LoginError): string {
  switch (errorType) {
    case "invalid_credentials":
      return "Credenciales incorrectas. Verificá tu email y contraseña.";
    case "email_not_confirmed":
      return "Tu correo aún no fue verificado. Revisá tu bandeja de entrada.";
    case "verification_failed":
      return "El enlace de verificación no es válido o expiró. Solicitá uno nuevo.";
    case "unknown":
    default:
      return "Ocurrió un error al iniciar sesión. Intentá de nuevo.";
  }
}

/**
 * Clasifica el error devuelto por Supabase Auth en uno de los tipos conocidos.
 *
 * @param message mensaje de error de Supabase
 * @returns tipo de error clasificado
 */
function classifyAuthError(message: string): LoginError {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials") || lower.includes("invalid_credentials")) {
    return "invalid_credentials";
  }
  if (lower.includes("email not confirmed") || lower.includes("email_not_confirmed")) {
    return "email_not_confirmed";
  }
  return "unknown";
}

/**
 * Formulario de inicio de sesión con email y contraseña.
 *
 * @returns el formulario de login listo para montar
 */
export function LoginForm(): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<LoginError | null>(() => {
    // Si el callback redirigió con ?error=verification_failed, lo mostramos.
    const param = searchParams.get("error");
    return param === "verification_failed" ? "verification_failed" : null;
  });
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  /** Muestra el splash de marca durante la transición a la app tras el login. */
  const [entering, setEntering] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({
    email: null,
    password: null,
  });

  /**
   * Token de Cloudflare Turnstile. Null mientras el usuario no completa el
   * desafío o si la site key no está configurada (CAPTCHA desactivado).
   */
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  /** Error de captcha mostrado si el usuario intenta enviar sin verificarse. */
  const [captchaError, setCaptchaError] = useState<string | null>(null);
  /** Ref al widget de Turnstile para resetearlo tras un submit fallido. */
  const turnstileRef = useRef<TurnstileWidgetRef>(null);

  const supabase = createClient();

  /**
   * Valida todos los campos y actualiza `fieldErrors`.
   * @returns `true` si todos los campos son válidos
   */
  function validateFields(): boolean {
    const errors: LoginFieldErrors = {
      email: validateEmail(email),
      password: validateLoginPassword(password),
    };
    setFieldErrors(errors);
    return errors.email === null && errors.password === null;
  }

  /**
   * Envía el formulario: intenta iniciar sesión con email y contraseña.
   * En caso de éxito navega a la URL destino (`next`) o a `/app`.
   *
   * @param event evento de submit del formulario
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    // Validación client-side antes de llamar a Supabase.
    if (!validateFields()) {
      return;
    }

    // Verificación Turnstile: solo bloquea si la site key está configurada.
    const isCaptchaActive = Boolean(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
    if (isCaptchaActive && !captchaToken) {
      setCaptchaError("Completa la verificación de seguridad antes de continuar.");
      return;
    }

    setLoading(true);

    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
        // Solo pasa el token si Turnstile está activo y fue completado.
        options: captchaToken !== null ? { captchaToken } : undefined,
      });

      if (authError) {
        setError(classifyAuthError(authError.message));
        // Turnstile invalida el token tras el primer uso; reseteamos el widget.
        turnstileRef.current?.reset();
        setCaptchaToken(null);
        return;
      }

      // Login exitoso: mostramos el splash de marca un instante (efecto de
      // "respirar" del wordmark) y luego navegamos al destino o a /app.
      // `safeRelativePath` rechaza URLs protocol-relative (//evil.com) y
      // escapes de barra (/\evil.com) que burlarían `startsWith("/")`.
      const destination = safeRelativePath(searchParams.get("next"));
      setEntering(true);
      window.setTimeout(() => {
        router.push(destination);
        router.refresh();
      }, 750);
    } catch {
      setError("unknown");
      turnstileRef.current?.reset();
      setCaptchaToken(null);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Reenvía el correo de verificación al email ingresado.
   * Solo se muestra cuando el error es `email_not_confirmed`.
   */
  async function handleResend(): Promise<void> {
    if (!email.trim()) {
      return;
    }
    setResendLoading(true);
    try {
      await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
      });
      setResendSent(true);
    } catch {
      // Error silencioso en el reenvío; el usuario puede intentarlo de nuevo.
    } finally {
      setResendLoading(false);
    }
  }

  const emailId = "login-email";
  const passwordId = "login-password";

  // Durante la transición tras el login, el splash de marca cubre la pantalla.
  if (entering) {
    return <BrandSplash label="Entrando…" />;
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-label="Formulario de inicio de sesión"
      className="flex flex-col gap-5"
    >
      {/* Alerta de error */}
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
          />
          <span>{getErrorMessage(error)}</span>
        </div>
      )}

      {/* Confirmación de reenvío */}
      {resendSent && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2 rounded-xl border border-severity-none/40 bg-severity-none/10 px-4 py-3 text-sm text-text"
        >
          <CheckCircle2
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-none"
          />
          <span>Correo de verificación reenviado. Revisá tu bandeja.</span>
        </div>
      )}

      {/* Campo de email */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={emailId}
          className="text-sm font-medium text-text"
        >
          Correo electrónico
        </label>
        <input
          id={emailId}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() =>
            setFieldErrors((prev) => ({ ...prev, email: validateEmail(email) }))
          }
          required
          autoComplete="email"
          aria-required="true"
          aria-invalid={fieldErrors.email !== null}
          aria-describedby={fieldErrors.email ? `${emailId}-error` : undefined}
          placeholder="nombre@hospital.com"
          className={`min-h-[44px] w-full rounded-xl border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
            fieldErrors.email
              ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
              : "border-border focus-visible:border-primary focus-visible:ring-primary"
          }`}
        />
        {fieldErrors.email && (
          <p
            id={`${emailId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.email}
          </p>
        )}
      </div>

      {/* Campo de contraseña */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor={passwordId}
            className="text-sm font-medium text-text"
          >
            Contraseña
          </label>
          <Link
            href="/recuperar"
            className="text-xs text-text-muted transition-colors hover:text-primary focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary"
          >
            ¿Olvidaste tu contraseña?
          </Link>
        </div>
        {/* Input con botón de mostrar/ocultar contraseña (padding derecho para el ícono). */}
        <div className="relative">
          <input
            id={passwordId}
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={() =>
              setFieldErrors((prev) => ({
                ...prev,
                password: validateLoginPassword(password),
              }))
            }
            required
            autoComplete="current-password"
            aria-required="true"
            aria-invalid={fieldErrors.password !== null}
            aria-describedby={
              fieldErrors.password ? `${passwordId}-error` : undefined
            }
            placeholder="••••••••"
            className={`min-h-[44px] w-full rounded-xl border bg-surface py-2.5 pl-4 pr-12 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
              fieldErrors.password
                ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
                : "border-border focus-visible:border-primary focus-visible:ring-primary"
            }`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Eye aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        </div>
        {fieldErrors.password && (
          <p
            id={`${passwordId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.password}
          </p>
        )}
      </div>

      {/* Widget de CAPTCHA Turnstile (solo se renderiza si NEXT_PUBLIC_TURNSTILE_SITE_KEY está configurada) */}
      <TurnstileWidget
        ref={turnstileRef}
        onVerify={(token) => {
          setCaptchaToken(token);
          // Limpia el error de captcha en cuanto el usuario verifica.
          if (token) setCaptchaError(null);
        }}
      />
      {captchaError && (
        <p
          role="alert"
          aria-live="assertive"
          className="text-xs text-severity-severe"
        >
          {captchaError}
        </p>
      )}

      {/* Botón de reenvío (solo si el email no fue confirmado) */}
      {error === "email_not_confirmed" && !resendSent && (
        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={resendLoading || !email.trim()}
          aria-label="Reenviar correo de verificación"
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {resendLoading && (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          )}
          Reenviar correo de verificación
        </button>
      )}

      {/* Botón principal */}
      <button
        type="submit"
        disabled={loading}
        aria-busy={loading}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading && (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        )}
        {loading ? "Iniciando sesión…" : "Iniciar sesión"}
      </button>

      {/* Enlace a registro — oculto en beta cerrada (solo el equipo crea cuentas). */}
      {SIGNUP_ENABLED && (
        <p className="text-center text-sm text-text-muted">
          ¿No tenés cuenta?{" "}
          <Link
            href="/registro"
            className="font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
          >
            Probá Edubba gratis 7 días
          </Link>
        </p>
      )}
    </form>
  );
}
