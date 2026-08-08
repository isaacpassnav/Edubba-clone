import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { UsersModule } from "../users/users.module";
import { DrugsController } from "./drugs.controller";
import { DrugsService } from "./drugs.service";

/**
 * Módulo de medicamentos: expone búsqueda (`/drugs/search`) y ficha (`/drugs/:id`).
 * Consume `PrismaService` desde el `PrismaModule` global.
 * Importa `AuthModule` para `SupabaseAuthGuard` y `UsersModule` para la cuota.
 */
@Module({
  imports: [AuthModule, UsersModule],
  controllers: [DrugsController],
  providers: [DrugsService],
})
export class DrugsModule {}
