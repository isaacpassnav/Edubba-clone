"use client";

/**
 * Botón de cierre de sesión para la página de configuración.
 *
 * Client Component: usa el browser client de Supabase para `signOut()` y muestra
 * el splash de marca durante la transición al login (consistente con el menú de
 * usuario del header).
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BrandSplash } from "@/components/layout/BrandSplash";

/**
 * Botón "Cerrar sesión" con splash de marca durante la salida.
 *
 * @returns el botón de logout
 */
export function SignOutButton(): JSX.Element {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = useCallback(async (): Promise<void> => {
    setSigningOut(true);
    const supabase = createClient();
    try {
      await supabase.auth.signOut();
    } finally {
      router.push("/login");
      router.refresh();
    }
  }, [router]);

  if (signingOut) {
    return <BrandSplash label="Cerrando sesión…" />;
  }

  return (
    <button
      type="button"
      onClick={() => void handleSignOut()}
      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text transition-colors hover:border-severity-severe/50 hover:text-severity-severe focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <LogOut aria-hidden="true" className="h-4 w-4" />
      Cerrar sesión
    </button>
  );
}
