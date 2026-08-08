/**
 * Módulo de autenticación de Edubba.
 *
 * Exporta `SupabaseAuthGuard` y `BanGuard` para que otros módulos los puedan inyectar.
 * `BanGuard` requiere `PrismaService` que llega vía `PrismaModule` global.
 * No registra controladores propios: la autenticación es transversal.
 */

import { Module } from "@nestjs/common";
import { SupabaseAuthGuard } from "./auth.guard";
import { BanGuard } from "./ban.guard";

@Module({
  providers: [SupabaseAuthGuard, BanGuard],
  exports: [SupabaseAuthGuard, BanGuard],
})
export class AuthModule {}
