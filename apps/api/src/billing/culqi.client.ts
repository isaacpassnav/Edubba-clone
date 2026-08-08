/**
 * Cliente tipado sobre la API Culqi v2 (sin SDK oficial).
 *
 * Usa `fetch` nativo para mantener la dependencia mínima y poder tipar
 * estrictamente las respuestas que Edubba consume. Todos los endpoints
 * son constantes documentadas para facilitar la verificación en sandbox.
 *
 * SEGURIDAD:
 * - La secret key se inyecta vía parámetro en el constructor (nunca process.env directo).
 * - El header Authorization usa Bearer <secret_key>; nunca se loguea ni expone.
 * - Si Culqi responde con un status de error, se parsea `merchant_message` o
 *   `user_message` y se lanza `CulqiApiError` con el mensaje descriptivo.
 *
 * NOTA: Los paths/campos marcados con "// VERIFY" deben contrastarse contra
 * la documentación oficial de Culqi v2 en sandbox antes de ir a producción.
 * La API Culqi v2 tiene variaciones entre versiones y la documentación puede
 * diferir de la implementación real.
 */

import { loadApiEnv } from "../env";

// ── Endpoints Culqi v2 ──────────────────────────────────────────────────────
// VERIFY: confirmar estos paths contra https://apidocs.culqi.com/ en sandbox.

/** POST /customers — crea un customer en Culqi. VERIFY: campos requeridos */
const ENDPOINT_CUSTOMERS = "/customers";

/** POST /cards — tokeniza una tarjeta para un customer. VERIFY: body {customer_id, token_id} */
const ENDPOINT_CARDS = "/cards";

/**
 * POST /subscriptions — crea una suscripción recurrente.
 * VERIFY: algunas versiones usan /recurrent/subscriptions/create con {plan_alias, token_id}.
 * Documentado v2: /subscriptions con {card_id, plan_id, tyc: true}.
 */
const ENDPOINT_SUBSCRIPTIONS = "/subscriptions";

/** GET /subscriptions/{id} — obtiene el estado de una suscripción. VERIFY */
const ENDPOINT_SUBSCRIPTION_BY_ID = (id: string): string =>
  `/subscriptions/${id}`;

/** DELETE /subscriptions/{id} — cancela una suscripción. VERIFY: método HTTP */
const ENDPOINT_SUBSCRIPTION_CANCEL = (id: string): string =>
  `/subscriptions/${id}`;

/**
 * POST /charges — crea un cargo único (usado para Yape).
 * VERIFY: para Yape el source_id es el token Yape generado por Culqi.js.
 * amount en céntimos como entero (PEN = céntimos, ej. 2990 = S/ 29.90).
 */
const ENDPOINT_CHARGES = "/charges";

/** GET /charges/{id} — obtiene el estado de un cargo. VERIFY */
const ENDPOINT_CHARGE_BY_ID = (id: string): string => `/charges/${id}`;

// ── Tipos de respuesta mínimos ──────────────────────────────────────────────

/**
 * Respuesta mínima de la API Culqi cuando hay un error.
 * VERIFY: Culqi puede devolver merchant_message, user_message o message.
 */
interface CulqiErrorBody {
  merchant_message?: string;
  user_message?: string;
  message?: string;
}

/** Respuesta de POST /customers */
export interface CulqiCustomer {
  /** ID del customer en Culqi (cus_...). */
  id: string;
  email?: string;
}

/** Respuesta de POST /cards */
export interface CulqiCard {
  /** ID de la tarjeta tokenizada en Culqi (crd_...). */
  id: string;
  customer_id?: string;
  /** VERIFY: campo de estado de la tarjeta puede variar. */
  status?: string;
}

/**
 * Respuesta de POST /subscriptions y GET /subscriptions/{id}.
 * VERIFY: el campo status puede variar entre versiones de la API Culqi.
 * Valores conocidos: 'active', 'canceled', 'past_due', etc.
 */
export interface CulqiSubscription {
  /** ID de la suscripción en Culqi (sxn_...). */
  id: string;
  /** Estado de la suscripción en Culqi. VERIFY: valores posibles */
  status?: string;
  /** Fecha de fin del período actual (Unix timestamp). VERIFY: formato */
  current_period_end?: number;
  /** Plan asociado. VERIFY: campo exacto */
  plan_id?: string;
}

/**
 * Resultado de un cargo (POST /charges, GET /charges/{id}).
 * VERIFY: el campo de estado puede ser 'outcome' (objeto) o 'status' (string).
 * Culqi v2 usa 'outcome' para cargos: { type: 'venta_exitosa' | ... }.
 */
export interface CulqiCharge {
  /** ID del cargo en Culqi (chr_...). */
  id: string;
  /**
   * Resultado del cargo. VERIFY: puede ser { type: 'venta_exitosa' | ... }
   * o un string. Inspeccionar la respuesta real en sandbox.
   */
  outcome?: {
    type?: string;
    code?: string;
  };
  /** VERIFY: algunos endpoints exponen el estado directamente como string. */
  status?: string;
  amount?: number;
  currency_code?: string;
}

// ── Error tipado ────────────────────────────────────────────────────────────

/**
 * Error lanzado cuando la API Culqi responde con un status HTTP de error (4xx/5xx).
 * Incluye el status HTTP y el mensaje descriptivo de Culqi.
 */
export class CulqiApiError extends Error {
  constructor(
    /** Mensaje de error de Culqi (merchant_message || user_message || fallback). */
    message: string,
    /** Status HTTP recibido de Culqi. */
    public readonly httpStatus: number,
  ) {
    super(message);
    this.name = "CulqiApiError";
  }
}

// ── Cliente ─────────────────────────────────────────────────────────────────

/**
 * Cliente de la API Culqi v2.
 *
 * Instanciar con las credenciales del env validado. Cada método corresponde a
 * un endpoint de la API y devuelve el tipo mínimo que Edubba consume.
 *
 * @example
 * const culqi = new CulqiClient({ secretKey: env.CULQI_SECRET_KEY, apiBase: env.CULQI_API_BASE });
 * const customer = await culqi.createCustomer({ email, first_name, last_name, ... });
 */
export class CulqiClient {
  private readonly secretKey: string;
  private readonly apiBase: string;

  /**
   * @param options.secretKey  Clave secreta Culqi (sk_test_... / sk_live_...).
   * @param options.apiBase    Base URL de la API Culqi v2 (default https://api.culqi.com/v2).
   */
  constructor(options: { secretKey: string; apiBase: string }) {
    this.secretKey = options.secretKey;
    this.apiBase = options.apiBase.replace(/\/+$/, ""); // elimina barra final
  }

  /**
   * Crea una instancia de CulqiClient usando las variables de entorno validadas.
   * Método de fábrica para uso en NestJS (evita repasar env por toda la DI).
   *
   * @returns nueva instancia de CulqiClient
   */
  static fromEnv(): CulqiClient {
    const env = loadApiEnv();
    return new CulqiClient({
      secretKey: env.CULQI_SECRET_KEY,
      apiBase: env.CULQI_API_BASE,
    });
  }

  /**
   * Realiza una petición autenticada a la API Culqi.
   *
   * @param path    Path relativo (ej. "/customers").
   * @param method  Método HTTP.
   * @param body    Cuerpo de la petición (se serializa a JSON).
   * @returns       Respuesta deserializada del tipo T.
   * @throws CulqiApiError si la respuesta tiene status HTTP de error.
   */
  private async request<T>(
    path: string,
    method: "GET" | "POST" | "DELETE",
    body?: Record<string, unknown>,
  ): Promise<T> {
    const url = `${this.apiBase}${path}`;

    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    // Para DELETE puede que Culqi devuelva 204 sin cuerpo. VERIFY.
    if (response.status === 204) {
      return {} as T;
    }

    // Intentamos parsear el cuerpo siempre (éxito o error).
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      // Cuerpo no-JSON: construimos un error con el status.
      if (!response.ok) {
        throw new CulqiApiError(
          `Culqi respondió con status ${response.status} y cuerpo no-JSON.`,
          response.status,
        );
      }
      return {} as T;
    }

    if (!response.ok) {
      // Extraemos el mensaje de error más descriptivo disponible.
      const err = parsed as CulqiErrorBody;
      const message =
        err.merchant_message ??
        err.user_message ??
        err.message ??
        `Error Culqi (HTTP ${response.status})`;
      throw new CulqiApiError(message, response.status);
    }

    return parsed as T;
  }

  /**
   * Crea un customer en Culqi.
   *
   * VERIFY: campos requeridos por la API Culqi v2 en sandbox.
   * Documentado: {first_name, last_name, email, address, address_city, country_code, phone_number}.
   *
   * @param data Datos del customer (nombre, email, dirección).
   * @returns customer con id (cus_...).
   */
  async createCustomer(data: {
    first_name: string;
    last_name: string;
    email: string;
    address: string;
    address_city: string;
    country_code: string;
    phone_number: string;
  }): Promise<CulqiCustomer> {
    return this.request<CulqiCustomer>(ENDPOINT_CUSTOMERS, "POST", {
      first_name: data.first_name,
      last_name: data.last_name,
      email: data.email,
      address: data.address,
      address_city: data.address_city,
      country_code: data.country_code,
      phone_number: data.phone_number,
    });
  }

  /**
   * Crea (tokeniza) una tarjeta para un customer.
   *
   * VERIFY: body {customer_id, token_id} contra docs Culqi v2.
   *
   * @param customerId ID del customer en Culqi (cus_...).
   * @param tokenId    Token de tarjeta generado por Culqi.js en el frontend (tkn_...).
   * @returns tarjeta con id (crd_...).
   */
  async createCard(customerId: string, tokenId: string): Promise<CulqiCard> {
    return this.request<CulqiCard>(ENDPOINT_CARDS, "POST", {
      customer_id: customerId,
      token_id: tokenId,
    });
  }

  /**
   * Crea una suscripción recurrente en Culqi.
   *
   * VERIFY: body y path. Documentado v2: POST /subscriptions {card_id, plan_id, tyc: true}.
   * Algunas versiones usan POST /recurrent/subscriptions/create con {plan_alias, token_id}.
   * Confirmar en sandbox cuál aplica.
   *
   * @param cardId  ID de la tarjeta en Culqi (crd_...).
   * @param planId  ID del plan en Culqi (configurado en el panel Culqi).
   * @returns suscripción con id (sxn_...) y status.
   */
  async createSubscription(
    cardId: string,
    planId: string,
  ): Promise<CulqiSubscription> {
    return this.request<CulqiSubscription>(ENDPOINT_SUBSCRIPTIONS, "POST", {
      card_id: cardId,
      plan_id: planId,
      tyc: true, // VERIFY: ¿requerido en v2?
    });
  }

  /**
   * Obtiene el estado actual de una suscripción en Culqi.
   *
   * VERIFY: campos de respuesta (status, current_period_end).
   *
   * @param subscriptionId ID de la suscripción en Culqi (sxn_...).
   * @returns suscripción con id y status actual.
   */
  async getSubscription(subscriptionId: string): Promise<CulqiSubscription> {
    return this.request<CulqiSubscription>(
      ENDPOINT_SUBSCRIPTION_BY_ID(subscriptionId),
      "GET",
    );
  }

  /**
   * Cancela una suscripción en Culqi.
   *
   * VERIFY: método HTTP (puede ser DELETE o PATCH según la versión de la API).
   *
   * @param subscriptionId ID de la suscripción en Culqi (sxn_...).
   * @returns respuesta vacía o con status cancelado.
   */
  async cancelSubscription(
    subscriptionId: string,
  ): Promise<CulqiSubscription> {
    return this.request<CulqiSubscription>(
      ENDPOINT_SUBSCRIPTION_CANCEL(subscriptionId),
      "DELETE",
    );
  }

  /**
   * Crea un cargo único en Culqi (usado para Yape).
   *
   * VERIFY: para Yape, source_id = token Yape generado por Culqi.js.
   * amount: entero en céntimos (PEN). VERIFY: si Culqi espera céntimos o soles enteros.
   *
   * @param data.amount         Monto en céntimos (Int).
   * @param data.currency_code  Moneda ISO 4217 (ej. "PEN").
   * @param data.email          Email del pagador.
   * @param data.source_id      Token del medio de pago (tkn_... para Yape).
   * @returns cargo con id (chr_...) y outcome.
   */
  async createCharge(data: {
    amount: number;
    currency_code: string;
    email: string;
    source_id: string;
  }): Promise<CulqiCharge> {
    return this.request<CulqiCharge>(ENDPOINT_CHARGES, "POST", {
      amount: data.amount,
      currency_code: data.currency_code,
      email: data.email,
      source_id: data.source_id,
    });
  }

  /**
   * Obtiene el estado de un cargo en Culqi.
   *
   * VERIFY: campos de respuesta (outcome.type, status).
   *
   * @param chargeId ID del cargo en Culqi (chr_...).
   * @returns cargo con id, outcome y status.
   */
  async getCharge(chargeId: string): Promise<CulqiCharge> {
    return this.request<CulqiCharge>(ENDPOINT_CHARGE_BY_ID(chargeId), "GET");
  }
}
