/**
 * Servicio de facturación Edubba — integración con Culqi v2 (multi-tier).
 *
 * Responsabilidades:
 * 1. `checkout`       — procesa un pago (tarjeta recurrente o Yape único).
 * 2. `getSubscription`— devuelve la última suscripción del usuario como SubscriptionDTO.
 * 3. `cancel`         — cancela la suscripción de tarjeta activa.
 * 4. `handleWebhook`  — procesa eventos de webhook con idempotencia + re-fetch a Culqi.
 * 5. `expireSubscriptions` — cron diario que baja a 'trial' (expirado) planes vencidos sin renovación.
 *
 * SEGURIDAD:
 * - El plan NUNCA se lee del cliente. El monto y el culqiPlanId se derivan SIEMPRE
 *   del env mediante `planConfig(tier, interval)` — nunca del cuerpo de la petición.
 * - El webhook valida el secreto en la URL y re-verifica el estado real en Culqi
 *   antes de promover el plan (Culqi v2 no ofrece HMAC verificable).
 * - Idempotencia del webhook: INSERT en billing_events por culqi_event_id; si ya
 *   existe (UNIQUE constraint), se responde 200 sin procesar.
 * - Transacciones Prisma para operaciones que modifican User + Subscription juntos.
 * - Yape es pase de 1 mes sin recurrencia: rechazamos interval='annual' con Yape
 *   (BadRequestException) porque Culqi Yape no soporta cobros recurrentes.
 */

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import type {
  BillingInterval,
  CancelSubscriptionResponse,
  CheckoutRequest,
  CheckoutResponse,
  PaidTier,
  PaymentMethod,
  SubscriptionDTO,
  SubscriptionStatus,
} from "@medex/types";
import { PrismaService } from "../prisma/prisma.service";
import { loadApiEnv } from "../env";
import { CulqiClient, CulqiApiError } from "./culqi.client";

/** Duración de un pase Yape en días (no recurre; es un único cargo de 30 días). */
const YAPE_PASS_DAYS = 30;

/**
 * Determina si un cargo Culqi fue exitoso inspeccionando el campo `outcome`.
 *
 * VERIFY contra sandbox: el campo exacto y los valores de éxito pueden variar.
 * Documentado: outcome.type === 'venta_exitosa' indica cobro aprobado.
 *
 * @param outcome campo outcome del cargo Culqi
 * @returns true si el cobro fue aprobado
 */
function isChargeSuccessful(
  outcome: { type?: string; code?: string } | undefined,
): boolean {
  if (!outcome) return false;
  // VERIFY: valor exacto de éxito en la API Culqi v2.
  return outcome.type === "venta_exitosa";
}

/**
 * Determina si una suscripción Culqi está activa/vigente.
 *
 * VERIFY: valores de status de suscripción en Culqi v2.
 *
 * @param status campo status de la suscripción Culqi
 * @returns true si la suscripción está activa
 */
function isCulqiSubscriptionActive(status: string | undefined): boolean {
  if (!status) return false;
  // VERIFY: valores exactos en Culqi v2 ('active', 'Activo', etc.)
  return status.toLowerCase() === "active";
}

/**
 * Resuelve el plan ID de Culqi y el monto en céntimos para un tier × intervalo dado.
 *
 * SEGURIDAD: todas las lecturas provienen del env validado por zod (loadApiEnv).
 * Nunca se acepta culqiPlanId ni amountCents del cuerpo del cliente.
 *
 * Para Yape (cargo único, no recurrente): aunque el caller pase interval='annual',
 * se usa siempre el precio MENSUAL del tier — el intervalo no aplica a un cargo único.
 * El rechazo de Yape+annual debe hacerse ANTES de llamar a esta función (ver checkout).
 *
 * @param tier     Tier de pago: 'estudiante' | 'profesional' | 'ilimitado'.
 * @param interval Intervalo de cobro: 'monthly' | 'annual'.
 * @returns        Objeto con `culqiPlanId` (string) y `amountCents` (entero positivo).
 */
function planConfig(
  tier: PaidTier,
  interval: BillingInterval,
): { culqiPlanId: string; amountCents: number } {
  const env = loadApiEnv();

  // Mapa de tier × interval → {planId, priceCents} derivado del env tipado.
  // No se puede usar indexación dinámica en TS estricto sin perder el tipo,
  // por eso usamos un switch explícito que el compilador puede verificar exhaustivamente.
  switch (tier) {
    case "estudiante":
      return interval === "annual"
        ? { culqiPlanId: env.CULQI_PLAN_ID_ESTUDIANTE_ANNUAL, amountCents: env.PRICE_CENTS_ESTUDIANTE_ANNUAL }
        : { culqiPlanId: env.CULQI_PLAN_ID_ESTUDIANTE_MONTHLY, amountCents: env.PRICE_CENTS_ESTUDIANTE_MONTHLY };
    case "profesional":
      return interval === "annual"
        ? { culqiPlanId: env.CULQI_PLAN_ID_PROFESIONAL_ANNUAL, amountCents: env.PRICE_CENTS_PROFESIONAL_ANNUAL }
        : { culqiPlanId: env.CULQI_PLAN_ID_PROFESIONAL_MONTHLY, amountCents: env.PRICE_CENTS_PROFESIONAL_MONTHLY };
    case "ilimitado":
      return interval === "annual"
        ? { culqiPlanId: env.CULQI_PLAN_ID_ILIMITADO_ANNUAL, amountCents: env.PRICE_CENTS_ILIMITADO_ANNUAL }
        : { culqiPlanId: env.CULQI_PLAN_ID_ILIMITADO_MONTHLY, amountCents: env.PRICE_CENTS_ILIMITADO_MONTHLY };
  }
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Procesa un checkout multi-tier con método y intervalo seleccionados.
   *
   * - method 'card': crea customer → tokeniza tarjeta → crea suscripción recurrente
   *   en Culqi usando el plan ID del env para el tier × intervalo dados. Upsert de
   *   Subscription con status 'pending_confirmation'. El plan se promueve SOLO cuando
   *   llega el webhook confirmando el cobro.
   *
   * - method 'yape': cargo único (Yape no es recurrente). Siempre usa el precio MENSUAL
   *   del tier seleccionado, independientemente del interval recibido. Si el outcome
   *   es exitoso, en una transacción: User.plan=tier + Subscription(yape_oneoff, active, +30 días).
   *
   * SEGURIDAD:
   * - El tier y el interval se reciben del cliente SOLO como selección semántica.
   *   El culqiPlanId y amountCents se resuelven SIEMPRE en `planConfig()` desde el env.
   * - El email viene del usuario autenticado en BD, no del body.
   * - Yape+annual es rechazado explícitamente (Yape no soporta cobros recurrentes).
   *
   * @param userId  UUID del usuario autenticado (del JWT verificado).
   * @param email   Email del usuario (de la fila users en BD).
   * @param request CheckoutRequest validado (token_id, method, tier, interval).
   * @returns CheckoutResponse con subscription_id, status y plan actual.
   * @throws BadRequestException si el método es inválido, la combinación yape+annual,
   *         o si el cobro Yape no es aprobado.
   */
  async checkout(
    userId: string,
    email: string,
    request: CheckoutRequest,
  ): Promise<CheckoutResponse> {
    const method: PaymentMethod = request.method;
    const tier: PaidTier = request.tier;
    const interval: BillingInterval = request.interval;

    // Rechazar Yape con intervalo anual: Yape es un cargo único de 1 mes.
    // Culqi Yape no tiene API de recurrencia; un "anual Yape" no tiene sentido operativo.
    if (method === "yape" && interval === "annual") {
      throw new BadRequestException(
        "Yape solo está disponible para el plan mensual. " +
        "Para el plan anual, usa tarjeta de crédito/débito.",
      );
    }

    const culqi = CulqiClient.fromEnv();

    if (method === "card") {
      const { culqiPlanId, amountCents } = planConfig(tier, interval);
      return this.checkoutCard(userId, email, request.token_id, culqi, culqiPlanId, amountCents, tier, interval);
    } else if (method === "yape") {
      // Yape: siempre precio mensual del tier (intervalo ignorado, cargo único).
      const { amountCents } = planConfig(tier, "monthly");
      return this.checkoutYape(userId, email, request.token_id, culqi, amountCents, tier);
    } else {
      throw new BadRequestException(
        `Método de pago no soportado: "${String(method)}". Use 'card' o 'yape'.`,
      );
    }
  }

  /**
   * Flujo de checkout con tarjeta recurrente (multi-tier).
   *
   * Pasos: createCustomer → createCard(token_id) → createSubscription(card_id, planId).
   * El plan NO se promueve aquí; queda en 'pending_confirmation' hasta el webhook.
   * El `target_plan` se persiste para que el webhook promueva el tier correcto.
   *
   * @param userId       UUID del usuario.
   * @param email        Email del usuario (se usa como campo en Culqi).
   * @param tokenId      Token de tarjeta generado por Culqi.js (tkn_...).
   * @param culqi        Instancia del cliente Culqi.
   * @param culqiPlanId  ID del plan en Culqi (derivado de planConfig, nunca del cliente).
   * @param amountCents  Precio en céntimos (derivado de planConfig, nunca del cliente).
   * @param tier         Tier que el usuario está comprando ('estudiante'|'profesional'|'ilimitado').
   * @param interval     Intervalo de cobro ('monthly'|'annual'). Se persiste en culqi_plan_id
   *                     como metadato de auditoría (el campo interval real requeriría migración 0012).
   * @returns CheckoutResponse con status 'pending_confirmation'.
   */
  private async checkoutCard(
    userId: string,
    email: string,
    tokenId: string,
    culqi: CulqiClient,
    culqiPlanId: string,
    amountCents: number,
    tier: PaidTier,
    interval: BillingInterval,
  ): Promise<CheckoutResponse> {
    // 1. Crear customer en Culqi.
    // VERIFY: campos requeridos (address, phone_number) pueden causar error si
    // el usuario no los tiene. Se usan valores por defecto razonables para LATAM.
    const customer = await culqi.createCustomer({
      first_name: email.split("@")[0] ?? "Usuario",
      last_name: "Edubba",
      email,
      address: "Lima", // VERIFY: Culqi puede requerir dirección válida
      address_city: "Lima",
      country_code: "PE",
      phone_number: "51999999999", // VERIFY: campo requerido en Culqi v2
    });

    // 2. Tokenizar la tarjeta.
    const card = await culqi.createCard(customer.id, tokenId);

    // 3. Crear suscripción recurrente con el plan del tier × interval.
    const subscription = await culqi.createSubscription(card.id, culqiPlanId);

    // 4. Upsert de la Subscription en nuestra BD.
    // target_plan = tier elegido; el webhook usará este campo para promover el plan.
    // El interval se incluye en el culqi_plan_id (que ya lo identifica unívocamente).
    // Si se agrega la columna `billing_interval` (migración 0012), se puede persistir
    // explícitamente; por ahora se mantiene el esquema actual.
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { plan: true } });

    // Suprimir la advertencia de variable no usada: interval está disponible para
    // logging/auditoría y para cuando se aplique la migración 0012.
    void interval;

    await this.prisma.subscription.upsert({
      where: {
        // UNIQUE en culqi_subscription_id. Si es nueva, usamos un valor que no
        // existe para forzar el CREATE. Si ya tiene una suscripción de tarjeta
        // activa, el cliente debería cancelarla primero.
        culqi_subscription_id: subscription.id,
      },
      update: {
        status: "pending_confirmation",
        culqi_customer_id: customer.id,
        culqi_card_id: card.id,
        culqi_plan_id: culqiPlanId,
        target_plan: tier,
        amount_cents: amountCents,
        updated_at: new Date(),
      },
      create: {
        user_id: userId,
        provider: "culqi_card",
        target_plan: tier,
        status: "pending_confirmation",
        culqi_customer_id: customer.id,
        culqi_card_id: card.id,
        culqi_subscription_id: subscription.id,
        culqi_plan_id: culqiPlanId,
        amount_cents: amountCents,
        currency: "PEN",
      },
    });

    return {
      subscription_id: subscription.id,
      status: "pending_confirmation",
      // Plan actual del usuario: sigue siendo el mismo hasta que llegue el webhook.
      plan: user.plan as CheckoutResponse["plan"],
    };
  }

  /**
   * Flujo de checkout con Yape (cargo único, multi-tier).
   *
   * Si el cargo es exitoso: en una transacción Prisma actualiza User.plan=tier
   * y crea la Subscription con status='active' y current_period_end = now + 30 días.
   * El pase Yape no recurre; el cron de expiración lo bajará a 'trial' (expirado) cuando venza.
   *
   * SEGURIDAD: el `tier` llega del request ya validado (enum PaidTier). El plan
   * que se asigna al usuario es exactamente el tier comprado — no un valor fijo.
   *
   * @param userId      UUID del usuario.
   * @param email       Email del usuario.
   * @param tokenId     Token Yape generado por Culqi.js.
   * @param culqi       Instancia del cliente Culqi.
   * @param amountCents Precio mensual del tier en céntimos (derivado de planConfig, nunca del cliente).
   * @param tier        Tier comprado ('estudiante'|'profesional'|'ilimitado').
   * @returns CheckoutResponse con status 'active' y plan=tier.
   */
  private async checkoutYape(
    userId: string,
    email: string,
    tokenId: string,
    culqi: CulqiClient,
    amountCents: number,
    tier: PaidTier,
  ): Promise<CheckoutResponse> {
    // 1. Cobrar vía Yape.
    const charge = await culqi.createCharge({
      amount: amountCents,
      currency_code: "PEN",
      email,
      source_id: tokenId, // VERIFY: token Yape = source_id en Culqi v2
    });

    // 2. Verificar que el cobro fue exitoso.
    if (!isChargeSuccessful(charge.outcome)) {
      const detail = charge.outcome?.type ?? charge.outcome?.code ?? "desconocido";
      throw new BadRequestException(
        `El cobro Yape no fue aprobado. Estado: ${detail}. Intenta nuevamente.`,
      );
    }

    // 3. En una transacción: promover plan al tier comprado + crear Subscription.
    // El plan es el tier elegido por el usuario, no un valor fijo 'profesional'.
    const periodEnd = new Date();
    periodEnd.setDate(periodEnd.getDate() + YAPE_PASS_DAYS);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { plan: tier, trial_ends_at: null, trial_used: true },
      }),
      this.prisma.subscription.create({
        data: {
          user_id: userId,
          provider: "culqi_yape_oneoff",
          target_plan: tier,
          status: "active",
          // culqi_subscription_id es null para Yape (cargo único, no suscripción).
          culqi_subscription_id: null,
          amount_cents: amountCents,
          currency: "PEN",
          current_period_end: periodEnd,
        },
      }),
    ]);

    return {
      subscription_id: null,
      status: "active",
      plan: tier,
    };
  }

  /**
   * Devuelve la suscripción más reciente del usuario como SubscriptionDTO.
   *
   * @param userId UUID del usuario autenticado.
   * @returns SubscriptionDTO o null si no tiene suscripción.
   */
  async getSubscription(userId: string): Promise<SubscriptionDTO | null> {
    const sub = await this.prisma.subscription.findFirst({
      where: { user_id: userId },
      orderBy: { created_at: "desc" },
    });

    if (!sub) return null;

    return {
      status: sub.status as SubscriptionStatus,
      target_plan: sub.target_plan as SubscriptionDTO["target_plan"],
      provider: sub.provider as SubscriptionDTO["provider"],
      current_period_end: sub.current_period_end?.toISOString() ?? null,
      amount_cents: sub.amount_cents,
      currency: sub.currency,
    };
  }

  /**
   * Cancela la suscripción de tarjeta activa del usuario.
   *
   * La cancelación en Culqi detiene la renovación automática. El plan del usuario
   * se MANTIENE como 'profesional' hasta current_period_end (el usuario pagó ese período).
   * El cron de expiración bajará a 'trial' (expirado) cuando venza current_period_end.
   *
   * SEGURIDAD: el monto y el plan nunca se modifican aquí; solo el status.
   *
   * @param userId UUID del usuario autenticado.
   * @returns CancelSubscriptionResponse con el status y el current_period_end.
   * @throws NotFoundException si no hay suscripción de tarjeta activa que cancelar.
   */
  async cancel(userId: string): Promise<CancelSubscriptionResponse> {
    const sub = await this.prisma.subscription.findFirst({
      where: {
        user_id: userId,
        provider: "culqi_card",
        status: "active",
      },
      orderBy: { created_at: "desc" },
    });

    if (!sub) {
      throw new NotFoundException(
        "No se encontró una suscripción de tarjeta activa para cancelar.",
      );
    }

    // Cancelar en Culqi si existe el ID de suscripción.
    if (sub.culqi_subscription_id) {
      const culqi = CulqiClient.fromEnv();
      try {
        await culqi.cancelSubscription(sub.culqi_subscription_id);
      } catch (err) {
        // Si Culqi ya la tiene cancelada o no existe, continuamos con el update local.
        // Loguear para diagnóstico pero no bloquear al usuario.
        this.logger.warn(
          `Culqi cancelSubscription falló (sub: ${sub.culqi_subscription_id}): ` +
            (err instanceof CulqiApiError ? err.message : String(err)),
        );
      }
    }

    // Actualizar status en nuestra BD. Plan se MANTIENE hasta current_period_end.
    const updated = await this.prisma.subscription.update({
      where: { id: sub.id },
      data: { status: "canceled", updated_at: new Date() },
    });

    return {
      status: "canceled",
      current_period_end: updated.current_period_end?.toISOString() ?? null,
    };
  }

  /**
   * Procesa un evento de webhook de Culqi.
   *
   * SEGURIDAD (en profundidad):
   * 1. El secreto en la URL ya fue validado en el controller antes de llamar aquí.
   * 2. Idempotencia: INSERT en billing_events por culqi_event_id. Si ya existe,
   *    retorna temprano sin procesar (evita duplicados si Culqi reenvía el evento).
   * 3. Re-fetch a Culqi: NUNCA se confía en el payload del webhook para promover
   *    el plan. Se re-consulta el objeto real en Culqi para confirmar el estado.
   *    Esto previene ataques donde un tercero envía un payload falsificado.
   *
   * @param culqiEventId ID único del evento Culqi (para idempotencia).
   * @param eventType    Tipo de evento (ej. "charge.succeeded").
   * @param payload      Payload completo del webhook (para auditoría).
   */
  async handleWebhook(
    culqiEventId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    // 1. Idempotencia: intentar registrar el evento. Si ya existe, salir.
    try {
      await this.prisma.billingEvent.create({
        data: {
          culqi_event_id: culqiEventId,
          event_type: eventType,
          payload: payload as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      // P2002 = violación de UNIQUE constraint en Prisma (evento ya procesado).
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        this.logger.log(
          `Webhook idempotente ignorado: culqi_event_id=${culqiEventId}`,
        );
        return;
      }
      // Otros errores de BD son inesperados; los propagamos para que el caller
      // devuelva un 500 y Culqi reintente (comportamiento correcto en webhooks).
      throw err;
    }

    // 2. Extraer el ID del objeto del payload para re-consultar a Culqi.
    // VERIFY: el campo exacto donde Culqi envía el ID del objeto (charge/subscription).
    const objectData = payload["data"] as Record<string, unknown> | undefined;
    const objectId = (objectData?.["id"] ?? payload["id"]) as string | undefined;

    if (!objectId) {
      this.logger.warn(
        `Webhook sin object id en payload (event_id=${culqiEventId}, type=${eventType}). Ignorado.`,
      );
      return;
    }

    const culqi = CulqiClient.fromEnv();

    // 3. Re-fetch a Culqi para confirmar el estado real.
    // Procesamos los eventos de cobro (charge) y suscripción.
    if (eventType.startsWith("charge.")) {
      await this.processChargeWebhook(objectId, culqi);
    } else if (eventType.startsWith("subscription.")) {
      await this.processSubscriptionWebhook(objectId, culqi);
    } else {
      this.logger.log(
        `Tipo de webhook no manejado: ${eventType} (culqi_event_id=${culqiEventId})`,
      );
    }
  }

  /**
   * Procesa un webhook de tipo charge.* re-consultando el cargo en Culqi.
   *
   * @param chargeId ID del cargo en Culqi (chr_...).
   * @param culqi    Instancia del cliente Culqi.
   */
  private async processChargeWebhook(
    chargeId: string,
    culqi: CulqiClient,
  ): Promise<void> {
    let charge;
    try {
      charge = await culqi.getCharge(chargeId);
    } catch (err) {
      this.logger.warn(
        `No se pudo re-fetchear el cargo ${chargeId} en Culqi: ` +
          (err instanceof CulqiApiError ? err.message : String(err)),
      );
      return;
    }

    if (!isChargeSuccessful(charge.outcome)) {
      this.logger.log(
        `Webhook: cargo ${chargeId} no exitoso (outcome=${JSON.stringify(charge.outcome)}). Sin cambios.`,
      );
      return;
    }

    // Buscar la suscripción Yape asociada al email del cargo (si aplica).
    // Para cargos Yape ya procesados en checkout (status=active), no hay más que hacer.
    // Esta rama maneja el caso de cargos recurrentes ligados a una suscripción Culqi
    // (el campo source_id del charge debería vincular con una suscripción).
    // VERIFY: cómo Culqi vincula un charge con una subscription en el webhook.
    this.logger.log(
      `Webhook: cargo ${chargeId} exitoso. Sin subscription vinculada detectada en payload.`,
    );
  }

  /**
   * Procesa un webhook de tipo subscription.* re-consultando la suscripción en Culqi.
   *
   * Promueve o degrada el plan del usuario según el estado real de la suscripción.
   *
   * @param subscriptionId ID de la suscripción en Culqi (sxn_...).
   * @param culqi          Instancia del cliente Culqi.
   */
  private async processSubscriptionWebhook(
    subscriptionId: string,
    culqi: CulqiClient,
  ): Promise<void> {
    let culqiSub;
    try {
      culqiSub = await culqi.getSubscription(subscriptionId);
    } catch (err) {
      this.logger.warn(
        `No se pudo re-fetchear la suscripción ${subscriptionId} en Culqi: ` +
          (err instanceof CulqiApiError ? err.message : String(err)),
      );
      return;
    }

    // Buscar la suscripción en nuestra BD por el ID de Culqi.
    const sub = await this.prisma.subscription.findUnique({
      where: { culqi_subscription_id: subscriptionId },
    });

    if (!sub) {
      this.logger.warn(
        `Webhook: suscripción ${subscriptionId} no encontrada en BD. Ignorado.`,
      );
      return;
    }

    const isActive = isCulqiSubscriptionActive(culqiSub.status);

    // Calcular current_period_end desde la respuesta de Culqi (Unix timestamp → Date).
    // VERIFY: formato exacto del campo current_period_end en Culqi v2.
    const periodEnd =
      culqiSub.current_period_end != null
        ? new Date(culqiSub.current_period_end * 1000)
        : sub.current_period_end;

    if (isActive && periodEnd !== null && periodEnd > new Date()) {
      // Suscripción activa y vigente: promover plan al target_plan de la suscripción.
      // SEGURIDAD: se usa sub.target_plan (guardado en BD al crear la suscripción),
      // no un valor fijo. Esto soporta los 3 tiers sin cambios en el webhook.
      const promotedPlan = sub.target_plan as PaidTier;
      await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: sub.user_id },
          data: {
            plan: promotedPlan,
            // Limpiar trial al confirmar el pago con tarjeta.
            trial_ends_at: null,
            trial_used: true,
          },
        }),
        this.prisma.subscription.update({
          where: { id: sub.id },
          data: {
            status: "active",
            current_period_end: periodEnd ?? undefined,
            updated_at: new Date(),
          },
        }),
      ]);
      this.logger.log(
        `Webhook: plan promovido a '${promotedPlan}' para user ${sub.user_id} (sub ${subscriptionId}).`,
      );
    } else if (!isActive) {
      // Suscripción inactiva: determinar si debemos bajar a 'trial' (expirado).
      const now = new Date();
      const isCulqiCanceled =
        culqiSub.status?.toLowerCase() === "canceled" ||
        culqiSub.status?.toLowerCase() === "past_due";

      const newStatus: SubscriptionStatus = culqiSub.status?.toLowerCase() === "past_due"
        ? "past_due"
        : "canceled";

      // Bajar a 'trial' (expirado, sentinel) SOLO si current_period_end ya venció.
      // Se usa trial_ends_at=EPOCH como sentinel de "expirado" — no null.
      // Ver decisión de diseño en users.service.ts (TRIAL_EXPIRED_SENTINEL).
      const shouldDowngrade =
        sub.current_period_end !== null && sub.current_period_end < now;

      if (isCulqiCanceled) {
        await this.prisma.$transaction([
          ...(shouldDowngrade
            ? [
                this.prisma.user.update({
                  where: { id: sub.user_id },
                  // Al degradar por cancelación/vencimiento: plan='trial' con
                  // trial_ends_at=EPOCH para que effectivePlan lo trate como expirado
                  // y aplique cuota diaria (no da acceso total).
                  data: { plan: "trial", trial_ends_at: new Date(0) },
                }),
              ]
            : []),
          this.prisma.subscription.update({
            where: { id: sub.id },
            data: { status: newStatus, updated_at: new Date() },
          }),
        ]);
        this.logger.log(
          `Webhook: sub ${subscriptionId} → status=${newStatus}. ` +
            (shouldDowngrade ? "Plan bajado a 'trial' (expirado)." : "Plan mantenido (período vigente)."),
        );
      }
    }
  }

  /**
   * Cron diario: baja a 'trial' (expirado) a usuarios con plan pagado cuya suscripción o pase venció.
   *
   * Condiciones para degradar:
   * 1. User.plan ∈ ['estudiante', 'profesional'] — los planes pagados que pueden expirar
   *    por vencimiento de suscripción/pase. 'ilimitado' NUNCA se toca por el cron;
   *    solo backoffice puede quitarlo (es un plan perpetuo hasta cancelación manual).
   * 2. Tienen una Subscription en estado 'canceled' o 'active' (yape expirado).
   * 3. current_period_end < now (el período pagado ya venció).
   * 4. NO tienen otra suscripción de tarjeta activa y vigente.
   *
   * Al degradar: plan='trial', trial_ends_at=EPOCH (sentinel expirado) para que
   * effectivePlan lo trate como trial expirado (cuota diaria, solo core).
   *
   * NOTA MULTI-TIER: el guard en el UPDATE es `plan: { in: ['estudiante', 'profesional'] }`
   * para proteger a usuarios con plan 'ilimitado' de degradación accidental por el cron.
   *
   * Usa la hora 02:00 UTC para minimizar impacto en usuarios activos (madrugada Lima).
   */
  @Cron("0 2 * * *") // DAILY at 02:00 UTC
  async expireSubscriptions(): Promise<void> {
    this.logger.log("Cron: iniciando expiración de suscripciones vencidas.");

    const now = new Date();

    // Buscar suscripciones vencidas de usuarios con planes pagados degradables.
    // 'ilimitado' se excluye: es un plan perpetuo que el cron no toca.
    const expiredSubs = await this.prisma.subscription.findMany({
      where: {
        status: { in: ["canceled", "active"] },
        provider: { in: ["culqi_yape_oneoff", "culqi_card"] },
        current_period_end: { lt: now },
        user: {
          plan: { in: ["estudiante", "profesional"] },
        },
      },
      select: {
        id: true,
        user_id: true,
        provider: true,
        status: true,
      },
    });

    if (expiredSubs.length === 0) {
      this.logger.log("Cron: no hay suscripciones vencidas.");
      return;
    }

    for (const sub of expiredSubs) {
      // Verificar que el usuario NO tiene una suscripción de tarjeta activa y vigente.
      const hasActiveSub = await this.prisma.subscription.findFirst({
        where: {
          user_id: sub.user_id,
          provider: "culqi_card",
          status: "active",
          current_period_end: { gte: now },
          id: { not: sub.id },
        },
      });

      if (hasActiveSub) {
        // Tiene otra suscripción activa: no degradar.
        continue;
      }

      try {
        await this.prisma.$transaction([
          this.prisma.user.update({
            // Guard extra: solo degradar si el plan es 'estudiante' o 'profesional'.
            // Prisma lanzará RecordNotFound (no-op) si el usuario ya es 'trial' o 'ilimitado',
            // lo que protege contra doble-ejecución y contra tocar el tier 'ilimitado'.
            where: { id: sub.user_id, plan: { in: ["estudiante", "profesional"] } },
            // Al expirar: plan='trial' con trial_ends_at=EPOCH (sentinel expirado).
            // effectivePlan verá fecha pasada → plan efectivo = 'trial' → cuota diaria.
            data: { plan: "trial", trial_ends_at: new Date(0) },
          }),
          this.prisma.subscription.update({
            where: { id: sub.id },
            data: { status: "expired", updated_at: now },
          }),
        ]);
        this.logger.log(
          `Cron: user ${sub.user_id} bajado a 'trial' expirado (sub ${sub.id} expirada).`,
        );
      } catch (err) {
        // Si el user ya no existe, ya es 'trial', o ya es 'ilimitado': no-op esperado.
        this.logger.warn(
          `Cron: no se pudo expirar sub ${sub.id}: ` +
            (err instanceof Error ? err.message : String(err)),
        );
      }
    }

    this.logger.log(
      `Cron: expiración completada. Procesadas ${expiredSubs.length} suscripciones.`,
    );
  }
}
