// Sentry debe inicializarse ANTES de cualquier otro import (incluido reflect-metadata).
// Ver apps/api/src/instrument.ts para el detalle y la excepción a la regla de process.env.
import "./instrument";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { parseTrustProxy } from "./common/trust-proxy.util";
import { loadApiEnv } from "./env";

/**
 * Carga apps/api/.env en process.env (NestJS no lo hace solo). Debe ejecutarse
 * antes de instanciar Prisma, que lee DATABASE_URL del entorno. Tolerante a que
 * el archivo no exista (en producción las vars vienen del entorno del host).
 */
function loadDotEnv(): void {
  try {
    process.loadEnvFile();
  } catch {
    // Sin .env: se asume que las variables ya están en el entorno.
  }
}

/**
 * Punto de entrada de la API Edubba. Valida el entorno, aplica seguridad HTTP,
 * habilita CORS para la web y publica la documentación Swagger en /docs
 * (solo fuera de producción).
 */
async function bootstrap(): Promise<void> {
  loadDotEnv();
  const env = loadApiEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // SEGURIDAD (CRÍTICO) — trust proxy:
  //   Define cómo Express resuelve la IP del cliente (req.ip) detrás del edge de
  //   Koyeb. Configurable vía TRUST_PROXY (ver env.ts). Default conservador =
  //   false (no confiar). El valor correcto en prod se confirma con /api/debug/ip.
  //   Toda la defensa por IP (cuota demo por IP, ban de IP) depende de esto.
  const trustProxy = parseTrustProxy(env.TRUST_PROXY);
  app.set("trust proxy", trustProxy);

  // Habilita shutdown hooks para que Sentry pueda hacer flush de eventos
  // pendientes antes de que el proceso se detenga (SIGTERM en Koyeb/Docker).
  app.enableShutdownHooks();

  // SEGURIDAD: helmet establece cabeceras HTTP seguras por defecto
  // (X-Content-Type-Options, X-Frame-Options, HSTS, etc.) con una sola línea.
  // Se aplica antes de cualquier otra configuración para que cubra todos los endpoints.
  app.use(helmet());

  app.enableCors({ origin: env.CORS_ORIGIN });

  // Prefijo global: las rutas de la API quedan bajo /api (p.ej. /api/drugs/search),
  // que es lo que espera la web. Swagger se monta aparte en /docs (no se ve afectado).
  app.setGlobalPrefix("api");

  // ValidationPipe global: rechaza propiedades no declaradas en los DTOs (whitelist)
  // y transforma los tipos (string → number, etc.). Previene mass-assignment y
  // facilita la validación de entradas sin decorar cada handler individualmente.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );

  // Filtro global de excepciones: en producción oculta stack traces y mensajes
  // internos de Prisma al cliente (responde mensaje genérico); en desarrollo
  // incluye el mensaje del error para facilitar el debugging. Siempre loguea
  // el error completo en el servidor.
  app.useGlobalFilters(new AllExceptionsFilter());

  // Swagger: solo disponible fuera de producción para no exponer la superficie
  // de la API a usuarios anónimos en el entorno productivo.
  if (env.NODE_ENV !== "production") {
    const config = new DocumentBuilder()
      .setTitle("Edubba API")
      .setDescription("Referencia farmacológica inteligente — Fase 1")
      .setVersion("0.1.0")
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup("docs", app, document);
  }

  // 0.0.0.0 para que sea accesible dentro de un contenedor (Koyeb/Docker).
  // El PORT lo inyecta la plataforma de deploy; localmente cae al default (3001).
  await app.listen(env.PORT, "0.0.0.0");
  // eslint-disable-next-line no-console
  console.log(
    `Edubba API escuchando en :${env.PORT} (trust proxy=${String(trustProxy)})`,
  );
}

void bootstrap();
