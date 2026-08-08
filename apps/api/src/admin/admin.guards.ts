/**
 * Guards de autorización para el módulo de administración de Edubba.
 *
 * MODELO DE SEGURIDAD:
 *   Los guards aquí son una SEGUNDA capa de autorización (primera = SupabaseAuthGuard).
 *   Deben usarse SIEMPRE en combinación con SupabaseAuthGuard, que verifica la
 *   autenticidad del JWT. Estos guards verifican que el usuario autenticado tiene
 *   el flag de rol correspondiente en la BD (is_admin o is_reviewer).
 *
 *   POR QUÉ leemos el User de BD (no del JWT):
 *   Los flags is_admin e is_reviewer NO se incluyen en los claims del JWT de Supabase.
 *   Incluso si los incluyéramos, el JWT podría estar desactualizado (tiene un TTL de 1h).
 *   Leer de BD garantiza que un revocamiento de rol sea efectivo inmediatamente en
 *   la siguiente request, sin esperar a que el JWT expire.
 *
 *   DECISIÓN DE DISEÑO — Prisma directamente en guards:
 *   Los guards necesitan la fila User para verificar los flags. Inyectar PrismaService
 *   directamente (en lugar de UsersService) evita una dependencia circular y mantiene
 *   los guards simples. La query es `SELECT id, is_admin, is_reviewer FROM users WHERE id=$1`
 *   con PK lookup — costo mínimo, ya indexada.
 *
 * Exports:
 *   - AdminGuard: requiere is_admin = true (super admin).
 *   - ReviewerGuard: requiere is_admin = true O is_reviewer = true.
 */

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedRequest } from "../auth/auth.guard";

/**
 * Forma mínima de la fila User que necesitan los guards.
 */
interface UserRoleRow {
  is_admin: boolean;
  is_reviewer: boolean;
}

/**
 * Obtiene los flags de rol del usuario desde la BD.
 *
 * @param prisma instancia de PrismaService
 * @param userId auth.uid del usuario (PK de users)
 * @returns flags is_admin e is_reviewer, o null si el usuario no existe en BD
 */
async function fetchUserRoles(
  prisma: PrismaService,
  userId: string,
): Promise<UserRoleRow | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { is_admin: true, is_reviewer: true },
  });
}

/**
 * Guard de super admin.
 *
 * Requiere que el usuario autenticado tenga `is_admin = true` en la BD.
 * Solo los super admins pueden publicar y rechazar fichas.
 *
 * PRECONDICIÓN: SupabaseAuthGuard debe ejecutarse antes (adjunta `req.medexUser`).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verifica que el usuario tiene is_admin = true.
   *
   * @param context contexto de ejecución de NestJS
   * @returns true si es super admin
   * @throws ForbiddenException si no es admin o el usuario no existe en BD
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.medexUser.id;

    const roles = await fetchUserRoles(this.prisma, userId);

    if (roles === null) {
      throw new ForbiddenException(
        "Usuario no encontrado en la base de datos. Por favor inicia sesión de nuevo.",
      );
    }

    if (!roles.is_admin) {
      throw new ForbiddenException(
        "Acceso denegado: se requieren permisos de super administrador.",
      );
    }

    return true;
  }
}

/**
 * Guard de revisor.
 *
 * Permite el acceso si el usuario tiene `is_admin = true` O `is_reviewer = true`.
 * Los revisores médicos pueden leer fichas y guardar sugerencias, pero no publicar.
 * Los admins tienen acceso total (is_admin implica is_reviewer).
 *
 * PRECONDICIÓN: SupabaseAuthGuard debe ejecutarse antes (adjunta `req.medexUser`).
 */
@Injectable()
export class ReviewerGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verifica que el usuario tiene is_admin = true o is_reviewer = true.
   *
   * @param context contexto de ejecución de NestJS
   * @returns true si es admin o revisor
   * @throws ForbiddenException si no tiene ninguno de los roles
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.medexUser.id;

    const roles = await fetchUserRoles(this.prisma, userId);

    if (roles === null) {
      throw new ForbiddenException(
        "Usuario no encontrado en la base de datos. Por favor inicia sesión de nuevo.",
      );
    }

    if (!roles.is_admin && !roles.is_reviewer) {
      throw new ForbiddenException(
        "Acceso denegado: se requieren permisos de administrador o revisor médico.",
      );
    }

    return true;
  }
}
