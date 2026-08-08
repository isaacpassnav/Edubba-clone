/**
 * Helper de sesión para el middleware de Next.js.
 *
 * `updateSession` crea un cliente Supabase conectado a las cookies de la
 * solicitud entrante y las de la respuesta saliente, y llama a
 * `getUser()` para que `@supabase/ssr` refresque el token de acceso cuando
 * sea necesario. El middleware principal importa esta función y decide la
 * redirección según la sesión devuelta.
 */

import { createServerClient } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { env } from "@/env";

/** Resultado de `updateSession`: la respuesta mutada y el usuario (o null). */
export interface UpdateSessionResult {
  /** Respuesta Next.js con las cookies de sesión actualizadas. */
  response: NextResponse;
  /** Usuario autenticado, o `null` si no hay sesión válida. */
  user: User | null;
}

/**
 * Refresca la sesión de Supabase en el middleware de Next.js.
 *
 * Crea un cliente temporal que lee las cookies de la solicitud (`request`) y
 * escribe en la respuesta (`response`). Al llamar a `supabase.auth.getUser()`
 * se renueva automáticamente el token de acceso si está a punto de vencer.
 *
 * @param request solicitud entrante del middleware
 * @returns la respuesta con cookies actualizadas y el usuario autenticado
 */
export async function updateSession(
  request: NextRequest,
): Promise<UpdateSessionResult> {
  // Arrancamos con la respuesta por defecto (pass-through).
  let response = NextResponse.next({ request });

  const supabase: SupabaseClient = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        /**
         * Lee todas las cookies de la solicitud entrante.
         * @returns arreglo de pares nombre/valor
         */
        getAll() {
          return request.cookies.getAll();
        },
        /**
         * Escribe las cookies actualizadas tanto en la solicitud como en la
         * respuesta para que estén disponibles en el render del servidor.
         *
         * @param cookiesToSet cookies a actualizar
         */
        setAll(cookiesToSet) {
          // Actualiza las cookies de la solicitud para el render downstream.
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          // Recrea la respuesta con la solicitud mutada.
          response = NextResponse.next({ request });
          // Propaga las cookies a la respuesta HTTP saliente.
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Refresca el token y obtiene el usuario. NO usar `getSession()`:
  // `getUser()` valida contra el servidor de Supabase y es la forma segura
  // de comprobar autenticación en el servidor.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { response, user };
}
