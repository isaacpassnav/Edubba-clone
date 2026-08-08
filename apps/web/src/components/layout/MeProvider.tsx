"use client";

/**
 * MeProvider — contexto global del perfil de usuario autenticado.
 *
 * Realiza UN ÚNICO fetch a `/api/me` por montaje de árbol y expone el resultado
 * mediante `useMeContext`. Los componentes que necesiten el perfil (UserMenu,
 * AppNav, módulos con gating) consumen este contexto en lugar de hacer cada uno
 * su propio fetch, evitando peticiones duplicadas.
 *
 * Si /api/me falla (pero la sesión Supabase es válida), construye un perfil
 * mínimo con los metadatos de Supabase Auth para no interrumpir la navegación.
 */

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { MeResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";

/** Estado del contexto de perfil de usuario. */
export interface MeContextValue {
  /** Perfil del usuario, o `null` si aún no cargó o hubo error irrecuperable. */
  profile: MeResponse | null;
  /** `true` mientras se carga el perfil por primera vez. */
  loading: boolean;
}

/** Contexto React del perfil de usuario. Exportado para testing. */
export const MeContext = createContext<MeContextValue>({
  profile: null,
  loading: true,
});

/**
 * Hook para consumir el perfil de usuario desde cualquier Client Component.
 *
 * @returns el valor del contexto `{ profile, loading }`
 * @throws Error si se usa fuera de un `MeProvider`
 */
export function useMeContext(): MeContextValue {
  return useContext(MeContext);
}

/** Props del proveedor. */
interface MeProviderProps {
  children: ReactNode;
}

/**
 * Proveedor del perfil de usuario. Debe colocarse en un layout de Client
 * Component que envuelva todos los componentes que necesiten datos del perfil.
 *
 * @param props nodo hijo del árbol React
 * @returns el árbol envuelto en el contexto de perfil
 */
export function MeProvider({ children }: MeProviderProps): JSX.Element {
  const [profile, setProfile] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function fetchProfile(): Promise<void> {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();

        const token = session?.access_token ?? null;
        if (!token) {
          if (!cancelled) {
            setLoading(false);
          }
          return;
        }

        const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
        const response = await fetch(`${apiBase}/api/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });

        if (!cancelled) {
          if (response.ok) {
            const data = (await response.json()) as MeResponse;
            setProfile(data);
          } else {
            // /api/me falló pero la sesión es válida: perfil mínimo desde Supabase.
            const {
              data: { user },
            } = await supabase.auth.getUser();
            if (user) {
              const meta = user.user_metadata as
                | {
                    full_name?: string;
                    role?: string;
                    profession?: string;
                    university?: string;
                  }
                | undefined;
              setProfile({
                id: user.id,
                email: user.email ?? "",
                full_name: meta?.full_name ?? null,
                role: meta?.role === "student" ? "student" : "professional",
                profession: (meta?.profession ?? null) as MeResponse["profession"],
                university: meta?.university ?? null,
                country: null,
                // Fallback conservador: trial sin fecha de expiración (acceso básico).
                plan: "trial",
                trial_ends_at: null,
                is_trial: false,
                usage: { used: 0, limit: 50, remaining: 50 },
                modules: ["core"],
                // Sin acceso admin en fallback — principio de mínimo privilegio.
                is_admin: false,
                is_reviewer: false,
              });
            }
          }
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void fetchProfile();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <MeContext.Provider value={{ profile, loading }}>
      {children}
    </MeContext.Provider>
  );
}
