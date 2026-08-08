/**
 * AdminModule — módulo NestJS del panel de revisión de fichas.
 *
 * Registra AdminController, AdminService y los guards de rol
 * (AdminGuard, ReviewerGuard). PrismaModule se importa para que los guards
 * puedan inyectar PrismaService (lectura de flags is_admin/is_reviewer).
 *
 * REGISTRO en AppModule:
 *   Este módulo se importa en AppModule para que sus rutas queden bajo el
 *   prefijo global '/api' de la aplicación. Los endpoints resultantes son:
 *     GET  /api/admin/reviews
 *     GET  /api/admin/reviews/:drugId
 *     PUT  /api/admin/reviews/:drugId/suggestion
 *     POST /api/admin/reviews/:drugId/publish
 *     POST /api/admin/reviews/:drugId/reject
 */

import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AdminController } from "./admin.controller";
import { AdminGuard } from "./admin.guards";
import { ReviewerGuard } from "./admin.guards";
import { AdminService } from "./admin.service";
import { ProposalsController } from "./proposals.controller";
import { ProposalsService } from "./proposals.service";

@Module({
  imports: [
    // PrismaModule expone PrismaService que usan AdminService y los guards.
    PrismaModule,
  ],
  controllers: [AdminController, ProposalsController],
  providers: [AdminService, ProposalsService, AdminGuard, ReviewerGuard],
})
export class AdminModule {}
