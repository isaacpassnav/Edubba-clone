/**
 * Servicio del Libro de Reclamaciones Virtual (INDECOPI).
 *
 * Responsabilidades:
 *   1. Generar el correlativo atómico (nextval de la secuencia Postgres).
 *   2. Insertar la queja/reclamo en la tabla `complaints`.
 *   3. Resolver el estado de un reclamo por su código correlativo.
 *
 * CORRELATIVO ATÓMICO — estrategia:
 *   Se obtiene el nextval de `complaint_correlativo_seq` usando `$queryRaw`.
 *   Esto garantiza unicidad incluso con requests concurrentes sin necesidad de
 *   locks o transacciones optimistas. nextval en Postgres es siempre monotónico
 *   y no retrocede en caso de rollback (correcto para un correlativo legal).
 *   Formato resultante: Edubba-{año en 4 dígitos}-{nextval con 6 dígitos, ceros a la izquierda}.
 *   Ejemplo: Edubba-2026-000001.
 *
 * SEGURIDAD:
 *   - Este servicio no autentica ni autoriza; esa responsabilidad es del controlador.
 *   - El GET de estado solo expone codigo + created_at + status (nunca PII).
 */

import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { ComplaintReceipt } from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import { escapeHtml, sendAdminNotification } from "../common/mail";
import type { CreateComplaintDto } from "./complaints.dto";

/**
 * Fila cruda devuelta por el SELECT de nextval sobre la secuencia.
 * Postgres devuelve `BigInt` para nextval en Node; se convierte a `number`
 * antes de formatear (el máximo práctico de la secuencia está muy por debajo
 * del límite seguro de Number.MAX_SAFE_INTEGER = 2^53 - 1).
 */
interface NextvalRow {
  nextval: bigint;
}

@Injectable()
export class ComplaintsService {
  private readonly logger = new Logger(ComplaintsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra un nuevo reclamo o queja en el Libro de Reclamaciones Virtual.
   *
   * Genera el correlativo de forma atómica con `nextval('complaint_correlativo_seq')`
   * de Postgres antes del INSERT, garantizando unicidad bajo carga concurrente.
   *
   * @param dto datos validados del reclamo/queja (tipo inferido del schema zod)
   * @returns la constancia del reclamo registrado (codigo, created_at, status)
   * @throws InternalServerErrorException (propagado por Prisma) si la DB no está disponible
   */
  async create(dto: CreateComplaintDto): Promise<ComplaintReceipt> {
    // Obtiene el siguiente valor de la secuencia atómica de Postgres.
    // nextval() no es afectado por rollbacks — si el INSERT posterior falla el
    // número se "consume" igual, lo cual es el comportamiento correcto para un
    // correlativo legal (no reutilizar números).
    const rows = await this.prisma.$queryRaw<NextvalRow[]>(
      Prisma.sql`SELECT nextval('complaint_correlativo_seq') AS nextval`,
    );

    // nextval() sobre una secuencia existente SIEMPRE devuelve exactamente una fila.
    // La comprobación defensiva evita un error TS2532 (strict mode: possibly undefined)
    // y convierte un fallo improbable en un error explícito en lugar de un NaN silencioso.
    const row = rows[0];
    if (row === undefined) {
      throw new Error(
        "No se pudo obtener el correlativo de la secuencia complaint_correlativo_seq. " +
        "Verifica que la secuencia exista en la base de datos (migración 0013).",
      );
    }

    // Genera el correlativo en formato Edubba-AAAA-NNNNNN.
    // padStart(6, '0') garantiza que números pequeños lleven ceros a la izquierda
    // (ej. 1 → '000001'), dando el formato legible exigido por INDECOPI.
    const year = new Date().getFullYear();
    // Conversión segura: BigInt → Number. El valor máximo práctico de la secuencia
    // está muy por debajo de Number.MAX_SAFE_INTEGER (2^53-1 ≈ 9 cuatrillones).
    const seq = Number(row.nextval);
    const codigo = `Edubba-${year}-${String(seq).padStart(6, "0")}`;

    this.logger.log(`Registrando reclamo ${codigo} (tipo: ${dto.type})`);

    const complaint = await this.prisma.complaint.create({
      data: {
        codigo,
        full_name: dto.full_name,
        document_type: dto.document_type,
        document_number: dto.document_number,
        address: dto.address,
        phone: dto.phone,
        email: dto.email,
        service_description: dto.service_description,
        claimed_amount_cents: dto.claimed_amount_cents,
        type: dto.type,
        detail: dto.detail,
        consumer_request: dto.consumer_request,
        // `status` omitido: Prisma aplica el default PENDIENTE del schema.
      },
      // Solo seleccionamos los campos que componen el ComplaintReceipt.
      // Esto evita devolver PII (full_name, email, etc.) en la respuesta.
      select: {
        codigo: true,
        created_at: true,
        status: true,
      },
    });

    // Aviso al equipo (best-effort). INDECOPI exige responder en plazo, así que
    // conviene enterarse de inmediato. Un fallo de correo NO afecta el registro.
    await sendAdminNotification({
      subject: `[Edubba] Nuevo ${dto.type.toLowerCase()} — ${codigo}`,
      text: [
        `Nuevo ${dto.type} en el Libro de Reclamaciones`,
        ``,
        `Código:    ${codigo}`,
        `Tipo:      ${dto.type}`,
        `Nombre:    ${dto.full_name}`,
        `Documento: ${dto.document_type} ${dto.document_number}`,
        `Email:     ${dto.email}`,
        `Teléfono:  ${dto.phone}`,
        `Servicio:  ${dto.service_description}`,
        `Detalle:   ${dto.detail}`,
        `Pedido:    ${dto.consumer_request}`,
      ].join("\n"),
      html: [
        `<p><strong>Nuevo ${escapeHtml(dto.type)} en el Libro de Reclamaciones</strong></p>`,
        `<table cellpadding="4" style="border-collapse:collapse">`,
        `  <tr><td><strong>Código</strong></td><td>${codigo}</td></tr>`,
        `  <tr><td><strong>Tipo</strong></td><td>${escapeHtml(dto.type)}</td></tr>`,
        `  <tr><td><strong>Nombre</strong></td><td>${escapeHtml(dto.full_name)}</td></tr>`,
        `  <tr><td><strong>Documento</strong></td><td>${escapeHtml(dto.document_type)} ${escapeHtml(dto.document_number)}</td></tr>`,
        `  <tr><td><strong>Email</strong></td><td>${escapeHtml(dto.email)}</td></tr>`,
        `  <tr><td><strong>Teléfono</strong></td><td>${escapeHtml(dto.phone)}</td></tr>`,
        `  <tr><td><strong>Servicio</strong></td><td>${escapeHtml(dto.service_description)}</td></tr>`,
        `  <tr><td><strong>Detalle</strong></td><td>${escapeHtml(dto.detail)}</td></tr>`,
        `  <tr><td><strong>Pedido</strong></td><td>${escapeHtml(dto.consumer_request)}</td></tr>`,
        `</table>`,
      ].join("\n"),
    });

    return {
      codigo: complaint.codigo,
      created_at: complaint.created_at.toISOString(),
      status: complaint.status as ComplaintReceipt["status"],
    };
  }

  /**
   * Obtiene el estado de un reclamo por su código correlativo.
   *
   * Solo devuelve `ComplaintReceipt` (codigo, created_at, status), nunca
   * datos personales del reclamante (full_name, email, document_number, etc.).
   * Esta protección de PII es intencional: el endpoint es público y cualquier
   * persona con el código podría consultarlo.
   *
   * @param codigo correlativo del reclamo (formato Edubba-AAAA-NNNNNN)
   * @returns la constancia del reclamo (solo estado y fecha; no PII)
   * @throws NotFoundException si no existe un reclamo con ese código
   */
  async findByCodigo(codigo: string): Promise<ComplaintReceipt> {
    const complaint = await this.prisma.complaint.findUnique({
      where: { codigo },
      select: {
        codigo: true,
        created_at: true,
        status: true,
      },
    });

    if (complaint === null) {
      throw new NotFoundException(
        `No existe un reclamo con el código "${codigo}".`,
      );
    }

    return {
      codigo: complaint.codigo,
      created_at: complaint.created_at.toISOString(),
      status: complaint.status as ComplaintReceipt["status"],
    };
  }
}
