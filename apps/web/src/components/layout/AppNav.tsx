"use client";

/**
 * AppNav — navegación de módulos de la app Edubba (responsiva).
 *
 * Muestra los enlaces según los módulos accesibles del usuario:
 *   - Inicio (Referencias farmacológicas), Casos, Interacciones, Calculadoras,
 *     Escalas: siempre visibles para usuarios autenticados (módulos baseline).
 *   - Psicofármacos (Salud Mental): solo si `modules` incluye `mental_health`.
 *
 * Responsividad:
 *   - Escritorio (`lg+`): enlaces en línea dentro del header.
 *   - Móvil / tablet (`< lg`): menú hamburguesa que despliega los mismos enlaces
 *     en un panel (evita el amontonamiento del header en pantallas chicas).
 *
 * La visibilidad es de UX (no de seguridad — la seguridad la aplica el layout
 * del módulo y el backend). Consume `MeProvider` para evitar fetches duplicados.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calculator,
  ClipboardList,
  GraduationCap,
  GitCompareArrows,
  Home,
  Menu,
  Pill,
  Shield,
  Stethoscope,
  Syringe,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useMeContext } from "@/components/layout/MeProvider";
import { UserMenuContent } from "@/components/layout/UserMenuContent";

/** Descriptor de un enlace de navegación. */
interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /**
   * Prefijos adicionales de pathname que también activan este ítem.
   * Útil para ítems que unifican varias rutas (ej. /vacunacion + /vacunas).
   * Si está vacío o ausente, se usa solo `href` como prefijo de activación.
   */
  matchPaths?: string[];
}

/**
 * Determina si un ítem de navegación está activo para el pathname actual.
 *
 * Un ítem está activo cuando el pathname coincide exactamente o empieza
 * por alguno de sus prefijos (`href` más `matchPaths` opcionales).
 *
 * @param item descriptor del ítem de navegación
 * @param pathname pathname actual de Next.js
 * @returns true si el ítem debe mostrarse como activo
 */
function isNavItemActive(item: NavItem, pathname: string): boolean {
  const prefixes = [item.href, ...(item.matchPaths ?? [])];
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );
}

/**
 * Determina si el usuario tiene acceso al módulo Casos (Profesional+).
 *
 * Casos es exclusivo de planes con acceso premium: trial activo, profesional
 * e ilimitado. Estudiante (sin trial) NO tiene acceso a Casos.
 *
 * @param isTrial si el usuario tiene un trial activo
 * @param plan plan de suscripción almacenado del usuario
 * @returns true si debe mostrar el enlace a Casos
 */
function hasCasosAccess(isTrial: boolean, plan: string): boolean {
  return isTrial || plan === "profesional" || plan === "ilimitado";
}

/**
 * Determina si mostrar el módulo Diagnósticos (CIE-11).
 *
 * Es contenido de PAGO: visible para plan profesional/ilimitado, trial activo,
 * y staff (admin/revisor). NO visible para plan básico (estudiante/trial
 * expirado). Espeja `isPaidOrStaff` del gate server-side del layout.
 *
 * @param isTrial si el usuario tiene trial activo
 * @param plan plan almacenado del usuario
 * @param isAdmin si es super admin
 * @param isReviewer si es médico revisor
 * @returns true si debe mostrar el enlace a Diagnósticos
 */
function hasDiagnosticosAccess(
  isTrial: boolean,
  plan: string,
  isAdmin: boolean,
  isReviewer: boolean,
): boolean {
  return (
    isTrial ||
    plan === "profesional" ||
    plan === "ilimitado" ||
    isAdmin ||
    isReviewer
  );
}

/**
 * Construye la lista de enlaces visibles según el acceso a módulos.
 *
 * Escalas es baseline — visible para todos los planes (trial, estudiante,
 * profesional, ilimitado). Psicofármacos sigue gateado por `mental_health`.
 * Pacientes: gateado por módulo `mental_health` (EHR-lite, Fase 2).
 * Casos: solo trial activo, profesional e ilimitado.
 * Admin: solo usuarios con `is_admin` o `is_reviewer`.
 *
 * @param hasMentalHealth si el usuario tiene acceso al módulo Salud Mental
 * @param showCasos si el usuario tiene acceso al módulo Casos
 * @param showDiagnosticos si el usuario tiene acceso a Diagnósticos
 * @param showAdmin si el usuario tiene rol de administrador o revisor
 * @returns los ítems de navegación en orden de presentación
 */
function buildItems(
  hasMentalHealth: boolean,
  showCasos: boolean,
  showDiagnosticos: boolean,
  showAdmin: boolean,
): NavItem[] {
  const items: NavItem[] = [
    { href: "/app", label: "Inicio", icon: Home },
  ];
  // Casos: gateado por plan (profesional/ilimitado/trial activo).
  if (showCasos) {
    items.push({ href: "/casos", label: "Casos", icon: GraduationCap });
  }
  items.push(
    { href: "/interacciones", label: "Interacciones", icon: GitCompareArrows },
    { href: "/calculadoras", label: "Calculadoras", icon: Calculator },
    // Escalas: baseline desde Fase 1, accesible a todos los planes.
    { href: "/escalas", label: "Escalas", icon: ClipboardList },
    // Vacunas: módulo unificado (Calendario PAI + Fichas). Activo en /vacunacion y /vacunas.
    {
      href: "/vacunacion",
      label: "Vacunas",
      icon: Syringe,
      matchPaths: ["/vacunas"],
    },
  );
  // Diagnósticos: contenido de pago (profesional+/ilimitado/trial/staff).
  if (showDiagnosticos) {
    items.push({ href: "/diagnosticos", label: "Diagnósticos", icon: Stethoscope });
  }
  // Psicofármacos: gateado por módulo mental_health (profesión clínica + plan profesional/ilimitado/trial).
  if (hasMentalHealth) {
    items.push({ href: "/psicofarmacos", label: "Psicofármacos", icon: Pill });
  }
  // Pacientes (EHR-lite): BETA INTERNA — solo admin/revisor mientras está en
  // implementación (backups, retención legal). Reactivar a mental_health al liberar.
  if (showAdmin) {
    items.push({ href: "/pacientes", label: "Pacientes", icon: Users });
  }
  // Admin: solo visible para is_admin o is_reviewer.
  if (showAdmin) {
    items.push({ href: "/admin", label: "Admin", icon: Shield });
  }
  return items;
}

/** Clases compartidas del enlace en línea (escritorio). */
const INLINE_LINK_CLASS =
  "inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Clases compartidas del enlace en fila (panel hamburguesa). */
const ROW_LINK_CLASS =
  "flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-text transition-colors hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

/**
 * Barra de navegación de módulos, responsiva (inline en `lg+`, hamburguesa abajo).
 *
 * @returns los enlaces de navegación correspondientes al perfil del usuario
 */
export function AppNav(): JSX.Element {
  const { profile } = useMeContext();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const modules = profile?.modules ?? [];
  const hasMentalHealth = modules.includes("mental_health");
  const isTrial = profile?.is_trial ?? false;
  const plan = profile?.plan ?? "";
  const isAdmin = profile?.is_admin ?? false;
  const isReviewer = profile?.is_reviewer ?? false;
  const showCasos = hasCasosAccess(isTrial, plan);
  const showDiagnosticos = hasDiagnosticosAccess(isTrial, plan, isAdmin, isReviewer);
  const showAdmin = isAdmin || isReviewer;
  // Oculta "Inicio" cuando ya se está en la home (/app) — no tiene sentido
  // enlazar al lugar donde el usuario ya está.
  const items = buildItems(hasMentalHealth, showCasos, showDiagnosticos, showAdmin).filter(
    (item) => !(item.href === "/app" && pathname === "/app"),
  );

  /** Cierra el panel hamburguesa (al navegar, click fuera o Escape). */
  const close = useCallback(() => setOpen(false), []);

  // Cierra el panel al hacer click fuera o al pulsar Escape.
  useEffect(() => {
    if (!open) {
      return;
    }
    function handleClickOutside(event: MouseEvent): void {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <>
      {/* Escritorio (lg+): enlaces en línea */}
      <nav
        aria-label="Navegación principal de Edubba"
        className="hidden items-center gap-1 lg:flex"
      >
        {items.map((item) => {
          const active = isNavItemActive(item, pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                INLINE_LINK_CLASS,
                active ? "bg-surface text-text" : "",
              ].join(" ")}
            >
              <item.icon aria-hidden={true} className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Móvil / tablet (< lg): menú hamburguesa */}
      <div ref={containerRef} className="relative lg:hidden">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="true"
          aria-expanded={open}
          aria-controls="appnav-mobile-panel"
          aria-label="Menú de navegación"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-border bg-surface text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {open ? (
            <X aria-hidden={true} className="h-5 w-5" />
          ) : (
            <Menu aria-hidden={true} className="h-5 w-5" />
          )}
        </button>

        {open && (
          <div
            id="appnav-mobile-panel"
            className="absolute right-0 top-full z-50 mt-2 max-h-[80vh] w-64 overflow-y-auto rounded-2xl border border-border bg-surface-elevated shadow-2xl"
          >
            {/* Sección: navegación de módulos */}
            <nav aria-label="Navegación principal de Edubba" className="p-1.5">
              {items.map((item) => {
                const active = isNavItemActive(item, pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={close}
                    aria-current={active ? "page" : undefined}
                    className={[
                      ROW_LINK_CLASS,
                      active ? "bg-surface text-primary" : "",
                    ].join(" ")}
                  >
                    <item.icon
                      aria-hidden={true}
                      className={[
                        "h-4 w-4",
                        active ? "text-primary" : "text-text-muted",
                      ].join(" ")}
                    />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            {/* Sección: cuenta (colapsada; se expande con un toque).
                Incluye país y estado de conexión dentro de la cuenta. */}
            <div className="border-t border-border">
              <UserMenuContent variant="collapsible" onItemClick={close} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
