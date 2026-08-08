/**
 * Guard de acceso al módulo de pacientes (EHR-lite).
 *
 * SEGUNDA capa de autorización (la primera es SupabaseAuthGuard).
 *
 * ⚠️ BETA INTERNA (en implementación): por ahora SOLO admin y revisor acceden,
 * mientras se resuelven backups, retención (NTS 139 — 20 años) y aspectos
 * legales (Ley 29733). Cuando el módulo se libere a profesionales clínicos,
 * reactivar el gating por módulo `mental_health` (bloque comentado abajo).
 *
 * POR QUÉ se lee de BD (no del JWT): los roles no viajan en el JWT y pueden
 * cambiar entre emisiones del token. Mismo criterio que admin.guards.ts.
 *
 * PRECONDICIÓN: SupabaseAuthGuard debe ejecutarse antes (adjunta `req.medexUser`).
 */

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedRequest } from "../auth/auth.guard";

@Injectable()
export class MentalHealthModuleGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Verifica el acceso al módulo de pacientes.
   *
   * @param context contexto de ejecución de NestJS
   * @returns true si tiene acceso
   * @throws ForbiddenException si no tiene acceso o el usuario no existe en BD
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.medexUser.id;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        plan: true,
        profession: true,
        trial_ends_at: true,
        is_admin: true,
        is_reviewer: true,
      },
    });

    if (user === null) {
      throw new ForbiddenException(
        "Usuario no encontrado en la base de datos. Por favor inicia sesión de nuevo.",
      );
    }

    // BETA INTERNA: solo admin y revisor mientras el módulo está en implementación.
    if (user.is_admin || user.is_reviewer) {
      return true;
    }

    // ── Reactivar al liberar el módulo (acceso por plan + profesión clínica) ──
    // const trialEndsAtIso = user.trial_ends_at?.toISOString() ?? null;
    // const eff = effectivePlan(user.plan as Plan, trialEndsAtIso, Date.now());
    // if (canAccessModule(eff, (user.profession ?? null) as Profession | null, "mental_health")) {
    //   return true;
    // }

    throw new ForbiddenException(
      "El módulo de pacientes está en implementación; por ahora solo disponible para el equipo (administradores y revisores).",
    );
  }
}
