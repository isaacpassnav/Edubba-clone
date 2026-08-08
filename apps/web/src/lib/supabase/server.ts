/**
 * Cliente Supabase para Server Components y Route Handlers.
 *
 * Crea una instancia de `SupabaseClient` con `createServerClient` de
 * `@supabase/ssr`, leyendo y escribiendo cookies mediante la API de
 * `next/headers`. Esto permite que el servidor refresque los tokens de sesión
 * automáticamente y que los Server Components lean el usuario autenticado.
 *
 * Debe llamarse DENTRO de un Server Component o Route Handler
 * (donde `cookies()` de `next/headers` esté disponible).
 */

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/env";

/**
 * Crea y devuelve un cliente Supabase para el servidor (Server Components,
 * Route Handlers). Lee y escribe cookies de sesión a través de `next/headers`.
 *
 * @returns instancia de `SupabaseClient` con acceso a la sesión del servidor
 */
export function createClient(): SupabaseClient {
  const cookieStore = cookies();

  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        /**
         * Lee todas las cookies de la solicitud actual.
         * @returns arreglo de pares nombre/valor de cookies
         */
        getAll() {
          return cookieStore.getAll();
        },
        /**
         * Escribe o actualiza cookies de sesión en la respuesta.
         * El intento puede fallar si los headers ya fueron enviados (Server
         * Component de solo lectura); se ignora silenciosamente porque el
         * middleware se encarga de refrescar la sesión antes del render.
         *
         * @param cookiesToSet lista de cookies con nombre, valor y opciones
         */
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Ignorado: el middleware ya refrescó la sesión.
            // Un Server Component no puede mutar las cookies de la respuesta.
          }
        },
      },
    },
  );
}
