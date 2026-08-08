"use client";

/**
 * UserMenuContent — cuerpo de la "cuenta" del usuario, reutilizable.
 *
 * Contiene la información del perfil (nombre, email, plan + estado de conexión,
 * profesión) y las acciones (Configuración, Cerrar sesión). Se usa en dos
 * presentaciones, sin duplicar la lógica de sesión:
 *   - `variant="dropdown"` (escritorio): contenido del dropdown del avatar
 *     (`UserMenu`); todo visible.
 *   - `variant="collapsible"` (móvil/tablet): dentro del panel hamburguesa de
 *     `AppNav`; muestra una fila-resumen (avatar + nombre + plan + conexión) que
 *     se expande con un toque para revelar las acciones.
 *
 * El estado de conexión va SIEMPRE junto al badge de plan. Maneja su propio
 * estado de cierre de sesión y muestra `BrandSplash` a pantalla completa durante
 * el logout. Consume `MeProvider` (no hace fetch propio).
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, LogOut, Settings, Sparkles, User } from "lucide-react";
import type { Plan } from "@medex/types";
import { createClient } from "@/lib/supabase/client";
import { BrandSplash } from "@/components/layout/BrandSplash";
import { OfflineIndicator } from "@/components/layout/OfflineIndicator";
import { CountrySelector } from "@/components/layout/CountrySelector";
import { useMeContext } from "@/components/layout/MeProvider";
import { getInitials } from "@/lib/initials";

/**
 * Etiqueta legible del plan para mostrar en el badge.
 *
 * @param plan plan del usuario (trial | estudiante | profesional | ilimitado)
 * @returns etiqueta corta en español
 */
export function getPlanLabel(plan: Plan): string {
  if (plan === "profesional") return "Profesional";
  if (plan === "ilimitado") return "Ilimitado";
  if (plan === "estudiante") return "Estudiante";
  return "Prueba";
}

/**
 * Indica si el plan tiene acceso premium (badge con color primary).
 * Se considera premium: profesional e ilimitado (planes pagados de nivel medio/alto).
 * El trial se evalúa como premium durante su vigencia; para el badge usamos el
 * plan almacenado — el estado de trial activo lo aporta `is_trial` del MeResponse.
 *
 * @param plan plan del usuario
 * @returns `true` para profesional e ilimitado
 */
export function isPremiumPlan(plan: Plan): boolean {
  return plan === "profesional" || plan === "ilimitado";
}

/** Mapa de profesión (valor en DB) a etiqueta legible en español. */
const PROFESSION_LABELS: Record<string, string> = {
  nurse: "Enfermero/a",
  physician: "Médico/a",
  pharmacist: "Farmacéutico/a",
  psychologist: "Psicólogo/a",
  other: "Otro",
};

/**
 * Devuelve una etiqueta legible de perfil profesional o estudiantil.
 *
 * @param role rol del usuario ('professional' | 'student' | 'admin')
 * @param profession profesión (solo para profesionales)
 * @param university universidad (solo para estudiantes)
 * @returns etiqueta en español
 */
function getProfileLabel(
  role: string,
  profession: string | null,
  university: string | null,
): string {
  if (role === "professional") {
    return profession ? (PROFESSION_LABELS[profession] ?? "Profesional") : "Profesional";
  }
  if (role === "student") {
    return university ? `Estudiante · ${university}` : "Estudiante";
  }
  if (role === "admin") {
    return "Administrador";
  }
  return "Usuario";
}

/** Props de `UserMenuContent`. */
interface UserMenuContentProps {
  /** Presentación: dropdown (todo visible) o collapsible (resumen + expandir). */
  variant?: "dropdown" | "collapsible";
  /** Se invoca al activar un ítem (p. ej. cerrar el menú padre al navegar). */
  onItemClick?: () => void;
}

/** Clases del badge de plan según sea premium o no. */
function planBadgeClass(premium: boolean): string {
  return `inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${
    premium ? "bg-primary/15 text-primary" : "bg-surface text-text-muted"
  }`;
}

/**
 * Cuerpo de la cuenta del usuario (perfil + acciones), reutilizable.
 *
 * @param props variante de presentación y callback al activar un ítem
 * @returns el contenido de la cuenta, `BrandSplash` durante el logout, o `null` sin perfil
 */
export function UserMenuContent({
  variant = "dropdown",
  onItemClick,
}: UserMenuContentProps): JSX.Element | null {
  const router = useRouter();
  const { profile } = useMeContext();
  /** Muestra el splash de marca mientras se cierra la sesión. */
  const [signingOut, setSigningOut] = useState(false);
  /** Expansión de la fila-resumen (solo variante collapsible). */
  const [expanded, setExpanded] = useState(false);
  const supabase = createClient();

  /** Cierra la sesión de Supabase y redirige al login. */
  const handleSignOut = useCallback(async (): Promise<void> => {
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } finally {
      router.push("/login");
      router.refresh();
    }
  }, [supabase, router]);

  // Cierre de sesión en curso: splash de marca a pantalla completa.
  if (signingOut) {
    return <BrandSplash label="Cerrando sesión…" />;
  }

  // Sin perfil (sesión sin datos): no renderizar.
  if (!profile) {
    return null;
  }

  const displayName = profile.full_name ?? profile.email;
  const premium = isPremiumPlan(profile.plan);
  // Médico revisor (no super admin): es staff de revisión, NO gestiona cuenta/plan.
  // Se le ocultan Configuración y el CTA de mejorar plan (solo módulos de trabajo).
  const isReviewer = profile.is_reviewer && !profile.is_admin;
  // Muestra CTA de upgrade para usuarios en trial o en plan estudiante (pueden mejorar).
  const showUpgradeCta =
    !isReviewer && (profile.plan === "trial" || profile.plan === "estudiante");

  /** Badge de plan + estado de conexión (van siempre juntos). */
  const planAndConnection = (
    <span className="flex flex-wrap items-center gap-2">
      <span className={planBadgeClass(premium)}>Plan {getPlanLabel(profile.plan)}</span>
      <OfflineIndicator variant="inline" />
    </span>
  );

  /** Acciones compartidas: Configuración y Cerrar sesión. */
  const actions = (
    <div className="py-1">
      {/* Configuración (cuenta/plan) — OCULTA para el médico revisor (solo staff de revisión). */}
      {!isReviewer && (
        <a
          href="/config"
          role="menuitem"
          className="flex min-h-[44px] items-center gap-3 px-4 py-2.5 text-sm text-text transition-colors hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          onClick={onItemClick}
        >
          <Settings aria-hidden="true" className="h-4 w-4 text-text-muted" />
          Configuración
        </a>
      )}

      {/* País para nombres comerciales (preferencia de trabajo, se mantiene) */}
      <CountrySelector variant="menu" />

      <button
        type="button"
        role="menuitem"
        onClick={() => void handleSignOut()}
        className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2.5 text-sm text-text transition-colors hover:bg-surface hover:text-severity-severe focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <LogOut aria-hidden="true" className="h-4 w-4 text-text-muted" />
        Cerrar sesión
      </button>
    </div>
  );

  // ── Variante collapsible (móvil): fila-resumen que se expande ────────────
  if (variant === "collapsible") {
    const initials = getInitials(profile.full_name, profile.email);
    return (
      <div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 font-display text-xs font-semibold text-primary"
          >
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-text">{displayName}</span>
            <span className="mt-1 flex">{planAndConnection}</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-text-muted transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </button>

        {expanded && <div className="border-t border-border">{actions}</div>}
      </div>
    );
  }

  // ── Variante dropdown (escritorio): todo visible ─────────────────────────
  return (
    <>
      {/* Cabecera: nombre, email, cuota y plan + conexión */}
      <div className="border-b border-border px-4 py-3">
        <p className="font-display text-sm font-semibold text-text">{displayName}</p>
        <p className="mt-0.5 truncate text-xs text-text-muted">{profile.email}</p>

        {/* Cuota — solo cuando hay límite activo (trial expirado / plan con cuota) */}
        {profile.usage.limit !== null && (
          <p className="mt-2 text-xs text-text-muted">
            <span className="font-medium text-text">{profile.usage.used}</span>/
            {profile.usage.limit} búsquedas hoy
          </p>
        )}

        <span className="mt-2 flex">{planAndConnection}</span>

        {/* Enlace discreto a upgrade: visible para trial y estudiante */}
        {showUpgradeCta && (
          <a
            href="/config"
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Mejorar el plan — ir a configuración"
          >
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
            Mejorar plan
          </a>
        )}
      </div>

      {/* Perfil profesional o estudiantil */}
      <div className="border-b border-border px-4 py-2">
        <div className="flex items-center gap-2">
          <User aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          <span className="truncate text-xs text-text-muted">
            {getProfileLabel(
              profile.role,
              profile.profession ?? null,
              profile.university ?? null,
            )}
          </span>
        </div>
      </div>

      {actions}
    </>
  );
}
