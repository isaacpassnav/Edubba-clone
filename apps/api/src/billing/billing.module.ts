/**
 * Módulo de facturación Culqi.
 *
 * Agrupa BillingController y BillingService. Consume PrismaService vía el
 * PrismaModule global (@Global) y UsersModule para ensureUser.
 *
 * El cron de expiración (expireSubscriptions) requiere que ScheduleModule esté
 * registrado en AppModule (ScheduleModule.forRoot()).
 */

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { UsersModule } from "../users/users.module";
import { BillingController } from "./billing.controller";
import { BillingService } from "./billing.service";

@Module({
  imports: [AuthModule, UsersModule],
  controllers: [BillingController],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
