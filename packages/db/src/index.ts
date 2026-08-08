import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseDbEnv } from "./env";

export { parseDbEnv, type DbEnv } from "./env";

/**
 * Crea un cliente Supabase tipado a partir de variables de entorno validadas.
 *
 * Usa la service-role key si está disponible (entornos server-side como la API
 * NestJS); de lo contrario cae a la anon key. Nunca exponer la service-role key
 * al cliente del navegador.
 *
 * @param source objeto de entorno (por defecto process.env)
 * @returns instancia de SupabaseClient lista para usar
 * @throws ZodError si la configuración de entorno es inválida
 */
export function createSupabaseClient(
  source: NodeJS.ProcessEnv = process.env,
): SupabaseClient {
  const env = parseDbEnv(source);
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_ANON_KEY;
  return createClient(env.SUPABASE_URL, key, {
    auth: { persistSession: false },
  });
}
