"use client";

/**
 * ConfigProfile — sección de edición de perfil colapsable en /config.
 *
 * Muestra el botón "Editar perfil" (outline teal) que expande inline el
 * formulario `AccountSettings` existente (nombre + email). La contraseña
 * vive en la sección Seguridad para no duplicar.
 *
 * Accesibilidad:
 *   - `aria-expanded` en el botón de toggle.
 *   - `aria-controls` apunta al id del panel.
 */

import { useState } from "react";
import { Pencil, ChevronUp } from "lucide-react";
import { AccountSettings } from "./AccountSettings";

/** Props del componente de perfil editable. */
interface ConfigProfileProps {
  /** Nombre completo inicial del usuario. */
  initialFullName: string;
  /** Email inicial del usuario. */
  initialEmail: string;
  /** Si es la cuenta demo, la edición queda deshabilitada. */
  isDemo: boolean;
}

/**
 * Botón "Editar perfil" que expande inline el formulario de AccountSettings.
 *
 * @param props datos iniciales y flag de cuenta demo
 * @returns el toggle + formulario de edición de perfil
 */
export function ConfigProfile({
  initialFullName,
  initialEmail,
  isDemo,
}: ConfigProfileProps): JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls="profile-edit-panel"
        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-primary bg-transparent px-4 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {open ? (
          <>
            <ChevronUp aria-hidden="true" className="h-4 w-4" />
            Cerrar edición
          </>
        ) : (
          <>
            <Pencil aria-hidden="true" className="h-4 w-4" />
            Editar perfil
          </>
        )}
      </button>

      {open && (
        <div
          id="profile-edit-panel"
          className="mt-4"
          aria-label="Formulario de edición de perfil"
        >
          {/* AccountSettings existente — solo sección Cuenta (nombre/email).
              La contraseña se muestra en la sección Seguridad para evitar duplicar. */}
          <AccountSettings
            initialFullName={initialFullName}
            initialEmail={initialEmail}
            isDemo={isDemo}
          />
        </div>
      )}
    </div>
  );
}
