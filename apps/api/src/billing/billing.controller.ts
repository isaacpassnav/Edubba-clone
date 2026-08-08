/**
 * Controlador de facturación Edubba — endpoints Culqi v2.
 *
 * Endpoints:
 *   POST /api/billing/checkout        — inicia pago (tarjeta o Yape).
 *   GET  /api/billing/subscription    — devuelve suscripción activa del usuario.
 *   POST /api/billing/cancel          — cancela suscripción de tarjeta.
 *   POST /api/billing/webhook/:secret — recibe eventos Culqi (sin guard JWT).
 *
 * Validación del body con zod (patrón del proyecto; ver drugs.controller.ts).
 * El plan y el monto SIEMPRE son fijados server-side; nunca se leen del cliente.
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import type {
  CancelSubscriptionResponse,
  CheckoutRequest,
  CheckoutResponse,
  SubscriptionDTO,
} from "@medex/types";
import { SupabaseAuthGuard } from "../auth/auth.guard";
import { CurrentAuth } from "../auth/current-auth.decorator";
import type { MedexAuthClaims } from "../auth/jwt.util";
import { UsersService } from "../users/users.service";
import { loadApiEnv } from "../env";
import { BillingService } from "./billing.service";

// ── Esquemas de validación zod ───────────────────────────────────────────────

/**
 * Schema zod para CheckoutRequest (multi-tier Fase 2).
 *
 * Valida que token_id sea un string no vacío, method sea 'card' | 'yape',
 * tier sea un PaidTier válido e interval sea un BillingInterval válido.
 *
 * El backend usa `tier` e `interval` para derivar el culqiPlanId y amountCents
 * desde el env (nunca del cliente). La combinación yape+annual es rechazada en
 * el servicio (Yape no soporta cobros recurrentes anuales).
 */
const checkoutRequestSchema = z.object({
  token_id: z.string().min(1, "token_id es requerido"),
  method: z.enum(["card", "yape"], {
    errorMap: () => ({ message: "method debe ser 'card' o 'yape'" }),
  }),
  /**
   * Tier de pago. El backend deriva el culqiPlanId y amountCents del env para
   * este tier × interval. Nunca se acepta monto ni plan_id del cliente.
   */
  tier: z.enum(["estudiante", "profesional", "ilimitado"], {
    errorMap: () => ({ message: "tier debe ser 'estudiante', 'profesional' o 'ilimitado'" }),
  }),
  /**
   * Intervalo de cobro. 'annual' solo aplica a tarjeta. Yape siempre usa precio
   * mensual (cargo único de 30 días). La combinación yape+annual retorna 400.
   */
  interval: z.enum(["monthly", "annual"], {
    errorMap: () => ({ message: "interval debe ser 'monthly' o 'annual'" }),
  }),
});

/**
 * Schema zod para el payload del webhook Culqi.
 * Solo valida los campos mínimos necesarios para la idempotencia.
 * El payload completo se persiste en billing_events para auditoría.
 *
 * VERIFY: estructura exacta del payload de Culqi v2.
 */
const webhookPayloadSchema = z.object({
  /** ID único del evento Culqi. VERIFY: campo exacto (id vs event_id). */
  id: z.string().min(1, "id del evento es requerido"),
  /** Tipo de evento (ej. 'charge.succeeded', 'subscription.active'). VERIFY. */
  type: z.string().min(1, "type del evento es requerido"),
});

/**
 * Parsea y valida el body del checkout con zod.
 *
 * @param body cuerpo crudo de la petición
 * @returns CheckoutRequest validado
 * @throws BadRequestException si la validación falla
 */
function parseCheckoutBody(body: unknown): CheckoutRequest {
  const result = checkoutRequestSchema.safeParse(body);
  if (!result.success) {
    const msg = result.error.errors.map((e) => e.message).join("; ");
    throw new BadRequestException(`Body inválido: ${msg}`);
  }
  return result.data;
}

/**
 * Parsea y valida el payload del webhook con zod.
 *
 * @param body cuerpo crudo del webhook
 * @returns campos mínimos extraídos del payload
 * @throws BadRequestException si faltan los campos requeridos
 */
function parseWebhookPayload(body: unknown): {
  id: string;
  type: string;
  raw: Record<string, unknown>;
} {
  if (typeof body !== "object" || body === null) {
    throw new BadRequestException("Payload del webhook debe ser un objeto JSON.");
  }
  const raw = body as Record<string, unknown>;
  const result = webhookPayloadSchema.safeParse(raw);
  if (!result.success) {
    const msg = result.error.errors.map((e) => e.message).join("; ");
    throw new BadRequestException(`Payload webhook inválido: ${msg}`);
  }
  return { id: result.data.id, type: result.data.type, raw };
}

@ApiTags("billing")
@Controller("billing")
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly usersService: UsersService,
  ) {}

  /**
   * Inicia un checkout de suscripción Pro.
   *
   * - method 'card': suscripción recurrente mensual. Devuelve status='pending_confirmation';
   *   el plan se promueve cuando Culqi confirma vía webhook.
   * - method 'yape': cargo único de 30 días. Devuelve status='active' si el cobro
   *   fue exitoso; el plan se promueve inmediatamente.
   *
   * SEGURIDAD:
   * - token_id viene del cliente (generado por Culqi.js con la public key).
   * - El monto y el culqiPlanId se derivan de planConfig(tier, interval) en el env — nunca del body.
   * - El email del usuario se obtiene de la BD autenticada — nunca del body.
   *
   * @param body  CheckoutRequest: { token_id, method }
   * @param auth  Claims del usuario autenticado (inyectados por guard).
   * @returns CheckoutResponse con subscription_id, status y plan actual.
   */
  @Post("checkout")
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary:
      "Inicia el pago de suscripción Pro con tarjeta (recurrente) o Yape (30 días). " +
      "El token_id debe generarse con Culqi.js en el frontend.",
  })
  async checkout(
    @Body() body: unknown,
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<CheckoutResponse> {
    const request = parseCheckoutBody(body);

    // Provisionar usuario para obtener email actualizado desde la BD.
    const user = await this.usersService.ensureUser(auth);

    return this.billingService.checkout(user.id, user.email, request);
  }

  /**
   * Devuelve la suscripción más reciente del usuario autenticado.
   *
   * @param auth Claims del usuario autenticado.
   * @returns SubscriptionDTO o null si no tiene suscripción.
   */
  @Get("subscription")
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary:
      "Devuelve la suscripción activa del usuario (SubscriptionDTO) o null si no tiene suscripción.",
  })
  async getSubscription(
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<SubscriptionDTO | null> {
    const user = await this.usersService.ensureUser(auth);
    return this.billingService.getSubscription(user.id);
  }

  /**
   * Cancela la suscripción de tarjeta activa del usuario.
   *
   * El plan se mantiene como 'profesional' hasta current_period_end. El cron de expiración
   * lo bajará a 'trial' (expirado) cuando venza. El usuario puede volver a suscribirse.
   *
   * @param auth Claims del usuario autenticado.
   * @returns CancelSubscriptionResponse con status='canceled' y current_period_end.
   */
  @Post("cancel")
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary:
      "Cancela la suscripción de tarjeta activa. El plan Pro se mantiene hasta el fin del período pagado.",
  })
  async cancel(
    @CurrentAuth() auth: MedexAuthClaims,
  ): Promise<CancelSubscriptionResponse> {
    const user = await this.usersService.ensureUser(auth);
    return this.billingService.cancel(user.id);
  }

  /**
   * Endpoint de webhook para eventos Culqi.
   *
   * NO usa SupabaseAuthGuard (Culqi no tiene JWT de usuario).
   * Primera defensa: valida que el :secret en la URL coincida con CULQI_WEBHOOK_SECRET.
   *
   * SEGURIDAD en capas:
   * 1. Secreto en URL: valida que la petición proviene de quien conoce el secreto.
   * 2. Re-fetch a Culqi: el servicio verifica el estado real del objeto en Culqi
   *    antes de promover el plan. Previene payloads falsificados (Culqi v2 no
   *    tiene HMAC verificable; ver JSDoc de BillingEvent en schema.prisma).
   * 3. Idempotencia: INSERT en billing_events; si el culqi_event_id ya existe,
   *    se responde 200 sin procesar.
   *
   * SIEMPRE responde 200 para evitar reintentos de Culqi ante errores de negocio.
   * Solo errores de infraestructura (DB caída) pueden producir 5xx.
   *
   * @param secret  Secreto en la URL (debe coincidir con CULQI_WEBHOOK_SECRET).
   * @param body    Payload del webhook de Culqi.
   * @returns objeto vacío {} (siempre 200).
   */
  @Post("webhook/:secret")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Webhook Culqi. Valida secreto en URL + re-fetch a Culqi para confirmar estado. Idempotente.",
  })
  async webhook(
    @Param("secret") secret: string,
    @Body() body: unknown,
  ): Promise<Record<string, never>> {
    const env = loadApiEnv();

    // Validar secreto: comparación directa (el secreto no es un JWT ni requiere
    // hash constante porque no hay timing attack relevante en este contexto).
    if (secret !== env.CULQI_WEBHOOK_SECRET) {
      // Respondemos 404 en lugar de 401 para no revelar que el endpoint existe
      // (seguridad por oscuridad como capa adicional, no como única defensa).
      throw new NotFoundException("Recurso no encontrado.");
    }

    const { id: culqiEventId, type: eventType, raw } = parseWebhookPayload(body);

    await this.billingService.handleWebhook(culqiEventId, eventType, raw);

    return {};
  }
}
