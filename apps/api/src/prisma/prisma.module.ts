import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";

/**
 * Módulo global que provee `PrismaService`.
 *
 * Marcado como `@Global` para que cualquier módulo de la API pueda inyectar
 * `PrismaService` sin reimportar este módulo en cada uno.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
