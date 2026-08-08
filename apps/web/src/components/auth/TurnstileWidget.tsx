"use client";

/**
 * Widget de Cloudflare Turnstile (CAPTCHA) con activación condicional.
 *
 * Comportamiento según entorno:
 *   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` definida → carga el script de Turnstile,
 *     renderiza el widget y notifica al padre con el token vía `onVerify`.
 *   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` ausente → no renderiza nada; los
 *     formularios padres funcionan normalmente sin CAPTCHA.
 *
 * Integración con Supabase Auth: el token obtenido de `onVerify` se pasa en
 * `options.captchaToken` de `signUp` / `signInWithPassword`. Supabase lo valida
 * contra el secret configurado en Auth Settings (el backend no necesita lógica extra).
 *
 * Control externo: usa `forwardRef` para exponer `reset()`, que debe llamarse
 * tras un intento de submit fallido (Turnstile invalida el token en el primer uso).
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
} from "react";
import Script from "next/script";
import { env } from "@/env";

// ---------------------------------------------------------------------------
// Tipos de la API de Cloudflare Turnstile
// ---------------------------------------------------------------------------

/** Opciones aceptadas por `window.turnstile.render()`. */
interface TurnstileRenderOptions {
  /** Site key pública del sitio Turnstile (nunca la secret key). */
  sitekey: string;
  /** Llamado con el token cuando el usuario completa el desafío. */
  callback?: (token: string) => void;
  /** Llamado cuando el token expira (default: ~5 minutos sin uso). */
  "expired-callback"?: () => void;
  /** Llamado si ocurre un error de red o configuración. */
  "error-callback"?: () => void;
  /** Tema del widget. "dark" por defecto (quirófanos y salas con luz baja). */
  theme?: "light" | "dark" | "auto";
  /** Idioma del widget. Acepta código BCP-47 o "auto". */
  language?: string;
  /** Tamaño del widget. */
  size?: "normal" | "compact";
}

/** Interfaz del objeto `window.turnstile` inyectado por el script de Cloudflare. */
interface TurnstileAPI {
  /**
   * Renderiza el widget en el contenedor DOM indicado.
   * @returns widgetId que identifica la instancia para reset/remove posteriores.
   */
  render: (
    container: string | HTMLElement,
    options: TurnstileRenderOptions,
  ) => string;
  /** Resetea el widget: borra el token actual y muestra el desafío de nuevo. */
  reset: (widgetId?: string) => void;
  /** Elimina el widget del DOM y libera recursos. */
  remove: (widgetId?: string) => void;
  /** Devuelve el token actual del widget, o undefined si aún no fue completado. */
  getResponse: (widgetId?: string) => string | undefined;
}

declare global {
  interface Window {
    /** API de Cloudflare Turnstile, disponible tras cargar su script. */
    turnstile?: TurnstileAPI;
  }
}

// ---------------------------------------------------------------------------
// Interfaz pública del componente
// ---------------------------------------------------------------------------

/**
 * Métodos expuestos vía ref para control externo del widget.
 *
 * @example
 * const ref = useRef<TurnstileWidgetRef>(null);
 * // ...tras un submit fallido:
 * ref.current?.reset();
 */
export interface TurnstileWidgetRef {
  /**
   * Resetea el widget y limpia el token. Debe llamarse tras un intento de
   * submit fallido ya que Turnstile invalida el token después del primer uso.
   */
  reset: () => void;
}

interface TurnstileWidgetProps {
  /**
   * Callback que recibe el token cuando el usuario completa la verificación.
   * Recibe `null` si el token expira o hay un error (el formulario debe
   * tratar este caso como "sin verificar").
   *
   * @param token - Token de verificación o `null`
   */
  onVerify: (token: string | null) => void;
  /**
   * Callback opcional llamado adicionalmente cuando el token expira.
   * Útil para mostrar mensajes de "tu verificación expiró, inténtalo de nuevo".
   */
  onExpire?: () => void;
}

// ---------------------------------------------------------------------------
// Constante de configuración (module-level para evitar re-evaluaciones)
// ---------------------------------------------------------------------------

/** Site key del entorno — `undefined` si Turnstile no está configurado. */
const SITE_KEY = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

/**
 * Widget de Cloudflare Turnstile para protección CAPTCHA de formularios.
 *
 * Si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` no está definida, devuelve `null` sin
 * afectar el flujo de autenticación.
 *
 * @param props.onVerify  - Callback con el token (o null si expira/error)
 * @param props.onExpire  - Callback opcional al expirar el token
 * @param ref             - Ref para llamar `reset()` tras un submit fallido
 */
export const TurnstileWidget = forwardRef<
  TurnstileWidgetRef,
  TurnstileWidgetProps
>(function TurnstileWidget({ onVerify, onExpire }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** ID de la instancia del widget, necesario para reset/remove. */
  const widgetIdRef = useRef<string | null>(null);
  /** ID accesible único para asociar el label ARIA al contenedor. */
  const uid = useId();

  /**
   * Refs de los callbacks para evitar closures obsoletas dentro del widget
   * de Turnstile (que guarda las funciones al momento de render()).
   */
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  useEffect(() => {
    onVerifyRef.current = onVerify;
  }, [onVerify]);
  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  /**
   * Registra el widget en el div contenedor.
   * El guard `widgetIdRef.current !== null` previene el doble renderizado en
   * casos donde `onReady` y el `useEffect` de inicio se solapan.
   */
  const renderWidget = useCallback(() => {
    if (
      !SITE_KEY ||
      !containerRef.current ||
      !window.turnstile ||
      widgetIdRef.current !== null
    ) {
      return;
    }

    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: SITE_KEY,
      theme: "dark",
      callback: (token: string) => {
        onVerifyRef.current(token);
      },
      "expired-callback": () => {
        onExpireRef.current?.();
        onVerifyRef.current(null);
      },
      "error-callback": () => {
        onVerifyRef.current(null);
      },
    });
  }, []);

  /**
   * Si Turnstile ya estaba cargado (navegación previa), renderiza el widget
   * inmediatamente sin esperar al evento onReady del Script.
   * El cleanup elimina el widget al desmontar el componente.
   */
  useEffect(() => {
    if (window.turnstile) {
      renderWidget();
    }

    return () => {
      try {
        if (window.turnstile && widgetIdRef.current !== null) {
          window.turnstile.remove(widgetIdRef.current);
          widgetIdRef.current = null;
        }
      } catch {
        // Turnstile puede no estar disponible durante el desmontaje.
      }
    };
  }, [renderWidget]);

  useImperativeHandle(ref, () => ({
    reset: () => {
      try {
        if (window.turnstile && widgetIdRef.current !== null) {
          window.turnstile.reset(widgetIdRef.current);
        }
      } catch {
        // Widget puede estar en estado inconsistente tras un error de red.
      }
      // Siempre limpiamos el token en el padre, independiente del estado del widget.
      onVerifyRef.current(null);
    },
  }));

  // Sin site key configurada: no renderiza nada y no bloquea el formulario.
  if (!SITE_KEY) {
    return null;
  }

  return (
    <>
      {/*
       * Carga el script de Turnstile solo cuando está en el viewport / idle.
       * `onReady` se dispara al cargar Y en cada re-mount del componente
       * (útil si el script ya estaba en caché por navegación previa).
       */}
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        strategy="afterInteractive"
        onReady={renderWidget}
      />
      {/*
       * Contenedor donde Turnstile inyecta su iframe.
       * role="group" + aria-label comunica la sección a lectores de pantalla.
       * aria-describedby apunta al texto de ayuda oculto visualmente.
       */}
      <div
        ref={containerRef}
        role="group"
        aria-label="Verificación de seguridad"
        aria-describedby={`${uid}-help`}
        className="flex justify-center"
      />
      <p id={`${uid}-help`} className="sr-only">
        Completa el desafío de seguridad para continuar con el formulario.
      </p>
    </>
  );
});
