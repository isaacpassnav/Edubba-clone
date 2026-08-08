"use client";

/**
 * Menú de usuario autenticado para el header de la app (escritorio).
 *
 * Botón con avatar + plan que despliega un dropdown accesible. El CONTENIDO de
 * la cuenta (perfil, Configuración, estado de conexión, Cerrar sesión) vive en
 * `UserMenuContent`, compartido con el panel hamburguesa móvil de `AppNav`.
 *
 * Consume `MeProvider` (contexto global) para obtener el perfil sin fetch propio.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { ChevronDown } from "lucide-react";
import { useMeContext } from "@/components/layout/MeProvider";
import {
  UserMenuContent,
  getPlanLabel,
  isPremiumPlan,
} from "@/components/layout/UserMenuContent";
import { getInitials } from "@/lib/initials";

/**
 * Menú de usuario con avatar, plan y dropdown de acciones.
 * Consume el contexto `MeProvider` para no duplicar el fetch de /api/me.
 *
 * @returns el componente de menú de usuario para el header, o `null` si no hay sesión
 */
export function UserMenu(): JSX.Element | null {
  const { profile, loading } = useMeContext();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Cierra el dropdown al hacer click fuera del componente.
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent): void {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isOpen]);

  /**
   * Maneja teclas del dropdown para accesibilidad:
   *   - Escape: cierra el dropdown y devuelve el foco al trigger.
   *
   * @param event evento de teclado
   */
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    },
    [],
  );

  // Estado de carga: skeleton accesible.
  if (loading) {
    return (
      <div
        role="status"
        aria-label="Cargando perfil de usuario"
        className="flex h-9 w-24 animate-pulse items-center rounded-xl bg-surface"
      >
        <span className="sr-only">Cargando…</span>
      </div>
    );
  }

  // Sin perfil (sesión sin datos): no renderizar el menú.
  if (!profile) {
    return null;
  }

  const displayName = profile.full_name ?? profile.email;
  const initials = getInitials(profile.full_name, profile.email);
  const premium = isPremiumPlan(profile.plan);

  return (
    <div ref={menuRef} className="relative" onKeyDown={handleKeyDown}>
      {/* Botón trigger del dropdown */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-label={`Menú de usuario: ${displayName}`}
        className="flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-3 py-1.5 text-sm transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {/* Avatar con inicial */}
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 font-display text-xs font-semibold text-primary"
        >
          {initials}
        </span>

        {/* Nombre — oculto en móvil muy pequeño */}
        <span className="hidden max-w-[120px] truncate text-text sm:block">
          {displayName}
        </span>

        {/* Badge de plan */}
        <span
          aria-label={`Plan ${getPlanLabel(profile.plan)}`}
          className={`hidden shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold sm:block ${
            premium
              ? "bg-primary/15 text-primary"
              : "bg-surface-elevated text-text-muted"
          }`}
        >
          {getPlanLabel(profile.plan)}
        </span>

        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-text-muted transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {/* Dropdown */}
      {isOpen && (
        <div
          role="menu"
          aria-label="Opciones de usuario"
          className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xl"
        >
          <UserMenuContent onItemClick={() => setIsOpen(false)} />
        </div>
      )}
    </div>
  );
}
