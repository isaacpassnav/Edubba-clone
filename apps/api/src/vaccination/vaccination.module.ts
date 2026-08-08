/**
 * Módulo de Calendario de Vacunación — MEDEX.
 *
 * Expone los endpoints GET /api/vaccination-schedule (calendario completo o
 * filtrado por ciclo de vida) y GET /api/vaccination-schedule/by-drug/:medDrugId
 * (entradas de un biológico específico).
 *
 * DEPENDENCIAS:
 *   - AuthModule: exporta SupabaseAuthGuard (requerido para @UseGuards).
 *   - PrismaModule: global (@Global), provee PrismaService sin necesidad de
 *     importarlo aquí (igual que en DrugsModule, FeedbackModule, etc.).
 *   - VaccinationService: singleton con caché en memoria del calendario.
 *     El ciclo de vida de NestJS garantiza una sola instancia por proceso.
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { VaccinationController } from "./vaccination.controller";
import { VaccinationService } from "./vaccination.service";

@Module({
  imports: [
    // AuthModule exporta SupabaseAuthGuard, necesario para @UseGuards en el controller.
    AuthModule,
  ],
  controllers: [VaccinationController],
  providers: [VaccinationService],
})
export class VaccinationModule {}
