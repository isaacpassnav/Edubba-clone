/**
 * Módulo de usuarios.
 *
 * Provee `UsersService` (provisioning + cuota) y `UsersController` (GET /me).
 * Exporta `UsersService` para que `DrugsModule` pueda inyectarlo y aplicar la
 * cuota de búsquedas sin importar el módulo completo.
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { UsersController } from "./users.controller";
import { QuotaController } from "./quota.controller";
import { UsersService } from "./users.service";

@Module({
  imports: [AuthModule],
  controllers: [UsersController, QuotaController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
