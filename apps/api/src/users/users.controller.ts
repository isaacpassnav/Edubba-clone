/**
 * Controlador de usuarios.
 *
 * Expone `GET /api/me` — devuelve el perfil del usuario autenticado junto con
 * su uso del día actual y los módulos accesibles. Aprovisiona la fila en BD si
 * es la primera vez que el usuario llama a la API (post-signup).
 */

import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  accessibleModules,
  effectivePlan,
  type MedexModule,
  type Profession,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { UsersService } from "./users.service";
import type { MeResponse as MeResponseType } from "@medex/types";

/**
 * Respuesta de GET /api/me.
 * Extiende el contrato definido en @medex/types (MeResponse) — se reexporta
 * aquí para uso interno del controlador sin duplicar la interfaz.
 */
export type MeResponse = MeResponseType;

@ApiTags("users")
@Controller("me")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * Devuelve el perfil del usuario autenticado, su cuota de búsquedas del día
   * y los módulos accesibles calculados server-side.
   *
   * TRIAL-AWARE:
   * - Calcula el plan efectivo con `effectivePlan(plan, trial_ends_at, nowMs)`.
   * - Usa el plan EFECTIVO para calcular módulos accesibles (trial activo = ilimitado).
   * - Devuelve `trial_ends_at` (ISO o null) y `is_trial` en la respuesta.
   *
   * El cálculo de `modules` usa `accessibleModules` de @medex/types, que es la
   * ÚNICA fuente de verdad del gating (plan + profesión → módulos). Calcularlo
   * aquí (API) y no solo en el cliente garantiza que la UI nunca muestre módulos
   * que el backend no autorizaría, y simplifica la lógica de la web.
   *
   * SEGURIDAD: el campo `plan` NUNCA se lee del JWT/user_metadata del cliente;
   * siempre proviene de la fila `users` en BD que solo puede modificar backoffice.
   *
   * @param auth - claims del JWT (inyectados por @CurrentAuth)
   * @returns perfil del usuario con uso diario y módulos accesibles
   */
  @Get()
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary:
      "Devuelve el perfil, la cuota y los módulos accesibles del usuario autenticado. Aprovisiona la fila en BD si no existe.",
  })
  async getMe(@CurrentAuth() auth: MedexAuthClaims): Promise<MeResponse> {
    const user = await this.usersService.ensureUser(auth);

    // Plan efectivo: trial activo → 'ilimitado'; en otro caso, el plan almacenado.
    // El plan_efectivo determina qué módulos se devuelven — no el plan almacenado.
    const trialEndsAtIso = user.trial_ends_at?.toISOString() ?? null;
    const eff = effectivePlan(
      user.plan as Parameters<typeof effectivePlan>[0],
      trialEndsAtIso,
      Date.now(),
    );

    const usage = await this.usersService.buildUsageResponse(
      user.id,
      user.plan,
      user.trial_ends_at,
      user.email,
    );

    // Módulos calculados con el plan EFECTIVO (no el almacenado).
    // Un trial activo da 'ilimitado' → todos los módulos visibles.
    //
    // BYPASS para roles de revisión: un super admin o médico revisor necesita
    // acceso a TODOS los módulos para poder inspeccionarlos en "Modo revisión"
    // (independientemente de su plan/profesión). Se calcula con plan 'ilimitado'.
    const moduleGatingPlan = user.is_admin || user.is_reviewer ? "ilimitado" : eff;
    const modules: MedexModule[] = accessibleModules(
      moduleGatingPlan,
      (user.profession ?? null) as Profession | null,
    );

    const trialFields = this.usersService.buildTrialFields(
      user.plan,
      user.trial_ends_at,
    );

    return {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: user.role as MeResponse["role"],
      profession: (user.profession ?? null) as MeResponse["profession"],
      university: user.university,
      country: user.country as MeResponse["country"],
      plan: user.plan as MeResponse["plan"],
      trial_ends_at: trialFields.trial_ends_at,
      is_trial: trialFields.is_trial,
      usage,
      modules,
      // Roles de administración — leídos de BD (nunca del JWT).
      // Default false para usuarios regulares (is_admin y is_reviewer son false por defecto).
      is_admin: user.is_admin,
      is_reviewer: user.is_reviewer,
    };
  }
}
