/**
 * AppHeader — barra superior unificada de la app Edubba.
 *
 * Header consistente para TODOS los módulos (hub, casos, interacciones,
 * calculadoras, escalas, psicofármacos, config y páginas de detalle):
 *
 *   Edubba (→ inicio)   ·   [accesos a módulos gateados]   ·   País   ·   Usuario
 *
 * Los accesos a módulos (`AppNav`) y el menú de usuario (`UserMenu`) se filtran
 * según el perfil. El estado de conexión y el selector de país ya NO viven aquí:
 * se movieron al menú de `UserMenu` (dropdown en escritorio / cuenta colapsable
 * en el panel hamburguesa móvil) para descongestionar el header.
 *
 * Trae su propio `MeProvider` para alimentar `AppNav` + `UserMenu` con un único
 * fetch a `/api/me`. La navegación "hacia atrás" en páginas de detalle se
 * resuelve con un enlace contextual dentro del `main`, no en este header.
 */

import Link from "next/link";
import { UserMenu } from "@/components/layout/UserMenu";
import { AppNav } from "@/components/layout/AppNav";
import { MeProvider } from "@/components/layout/MeProvider";
import { FeedbackWidget } from "@/components/feedback/FeedbackWidget";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { WelcomeModal } from "@/components/layout/WelcomeModal";

/**
 * Barra superior unificada de la app.
 *
 * @returns el header con wordmark, accesos a módulos, país y menú de usuario
 */
export function AppHeader(): JSX.Element {
  return (
    <MeProvider>
      {/* Envuelve en móvil para no desbordar en pantallas ≤375px */}
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3 sm:px-6">
        <Link
          href="/app"
          className="rounded-lg font-display text-lg font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Edubba — Inicio"
        >
          Edubba
        </Link>
        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
          {/* En móvil/tablet (< lg) AppNav es un hamburguesa que contiene TODO
              (navegación + cuenta, con país y conexión dentro de la cuenta).
              El UserMenu standalone solo se muestra en escritorio, donde la
              navegación va en línea. */}
          <AppNav />
          <span className="hidden lg:flex">
            <UserMenu />
          </span>
        </div>
      </header>
      {/* Modal de bienvenida — una vez por usuario/navegador (incluye aviso de uso) */}
      <WelcomeModal />
      {/* Banner de cuenta demo — visible solo para emails en DEMO_EMAILS */}
      <DemoBanner />
      {/* Widget global de feedback — visible en todas las páginas con AppHeader */}
      <FeedbackWidget />
    </MeProvider>
  );
}
