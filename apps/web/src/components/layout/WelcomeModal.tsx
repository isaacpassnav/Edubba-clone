"use client";

/**
 * WelcomeModal — modal de bienvenida de una sola vez para el usuario autenticado.
 *
 * Se muestra la primera vez que un usuario entra en este navegador (gated por
 * localStorage keyed por su id). Da la bienvenida y le recuerda el USO ACEPTABLE
 * de la plataforma (acceso personal e intransferible; el uso automatizado,
 * scraping o compartir credenciales puede suspender la cuenta). Tras cerrarlo no
 * vuelve a aparecer en ese navegador para esa cuenta.
 *
 * Accesibilidad: role="dialog", aria-modal, foco inicial gestionado, cierre con
 * Escape y con clic en el backdrop.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { useMeContext } from "@/components/layout/MeProvider";

/** Prefijo de la clave de localStorage; se concatena el id del usuario. */
const WELCOME_KEY_PREFIX = "edubba:welcomed:";

/**
 * Modal de bienvenida único por usuario y navegador.
 *
 * @returns el modal si corresponde mostrarlo; `null` en caso contrario
 */
export function WelcomeModal(): JSX.Element | null {
  const { profile, loading } = useMeContext();
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Abre el modal la primera vez que carga un perfil sin marca de bienvenida.
  useEffect(() => {
    if (loading || !profile?.id) {
      return;
    }
    try {
      const seen = localStorage.getItem(`${WELCOME_KEY_PREFIX}${profile.id}`);
      if (seen === null) {
        setIsOpen(true);
      }
    } catch {
      // localStorage no disponible (p. ej. modo privado): no se muestra.
    }
  }, [loading, profile?.id]);

  // Foco inicial en el botón al abrir.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const timer = setTimeout(() => closeRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [isOpen]);

  /** Marca la bienvenida como vista y cierra el modal. */
  const dismiss = useCallback((): void => {
    if (profile?.id) {
      try {
        localStorage.setItem(`${WELCOME_KEY_PREFIX}${profile.id}`, "1");
      } catch {
        // Si no se puede persistir, igual se cierra (volverá a salir, no rompe nada).
      }
    }
    setIsOpen(false);
  }, [profile?.id]);

  /** Cierra con Escape. */
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      dismiss();
    }
  }

  if (!isOpen || !profile) {
    return null;
  }

  const firstName = profile.full_name?.trim().split(/\s+/)[0] ?? null;

  return (
    <>
      <div
        aria-hidden="true"
        className="fixed inset-0 z-40 bg-black/50"
        onClick={dismiss}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        // biome-ignore lint: foco gestionado vía closeRef
        tabIndex={-1}
        className="fixed left-1/2 top-1/2 z-50 w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-surface p-6 shadow-2xl focus:outline-none"
      >
        <div className="flex items-start gap-3">
          <ShieldCheck
            aria-hidden="true"
            className="mt-0.5 h-6 w-6 shrink-0 text-primary"
          />
          <div className="space-y-3">
            <h2
              id={titleId}
              className="font-display text-xl font-semibold text-text"
            >
              {firstName ? `¡Bienvenido, ${firstName}!` : "¡Bienvenido a Edubba!"}
            </h2>
            <p className="text-sm text-text-muted">
              Edubba es tu referencia farmacológica inteligente con herramientas
              clínicas: búsqueda de fármacos, verificador de interacciones, escalas,
              calculadoras y diagnósticos CIE-11.
            </p>
            <div className="rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm text-text-muted">
              <p className="font-medium text-text">Uso responsable</p>
              <p className="mt-1">
                Tu acceso es{" "}
                <span className="font-medium text-text">
                  personal e intransferible
                </span>
                . El uso automatizado, la extracción masiva de datos o compartir
                credenciales puede derivar en la suspensión de tu cuenta. Más en
                los{" "}
                <Link
                  href="/terminos"
                  className="text-primary underline hover:text-primary-hover"
                >
                  Términos
                </Link>
                .
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={dismiss}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Entendido, empezar
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
