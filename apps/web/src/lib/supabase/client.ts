"use client";

/**
 * Cliente Supabase para componentes del lado del navegador.
 *
 * Crea una instancia de `SupabaseClient` con `createBrowserClient` de
 * `@supabase/ssr`, que gestiona la sesión en las cookies del navegador y
 * mantiene la autenticación viva entre recargas sin configuración adicional.
 *
 * IMPORTANTE: llamar a esta función en el nivel raíz del módulo crea una
 * instancia por importación. En componentes React siempre usar en el cuerpo
 * o a través de un hook, no en el nivel del módulo, para no compartir estado
 * entre solicitudes.
 */

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/env";

/**
 * Crea y devuelve un cliente Supabase para el navegador.
 *
 * Reutiliza `env` validado con zod para garantizar que la URL y la anon key
 * están presentes en tiempo de ejecución.
 *
 * @returns instancia de `SupabaseClient` para uso en componentes cliente
 */
export function createClient(): SupabaseClient {
  return createBrowserClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}
