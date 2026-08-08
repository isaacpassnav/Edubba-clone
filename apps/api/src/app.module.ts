import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { SentryModule } from "@sentry/nestjs/setup";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { UserThrottlerGuard } from "./common/user-throttler.guard";
import { IpBanGuard } from "./auth/ip-ban.guard";
import { loadApiEnv } from "./env";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AdminModule } from "./admin/admin.module";
import { AuthModule } from "./auth/auth.module";
import { BillingModule } from "./billing/billing.module";
import { ComplaintsModule } from "./complaints/complaints.module";
import { DemoRequestsModule } from "./demo-requests/demo-requests.module";
import { DiagnosesModule } from "./diagnoses/diagnoses.module";
import { DrugsModule } from "./drugs/drugs.module";
import { VaccinationModule } from "./vaccination/vaccination.module";
import { VaccinesModule } from "./vaccines/vaccines.module";
import { FeedbackModule } from "./feedback/feedback.module";
import { PatientsModule } from "./patients/patients.module";
import { PrismaModule } from "./prisma/prisma.module";
import { UsersModule } from "./users/users.module";

@Module({
  imports: [
    /**
     * SentryModule.forRoot() — debe ser el PRIMER import para que Sentry pueda
     * registrar sus interceptores antes de que otros módulos procesen peticiones.
     * No añadimos SentryGlobalFilter porque ya existe AllExceptionsFilter con su
     * propia lógica de seguridad (oculta detalles en producción). La captura de
     * errores inesperados se hace directamente en AllExceptionsFilter.
     */
    SentryModule.forRoot(),
    /**
     * Rate limiting global con múltiples ventanas nombradas (burst / minute / hour).
     *
     * ARQUITECTURA DE VENTANAS:
     *   Se definen tres ventanas con TTL y límite independientes para cada una.
     *   El guard (`UserThrottlerGuard`, registrado como APP_GUARD) evalúa las
     *   TRES ventanas en cada request; un request falla si CUALQUIERA supera su límite.
     *   Los endpoints sensibles (search, interactions, diagnoses...) sobrescriben
     *   los límites con @Throttle(SENSITIVE_THROTTLE) — más estrictos que el global.
     *
     * KEYING POR USUARIO (ver UserThrottlerGuard):
     *   Los contadores se asocian al ID de cuenta (no a la IP), lo que permite
     *   límites independientes a usuarios del mismo consultorio (misma IP NAT).
     *   Fallback a IP para rutas públicas o tokens ausentes.
     *
     * STORAGE:
     *   In-memory (por proceso). En Fase 2 migrar a Upstash Redis para ventanas
     *   compartidas entre pods y que sobrevivan cold-starts de Koyeb.
     *
     * LÍMITES GLOBALES (todos los endpoints salvo los sensibles):
     *   burst:  THROTTLE_GLOBAL_BURST_LIMIT  req/s   (default 30)
     *   minute: THROTTLE_GLOBAL_MINUTE_LIMIT req/min (default 200)
     *   hour:   THROTTLE_GLOBAL_HOUR_LIMIT   req/hr  (default 2000)
     *
     * LÍMITES SENSIBLES (search, interactions, etc. vía @Throttle(SENSITIVE_THROTTLE)):
     *   burst:  THROTTLE_BURST_LIMIT  req/s   (default 6)
     *   minute: THROTTLE_MINUTE_LIMIT req/min (default 40)
     *   hour:   THROTTLE_HOUR_LIMIT   req/hr  (default 600)
     */
    ThrottlerModule.forRootAsync({
      /**
       * La fábrica se ejecuta durante NestFactory.create(), DESPUÉS de que
       * bootstrap() llama a loadDotEnv(), por lo que el entorno ya está cargado.
       */
      useFactory: () => {
        const env = loadApiEnv();
        return {
          throttlers: [
            /**
             * ventana burst (1 s): bloquea ráfagas instantáneas.
             * Un bot a 20 req/s es detenido antes del primer segundo.
             * Un clínico con debounce 350ms nunca supera 3-4 req/s.
             */
            {
              name: "burst",
              ttl: 1_000,
              limit: env.THROTTLE_GLOBAL_BURST_LIMIT,
            },
            /**
             * ventana minute (60 s): bloquea scraping sostenido.
             * 200 req/min en endpoints no sensibles es un techo generoso.
             * Los endpoints sensibles lo reducen a 40/min via @Throttle.
             */
            {
              name: "minute",
              ttl: 60_000,
              limit: env.THROTTLE_GLOBAL_MINUTE_LIMIT,
            },
            /**
             * ventana hour (3600 s): barrera de largo plazo.
             * 2000 req/hr permite flujos de trabajo intensivos legítimos.
             * Los endpoints sensibles lo reducen a 600/hr via @Throttle.
             */
            {
              name: "hour",
              ttl: 3_600_000,
              limit: env.THROTTLE_GLOBAL_HOUR_LIMIT,
            },
          ],
        };
      },
    }),
    /**
     * ScheduleModule: habilita los decoradores @Cron/@Interval/@Timeout en
     * cualquier provider del árbol de módulos. Requerido por el cron de
     * expiración de suscripciones en BillingService.
     */
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    UsersModule,
    DrugsModule,
    BillingModule,
    ComplaintsModule,
    DemoRequestsModule,
    DiagnosesModule,
    FeedbackModule,
    PatientsModule,
    AdminModule,
    VaccinationModule,
    VaccinesModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    /**
     * IpBanGuard como guard global (APP_GUARD) — PRIMERO en la cadena.
     *
     * Rechaza con 403 toda petición desde una IP baneada (banned_ips) ANTES de
     * gastar trabajo de throttle o auth. Opera sobre req.ip (no requiere JWT), así
     * que frena a un scraper aunque rote de cuenta demo. Lee de DB con caché en
     * memoria de TTL corto (IP_BAN_CACHE_TTL_MS) para no pegarle a la Nano en cada
     * request; la fuente de verdad es banned_ips (sobrevive cold-starts).
     *
     * DEPENDE de `trust proxy` (TRUST_PROXY) para ver la IP real del cliente.
     * Es complementario a BanGuard (ban por CUENTA, en DrugsController).
     */
    {
      provide: APP_GUARD,
      useClass: IpBanGuard,
    },
    /**
     * UserThrottlerGuard como guard global (APP_GUARD).
     *
     * Extiende ThrottlerGuard con keying por usuario:
     *   - Si req.medexUser.id está disponible → contador por cuenta.
     *   - Si hay Bearer token → extrae `sub` del JWT sin verificar (tracker estable).
     *   - Fallback → IP del cliente.
     *
     * Todos los controllers usan este guard implícitamente. Los controllers
     * pueden sobrescribir los límites con @Throttle(SENSITIVE_THROTTLE) para
     * endpoints que requieren protección adicional.
     *
     * NO reemplaza la cuota diaria (tryConsumeSearch en DB) ni el BanGuard:
     * son capas complementarias con distintas responsabilidades:
     *   - UserThrottlerGuard: ventanas cortas (seg/min/hr) → frena ráfagas
     *   - tryConsumeSearch: cuota diaria por plan → monetización y límite negocio
     *   - BanGuard: ban temporal por abuso repetido → protección sostenida
     */
    {
      provide: APP_GUARD,
      useClass: UserThrottlerGuard,
    },
  ],
})
export class AppModule {}
