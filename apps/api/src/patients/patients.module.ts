/**
 * Módulo de Pacientes (EHR-lite, Fase 2).
 *
 * Expone los endpoints autenticados de gestión de pacientes del clínico:
 *   POST   /api/patients
 *   GET    /api/patients
 *   GET    /api/patients/:id
 *   PATCH  /api/patients/:id
 *   POST   /api/patients/:id/archive
 *
 * Consume PrismaService (PrismaModule global). El guard de módulo
 * (MentalHealthModuleGuard) se registra como provider para que NestJS lo
 * inyecte con PrismaService.
 */

import { Module } from "@nestjs/common";
import { PatientsController } from "./patients.controller";
import { PatientsService } from "./patients.service";
import { SessionNotesController } from "./session-notes.controller";
import { SessionNotesService } from "./session-notes.service";
import { ScaleMeasurementsController } from "./scale-measurements.controller";
import { ScaleMeasurementsService } from "./scale-measurements.service";
import { MentalHealthModuleGuard } from "./patient.guard";

@Module({
  controllers: [
    PatientsController,
    SessionNotesController,
    ScaleMeasurementsController,
  ],
  providers: [
    PatientsService,
    SessionNotesService,
    ScaleMeasurementsService,
    MentalHealthModuleGuard,
  ],
})
export class PatientsModule {}
