/**
 * Módulo de Diagnósticos CIE-11 (ICD-11) de Edubba.
 *
 * Expone el endpoint GET /api/diagnoses/search para buscar diagnósticos en
 * español contra la API pública de la OMS (id.who.int).
 *
 * DEPENDENCIAS:
 *   - AuthModule: exporta SupabaseAuthGuard, requerido para proteger el endpoint
 *     (solo usuarios autenticados pueden buscar diagnósticos).
 *   - DiagnosesService: singleton que cachea el token OAuth2 de la OMS en
 *     memoria. El ciclo de vida NestJS garantiza una sola instancia por proceso,
 *     lo que hace eficiente la caché del token (evita renovaciones innecesarias).
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DiagnosesController } from "./diagnoses.controller";
import { DiagnosesService } from "./diagnoses.service";

@Module({
  imports: [
    // AuthModule exporta SupabaseAuthGuard, necesario para @UseGuards en el controller.
    AuthModule,
  ],
  controllers: [DiagnosesController],
  providers: [DiagnosesService],
})
export class DiagnosesModule {}
