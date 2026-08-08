/**
 * Módulo del Libro de Reclamaciones Virtual (INDECOPI).
 *
 * Expone los endpoints públicos:
 *   - POST /api/complaints    — registrar un reclamo/queja
 *   - GET  /api/complaints/:codigo — consultar el estado
 *
 * No importa AuthModule ni UsersModule porque los endpoints son públicos
 * (sin SupabaseAuthGuard). Consume PrismaService del PrismaModule global.
 */

import { Module } from "@nestjs/common";
import { ComplaintsController } from "./complaints.controller";
import { ComplaintsService } from "./complaints.service";

@Module({
  controllers: [ComplaintsController],
  providers: [ComplaintsService],
})
export class ComplaintsModule {}
