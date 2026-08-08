/**
 * Decorador de parámetro `@CurrentAuth()`.
 *
 * Extrae `req.medexUser` (MedexAuthClaims) del contexto HTTP y lo inyecta
 * directamente como parámetro del handler del controlador.
 *
 * Uso:
 *   @Get('me')
 *   @UseGuards(SupabaseAuthGuard)
 *   async getMe(@CurrentAuth() auth: MedexAuthClaims) { ... }
 *
 * Seguridad: solo funciona si el guard `SupabaseAuthGuard` ya adjuntó
 * `medexUser`; de lo contrario devuelve `undefined` (el guard habría lanzado 401
 * antes de llegar al handler).
 */

import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AuthenticatedRequest } from "./auth.guard";
import type { MedexAuthClaims } from "./jwt.util";

/**
 * Inyecta los claims del usuario autenticado en el parámetro del handler.
 *
 * @returns MedexAuthClaims — { id, email, full_name } del token verificado
 */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): MedexAuthClaims => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.medexUser;
  },
);
