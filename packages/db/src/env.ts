import { z } from "zod";

/**
 * Esquema de variables de entorno para el acceso a datos (Supabase/Postgres).
 * Valida en tiempo de arranque — nunca leer process.env directo (ver CLAUDE.md).
 */
const dbEnvSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  DATABASE_URL: z.string().url().optional(),
});

export type DbEnv = z.infer<typeof dbEnvSchema>;

/**
 * Parsea y valida las variables de entorno de base de datos.
 * @param source objeto de entorno (por defecto process.env)
 * @returns variables validadas y tipadas
 * @throws ZodError si falta o es inválida alguna variable
 */
export function parseDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  return dbEnvSchema.parse(source);
}
