/**
 * Controlador del Libro de Reclamaciones Virtual (INDECOPI).
 *
 * ENDPOINTS PÚBLICOS (sin SupabaseAuthGuard):
 *   - POST /api/complaints  — registra un reclamo/queja y devuelve la constancia.
 *   - GET  /api/complaints/:codigo — consulta el estado de un reclamo por código.
 *
 * Por qué estos endpoints son públicos:
 *   El Código de Protección al Consumidor (Ley 29571) exige que el libro de
 *   reclamaciones sea accesible a cualquier consumidor sin necesidad de cuenta
 *   o autenticación. Obligar al usuario a registrarse antes de poder reclamar
 *   sería una barrera ilegal según INDECOPI.
 *
 * RATE LIMITING:
 *   Se aplica un límite más estricto que el global (10 req/min por IP) para
 *   mitigar spam del formulario público. El throttle global de AppModule ya
 *   cubre 100 req/min; aquí lo sobreescribimos a 10/min porque el formulario
 *   solo necesita enviarse una vez por incidente.
 *
 * VALIDACIÓN:
 *   El body se parsea con zod (createComplaintSchema). Si el parse falla, se
 *   lanza BadRequestException con el primer error descriptivo de zod.
 *   No se usa ValidationPipe de NestJS (evita el gotcha de class-validator).
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ZodError } from "zod";
import type { ComplaintReceipt } from "@medex/types";
import { ComplaintsService } from "./complaints.service";
import { createComplaintSchema } from "./complaints.dto";

/**
 * Longitud máxima del parámetro `codigo` para prevenir payloads gigantes
 * en el path (el formato Edubba-AAAA-NNNNNN tiene siempre 18 chars; 50 es amplio).
 */
const MAX_CODIGO_LENGTH = 50;

@ApiTags("complaints")
@Controller("complaints")
export class ComplaintsController {
  constructor(private readonly complaintsService: ComplaintsService) {}

  /**
   * Registra un nuevo reclamo o queja en el Libro de Reclamaciones Virtual.
   *
   * Endpoint PÚBLICO (sin autenticación) — requerido por la Ley 29571 y la
   * resolución INDECOPI sobre libros de reclamaciones virtuales.
   *
   * El body se valida con zod antes de pasar al servicio. Si la validación
   * falla, se devuelve 400 con el primer mensaje de error descriptivo.
   * Si el registro es exitoso, se devuelve 201 con la constancia del reclamo.
   *
   * Rate limit: 10 req/min por IP (más restrictivo que el global de 100/min),
   * porque el formulario solo necesita enviarse una vez por incidente y el
   * exceso es casi siempre spam o abuso automatizado.
   *
   * @param body body crudo de la petición (validado con zod internamente)
   * @returns la constancia del reclamo (codigo, created_at, status)
   * @throws BadRequestException si el body no pasa la validación zod
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({
    summary:
      "Registra un reclamo o queja en el Libro de Reclamaciones Virtual (INDECOPI). Endpoint público.",
  })
  async create(@Body() body: unknown): Promise<ComplaintReceipt> {
    // Parseo con zod — nunca `any`. Si el parse falla, ZodError contiene
    // la lista de errores con paths y mensajes descriptivos.
    const parsed = createComplaintSchema.safeParse(body);
    if (!parsed.success) {
      // Se extrae el primer error de la lista para el mensaje HTTP.
      // ZodError.issues[0] siempre existe cuando success === false.
      const firstIssue = (parsed.error as ZodError).issues[0];
      const message =
        firstIssue !== undefined
          ? firstIssue.message
          : "El cuerpo de la petición no es válido.";
      throw new BadRequestException(message);
    }

    return this.complaintsService.create(parsed.data);
  }

  /**
   * Consulta el estado de un reclamo por su código correlativo.
   *
   * Endpoint PÚBLICO (sin autenticación). Solo devuelve codigo, created_at y
   * status — nunca datos personales del reclamante (nombre, email, documento).
   * Esto es intencional: el código es el "ticket" público del reclamo.
   *
   * @param codigo correlativo del reclamo (formato Edubba-AAAA-NNNNNN)
   * @returns la constancia del reclamo (sin PII)
   * @throws BadRequestException si el código supera la longitud máxima permitida
   * @throws NotFoundException si no existe un reclamo con ese código
   */
  @Get(":codigo")
  @ApiOperation({
    summary:
      "Consulta el estado de un reclamo/queja por su código correlativo. Endpoint público. " +
      "Solo devuelve codigo, created_at y status (nunca datos personales).",
  })
  async findByCodigo(
    @Param("codigo") codigo: string,
  ): Promise<ComplaintReceipt> {
    // Sanitización básica del path param: evita payloads exageradamente largos.
    const sanitized = codigo.trim();
    if (sanitized.length === 0 || sanitized.length > MAX_CODIGO_LENGTH) {
      throw new BadRequestException(
        `El parámetro 'codigo' debe ser un string no vacío de hasta ${MAX_CODIGO_LENGTH} caracteres.`,
      );
    }

    return this.complaintsService.findByCodigo(sanitized);
  }
}
