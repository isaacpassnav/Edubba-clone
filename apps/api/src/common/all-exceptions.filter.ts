/**
 * Filtro global de excepciones para la API Edubba.
 *
 * SEGURIDAD — por qué esto es necesario:
 * Sin este filtro, NestJS puede propagar stack traces y mensajes internos de
 * Prisma al cliente en errores 500, exponiendo detalles de la BD (nombres de
 * tablas, queries, paths de archivos). En producción esto ayuda a un atacante.
 *
 * Comportamiento:
 * - HttpException (400, 401, 403, 404, 429, etc.): re-propaga el body original
 *   (son errores esperados con mensajes controlados por el desarrollador).
 * - Otros errores (errores de Prisma, errores inesperados): responde con un
 *   mensaje genérico en producción. En desarrollo incluye el mensaje del error
 *   para facilitar el debugging.
 * - Siempre loguea el error completo (con stack) en el servidor.
 */

import * as Sentry from "@sentry/nestjs";
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";

/** Forma del body de error estándar de la API. */
interface ErrorResponseBody {
  statusCode: number;
  message: string;
  error?: string;
  [key: string]: unknown;
}

@Injectable()
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  /**
   * Maneja todas las excepciones no capturadas en la cadena de handlers.
   *
   * @param exception - la excepción capturada (cualquier tipo)
   * @param host - contexto de argumentos de NestJS
   */
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isDev = process.env["NODE_ENV"] !== "production";

    if (exception instanceof HttpException) {
      // Excepciones controladas: propagar el status y body tal como los definió
      // el controlador (son mensajes intencionalmente expuestos al cliente).
      const status = exception.getStatus();
      const body = exception.getResponse();

      this.logger.warn(
        `[${request.method}] ${request.url} → HTTP ${status}: ${
          typeof body === "object" ? JSON.stringify(body) : String(body)
        }`,
      );

      response.status(status).json(body);
      return;
    }

    // Errores inesperados (errores de Prisma, bugs, etc.).
    // Loguear el stack completo en el servidor; NO enviarlo al cliente en producción.
    const message =
      exception instanceof Error ? exception.message : String(exception);
    const stack =
      exception instanceof Error ? exception.stack : undefined;

    this.logger.error(
      `[${request.method}] ${request.url} → Error inesperado: ${message}`,
      stack,
    );

    // SENTRY: capturar errores INESPERADOS (no HttpException) para triage proactivo.
    // Se hace ANTES de responder para garantizar que el evento se envía aunque el
    // proceso termine abruptamente. NO se envían datos del request (PII-safe):
    // el filtro captura solo la excepción; Sentry no adjunta headers ni body
    // porque instrument.ts deshabilitó esas colecciones (dataCollection).
    Sentry.captureException(exception);

    const responseBody: ErrorResponseBody = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: isDev
        ? `Error interno: ${message}`
        : "Ocurrió un error interno. Intenta nuevamente.",
    };

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(responseBody);
  }
}
