/**
 * Módulo de solicitudes de prueba (demo-requests) de Edubba.
 *
 * Expone los endpoints:
 *   POST   /api/demo-requests      — PÚBLICO. Captura un lead del formulario.
 *   GET    /api/demo-requests      — admin. Lista solicitudes.
 *   PATCH  /api/demo-requests/:id  — admin. Actualiza el status de un lead.
 *
 * DEPENDENCIAS:
 *   - AuthModule: exporta SupabaseAuthGuard, necesario para los endpoints de admin.
 *   - AdminGuard: provisto aquí (igual que en FeedbackModule) para los endpoints
 *     de lectura/escritura del panel. AdminGuard requiere PrismaService,
 *     que está disponible globalmente vía PrismaModule (importado en AppModule).
 *   - PrismaModule es global — DemoRequestsService recibe PrismaService por
 *     inyección de dependencias sin necesidad de importarlo explícitamente aquí.
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminGuard } from "../admin/admin.guards";
import { DemoRequestsController } from "./demo-requests.controller";
import { DemoRequestsService } from "./demo-requests.service";

@Module({
  imports: [
    // AuthModule exporta SupabaseAuthGuard, necesario para GET y PATCH (admin).
    AuthModule,
  ],
  controllers: [DemoRequestsController],
  providers: [
    DemoRequestsService,
    // AdminGuard se provee aquí para los endpoints GET y PATCH (admin-only).
    // Requiere PrismaService (disponible globalmente vía PrismaModule en AppModule).
    AdminGuard,
  ],
})
export class DemoRequestsModule {}
