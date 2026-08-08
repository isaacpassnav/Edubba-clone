/**
 * Helpers de autorización a nivel de módulo — server-only.
 *
 * `requireModuleAccess` centraliza el patrón de gate que antes vivía
 * en cada layout de módulo. Lo importan los layouts server de `/escalas`
 * y `/psicofarmacos` (y cualquier módulo futuro).
 *
 * Lógica (fail-closed):
 *   1. Crea el server client de Supabase y obtiene la sesión de las cookies.
 *   2. Sin sesión → redirect a `/login`.
 *   3. Llama a `GET /api/me` con el Bearer token para obtener los módulos
 *      activos del usuario (fuente de verdad en el backend).
 *   4. Si el módulo solicitado no está en la lista, o si el fetch falla
 *      por cualquier razón → redirect a `/app` (denegar, nunca filtrar).
 */

import { redirect } from "next/navigation";
import type { MedexModule, MeResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";

/**
 * Verifica que el usuario autenticado tenga acceso al módulo indicado.
 *
 * Debe llamarse en un server component o server action — nunca en el cliente.
 * Si la verificación falla, lanza una redirección (no retorna).
 *
 * @param module identificador del módulo a verificar (ej. `"mental_health"`)
 * @returns Promise que resuelve void cuando el acceso está garantizado
 * @throws redirige a `/login` (sin sesión) o a `/app` (sin acceso al módulo)
 */
export async function requireModuleAccess(module: MedexModule): Promise<void> {
  // 1. Sesión desde las cookies del servidor.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Consulta /api/me para obtener los módulos activos (fuente de verdad).
  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  let hasAccess = false;

  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Accept: "application/json",
      },
      // Sin caché: el gate debe ser siempre fresco (cambios de plan en tiempo real).
      cache: "no-store",
    });

    if (response.ok) {
      const me = (await response.json()) as MeResponse;
      hasAccess = me.modules.includes(module);
    }
  } catch {
    // Error de red → denegar acceso (fail-closed: la seguridad no se negocia).
    hasAccess = false;
  }

  if (!hasAccess) {
    redirect("/app");
  }
}

/**
 * Indica si un perfil corresponde a un plan de pago o a personal de la
 * plataforma (staff) — es decir, NO es un plan básico (estudiante o trial
 * expirado). Fuente única de la regla "profesional en adelante".
 *
 * Ven el contenido: plan `profesional`, plan `ilimitado`, trial ACTIVO
 * (`is_trial`), super admin o médico revisor. No lo ven: `estudiante` y trial
 * expirado.
 *
 * @param me perfil del usuario (respuesta de `/api/me`)
 * @returns `true` si tiene acceso de pago/staff
 */
export function isPaidOrStaff(
  me: Pick<MeResponse, "plan" | "is_trial" | "is_admin" | "is_reviewer">,
): boolean {
  return (
    me.plan === "profesional" ||
    me.plan === "ilimitado" ||
    me.is_trial ||
    me.is_admin ||
    me.is_reviewer
  );
}

/**
 * Gate server-only para secciones de pago (ej. Diagnósticos): exige un plan de
 * pago, trial activo, o rol admin/revisor. Fail-closed.
 *
 * @returns Promise que resuelve void cuando el acceso está garantizado
 * @throws redirige a `/login` (sin sesión) o a `/app` (plan básico / error)
 */
export async function requirePaidAccess(): Promise<void> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  let allowed = false;

  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (response.ok) {
      const me = (await response.json()) as MeResponse;
      allowed = isPaidOrStaff(me);
    }
  } catch {
    allowed = false; // fail-closed
  }

  if (!allowed) {
    redirect("/app");
  }
}

/**
 * Gate server-only de BETA INTERNA: exige rol admin o revisor. Usado por el
 * módulo de Pacientes (EHR-lite) mientras está en implementación (backups,
 * retención NTS 139, aspectos legales). Fail-closed.
 *
 * @returns Promise que resuelve void cuando el acceso está garantizado
 * @throws redirige a `/login` (sin sesión) o a `/app` (no es staff / error)
 */
export async function requireStaffAccess(): Promise<void> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  let allowed = false;

  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (response.ok) {
      const me = (await response.json()) as MeResponse;
      allowed = me.is_admin || me.is_reviewer;
    }
  } catch {
    allowed = false; // fail-closed
  }

  if (!allowed) {
    redirect("/app");
  }
}
