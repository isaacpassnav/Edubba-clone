/**
 * Guard de autenticación Supabase para NestJS.
 *
 * Lee el header `Authorization: Bearer <token>`, verifica la firma asimétrica
 * (ES256) contra el JWKS del proyecto Supabase y adjunta `req.medexUser`
 * (MedexAuthClaims) al request.
 *
 * Seguridad:
 * - La clave pública del JWKS se cachea (jose) tras la primera descarga, así que
 *   el coste de red se amortiza y la verificación posterior es local.
 * - Nunca se loguea el token completo; solo claims no sensibles.
 * - Si falta el header o el token es inválido → 401 explícito.
 */

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { loadApiEnv } from "../env";
import { verifySupabaseJwt, type MedexAuthClaims } from "./jwt.util";

/**
 * Forma mínima del objeto Request de Express que usamos en el guard.
 * Se declara aquí en lugar de importar de 'express' para no requerir
 * @types/express como dependencia directa (viene transitivamente con
 * @nestjs/platform-express).
 * Se usa en lugar de `any` para cumplir TypeScript estricto (CLAUDE.md).
 */
export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  medexUser: MedexAuthClaims;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  /**
   * Verifica el JWT del header `Authorization` y adjunta `medexUser` al request.
   *
   * @param context - contexto de ejecución de NestJS
   * @returns `true` si el token es válido; nunca retorna `false` (lanza 401)
   * @throws UnauthorizedException si falta el header o el token es inválido
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const rawAuthHeader = request.headers["authorization"];
    // El header puede llegar como string o string[]; tomamos solo el primer valor.
    const authHeader = Array.isArray(rawAuthHeader)
      ? rawAuthHeader[0]
      : rawAuthHeader;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException(
        "Se requiere el header Authorization: Bearer <token>.",
      );
    }

    const token = authHeader.slice(7); // Elimina "Bearer "
    if (!token) {
      throw new UnauthorizedException("El Bearer token está vacío.");
    }

    // Cargamos la URL del proyecto desde el env validado para construir el JWKS.
    const { SUPABASE_URL } = loadApiEnv();

    const claims = await verifySupabaseJwt(token, SUPABASE_URL);
    request.medexUser = claims;

    return true;
  }
}
