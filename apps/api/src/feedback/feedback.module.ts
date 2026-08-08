/**
 * Módulo de Feedback / Soporte in-app de Edubba.
 *
 * Expone los endpoints:
 *   POST   /api/feedback        — usuario autenticado envía feedback
 *   GET    /api/feedback        — admin lista todos los feedbacks
 *   PATCH  /api/feedback/:id    — admin actualiza estado del feedback
 *
 * DEPENDENCIAS:
 *   - AuthModule: exporta SupabaseAuthGuard, usado en el POST.
 *   - AdminGuard: provisto aquí (igual que en AdminModule) para los endpoints
 *     de lectura/escritura del panel admin. AdminGuard requiere PrismaService,
 *     que está disponible globalmente via PrismaModule (importado en AppModule).
 *   - PrismaModule es global — FeedbackService recibe PrismaService por inyección
 *     de dependencias sin necesidad de importarlo explícitamente aquí.
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminGuard } from "../admin/admin.guards";
import { FeedbackController } from "./feedback.controller";
import { FeedbackService } from "./feedback.service";

@Module({
  imports: [
    // AuthModule exporta SupabaseAuthGuard, necesario para el POST /api/feedback.
    AuthModule,
  ],
  controllers: [FeedbackController],
  providers: [
    FeedbackService,
    // AdminGuard se provee aquí para los endpoints GET y PATCH (admin-only).
    // Requiere PrismaService (disponible globalmente vía PrismaModule en AppModule).
    AdminGuard,
  ],
})
export class FeedbackModule {}
