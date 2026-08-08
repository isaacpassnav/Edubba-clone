/**
 * Módulo de Fichas de Vacunas — MEDEX.
 *
 * Expone los endpoints:
 *   GET /api/vaccines           → listado slim de vacunas publicadas.
 *   GET /api/vaccines/:vaccineKey → ficha completa de una vacuna publicada.
 *
 * DEPENDENCIAS:
 *   - AuthModule: exporta SupabaseAuthGuard y BanGuard (requeridos para @UseGuards).
 *   - PrismaModule: global (@Global), provee PrismaService sin necesidad de
 *     importarlo aquí (igual que VaccinationModule, DrugsModule, FeedbackModule).
 *   - VaccinesService: singleton con caché en memoria del listado.
 *     El ciclo de vida de NestJS garantiza una sola instancia por proceso.
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { VaccinesController } from "./vaccines.controller";
import { VaccinesService } from "./vaccines.service";

@Module({
  imports: [
    // AuthModule exporta SupabaseAuthGuard y BanGuard, necesarios para @UseGuards en el controller.
    AuthModule,
  ],
  controllers: [VaccinesController],
  providers: [VaccinesService],
})
export class VaccinesModule {}
