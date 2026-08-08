/**
 * Guard de ban temporal por cuenta (anti-scraping).
 *
 * Debe ejecutarse DESPUÉS de `SupabaseAuthGuard` (que establece `req.medexUser`).
 * En NestJS, los guards se ejecutan en el orden en que se declaran en `@UseGuards`.
 *
 * DISEÑO:
 *   - Lee `users.banned_until` de la BD usando el auth.uid del request (PK indexado).
 *   - Si `banned_until` está en el futuro → 403 con mensaje genérico.
 *   - Si `banned_until` es null o ya expiró → deja pasar (ban cumplido).
 *
 * MENSAJE GENÉRICO (403):
 *   No incluye detalles técnicos (duración, motivo exacto) para no ayudar al
 *   bot a calibrar su estrategia. El usuario legítimo puede contactar soporte.
 *
 * PERFORMANCE:
 *   La consulta usa el PK (`id`) que está indexado → < 1 ms en Postgres.
 *   Se acepta el overhead de 1 query adicional porque el ban es raro en usuarios
 *   legítimos y crítico para la seguridad ante bots.
 */

import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedRequest } from "./auth.guard";

@Injectable()
export class BanGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Rechaza la petición si la cuenta tiene un ban temporal activo.
   *
   * @param context - contexto de ejecución de NestJS
   * @returns `true` si la cuenta no está baneada
   * @throws ForbiddenException (403) si `banned_until` está en el futuro
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = req.medexUser;

    // Sin usuario autenticado: dejar pasar (SupabaseAuthGuard rechazará si aplica).
    if (!auth?.id) return true;

    const user = await this.prisma.user.findUnique({
      where: { id: auth.id },
      select: { banned_until: true },
    });

    // Cuenta baneada si banned_until existe y está en el futuro.
    if (user?.banned_until !== null && user?.banned_until !== undefined) {
      if (user.banned_until > new Date()) {
        throw new ForbiddenException(
          "Tu cuenta está temporalmente suspendida por actividad inusual. Inténtalo más tarde.",
        );
      }
    }

    return true;
  }
}
