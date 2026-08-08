import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

/**
 * Servicio que envuelve el cliente Prisma generado en `@medex/db`.
 *
 * Extiende `PrismaClient` para inyectarlo en cualquier provider de NestJS.
 * Abre la conexión al arrancar el módulo (`onModuleInit`) y la cierra de forma
 * ordenada al apagar la app (`onModuleDestroy`) para evitar conexiones colgadas
 * contra Supabase.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  /**
   * Establece la conexión con la base de datos cuando NestJS inicializa el módulo.
   * @throws PrismaClientInitializationError si DATABASE_URL es inválida o la DB no responde
   */
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /**
   * Cierra la conexión con la base de datos al destruir el módulo (graceful shutdown).
   */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
