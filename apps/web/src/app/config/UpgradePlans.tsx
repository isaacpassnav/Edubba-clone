"use client";

/**
 * UpgradePlans — selector de plan colapsable en /config.
 *
 * Responsabilidades:
 * 1. Mostrar el estado actual del plan de forma compacta (badge + botón "Mejorar plan").
 * 2. Al hacer click en el botón, expandir las cards de upgrade (solo tiers superiores al actual).
 * 3. Toggle Mensual/Anual (default Anual) con etiqueta de ahorro calculada.
 * 4. Cards filtradas: estudiante → [profesional, ilimitado]; profesional → [ilimitado];
 *    ilimitado → sin upgrade; trial activo → todos los tiers.
 * 5. Cada card abre Culqi Checkout V4 con el amount del tier+intervalo elegido.
 *    Al obtener el token, llama POST /api/billing/checkout con {token_id, method, tier, interval}.
 * 6. Botón Yape por card: fuerza interval='monthly' (pase de 1 mes, sin renovación).
 * 7. Si el usuario ya tiene un plan pagado: muestra "Plan activo" + opción de gestión.
 * 8. Carga el script de Culqi Checkout V4 vía next/script (afterInteractive).
 * 9. Confirmación asíncrona: polling a GET /api/billing/subscription (máx 5 intentos × 3 s).
 *
 * Restricciones de seguridad:
 * - Solo se usa NEXT_PUBLIC_CULQI_PUBLIC_KEY (clave pública) en el cliente.
 * - Los montos reales del cobro los fija el backend; las variables NEXT_PUBLIC_PRICE_CENTS_*
 *   son solo para display en la UI.
 * - El token tokenizado por Culqi.js se envía a /api/billing/checkout con Bearer JWT.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import {
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Loader2,
  Smartphone,
  BadgeCheck,
  ExternalLink,
  Clock,
} from "lucide-react";
import type {
  CheckoutRequest,
  CheckoutResponse,
  Plan,
  PaidTier,
  BillingInterval,
  SubscriptionDTO,
} from "@medex/types";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";
import {
  TIERS,
  TierConfig,
  formatPricePEN,
  getPriceCents,
  annualSavingsCents,
} from "@/lib/plans";

// ---------------------------------------------------------------------------
// Tipado mínimo de la API de Culqi Checkout V4 (window global).
// VERIFY: estos tipos se basan en la documentación pública de Culqi Checkout V4.
// ---------------------------------------------------------------------------

/** Configuración de Culqi.settings — propiedades mínimas verificadas. */
interface CulqiSettings {
  title: string;
  currency: string;
  /** Monto en céntimos (entero). */
  amount: number;
  description?: string;
}

/** Token de tarjeta generado por Culqi.js. */
interface CulqiToken {
  id: string;
  email?: string;
}

/** Orden de Culqi (flujo alternativo, ej. Yape). */
interface CulqiOrder {
  id?: string;
}

/** Error retornado por Culqi.js cuando el usuario cancela o hay un problema. */
interface CulqiError {
  merchant_message?: string;
  user_message?: string;
}

/** Interfaz mínima del objeto global `window.Culqi` (Checkout V4). */
interface CulqiGlobal {
  publicKey: string;
  settings: (config: CulqiSettings) => void;
  open: () => void;
  close: () => void;
  token: CulqiToken | null;
  order: CulqiOrder | null;
  error: CulqiError | null;
}

// Ampliar el tipo global de Window para incluir `Culqi` y el callback `culqi`.
declare global {
  interface Window {
    /** SDK de Culqi Checkout V4 montado por el script externo. */
    Culqi?: CulqiGlobal;
    /**
     * Callback invocado por Culqi.js al completar/cancelar el checkout.
     * Debe definirse ANTES de llamar a Culqi.open().
     */
    culqi?: () => void;
  }
}

// ---------------------------------------------------------------------------
// Tipos internos del componente
// ---------------------------------------------------------------------------

/** Estado del proceso de pago. */
type PaymentState =
  | "idle"
  | "opening"
  | "processing"
  | "polling"
  | "success"
  | "pending_async"
  | "error";

/** Mensaje de feedback al usuario. */
interface Feedback {
  type: "ok" | "error" | "info";
  message: string;
}

/** Medio de pago seleccionado en el botón activo. */
type PaymentMethod = "card" | "yape";

/**
 * Contexto de la acción de checkout pendiente (qué tier, intervalo y método
 * está en progreso). Necesario para el callback de Culqi que no recibe parámetros.
 */
interface PendingCheckout {
  tier: PaidTier;
  interval: BillingInterval;
  method: PaymentMethod;
}

// ---------------------------------------------------------------------------
// Orden de tiers: estudiante < profesional < ilimitado
// ---------------------------------------------------------------------------

/** Posición ordinal de cada tier pagado (mayor = más alto). */
const TIER_ORDER: Record<PaidTier, number> = {
  estudiante: 0,
  profesional: 1,
  ilimitado: 2,
} as const;

/**
 * Filtra los tiers que son estrictamente superiores al plan actual.
 *
 * Reglas:
 *   - trial activo → todos los tiers (el usuario debe convertirse).
 *   - estudiante  → profesional, ilimitado.
 *   - profesional → ilimitado.
 *   - ilimitado   → [] (ya en el máximo).
 *   - trial expirado (plan "trial", is_trial false) → todos los tiers.
 *
 * @param currentPlan plan almacenado del usuario
 * @returns sub-array de TIERS que se pueden comprar como upgrade
 */
function getUpgradeTiers(currentPlan: Plan): typeof TIERS[number][] {
  // Trial (activo o expirado) → mostrar todos para convertir.
  if (currentPlan === "trial") {
    return [...TIERS];
  }
  // Plan pagado: mostrar solo tiers superiores al actual.
  const currentOrder = TIER_ORDER[currentPlan as PaidTier] ?? -1;
  return TIERS.filter(
    (t) => TIER_ORDER[t.id] > currentOrder,
  );
}

/**
 * Calcula los días completos restantes hasta una fecha ISO 8601.
 *
 * @param isoDate fecha ISO 8601 de expiración
 * @returns días restantes (entero, mínimo 0)
 */
function daysRemaining(isoDate: string): number {
  const endMs = new Date(isoDate).getTime();
  const diffMs = endMs - Date.now();
  return diffMs > 0 ? Math.ceil(diffMs / (1000 * 60 * 60 * 24)) : 0;
}

/**
 * Obtiene el access token de Supabase del browser client.
 *
 * @returns el access token JWT o null si no hay sesión
 */
async function getAccessToken(): Promise<string | null> {
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Props del componente
// ---------------------------------------------------------------------------

/** Props de `UpgradePlans`. */
interface UpgradePlansProps {
  /** Plan actual del usuario (leído desde la sesión SSR en /config). */
  plan: Plan;
  /** Fin del trial en ISO 8601, o null si no aplica (deriva activo/expirado por fecha). */
  trialEndsAt: string | null;
}

// ---------------------------------------------------------------------------
// Sub-componente: card de tier individual
// ---------------------------------------------------------------------------

/** Props de la card de un tier. */
interface TierCardProps {
  tier: TierConfig;
  interval: BillingInterval;
  /** Plan actual del usuario (para saber si ya tiene este tier activo). */
  currentPlan: Plan;
  /** Estado de pago global del formulario (para deshabilitar botones durante proceso). */
  paymentState: PaymentState;
  /** Referencia al checkout pendiente (tier+interval+method que se está procesando). */
  pendingCheckout: PendingCheckout | null;
  /** Indica si el SDK de Culqi ya está listo para abrir. */
  culqiReady: boolean;
  /** Handler para abrir el checkout de Culqi con un tier, intervalo y método. */
  onCheckout: (tier: PaidTier, interval: BillingInterval, method: PaymentMethod) => void;
}

/**
 * Card individual de un tier de plan.
 *
 * Muestra precio, bullets y botones de pago (tarjeta + Yape).
 * Si el usuario ya tiene este tier activo, muestra estado activo.
 *
 * @param props configuración del tier y estado del formulario
 * @returns la card del tier
 */
function TierCard({
  tier,
  interval,
  currentPlan,
  paymentState,
  pendingCheckout,
  culqiReady,
  onCheckout,
}: TierCardProps): JSX.Element {
  const Icon = tier.icon;
  const isActive = currentPlan === tier.id;
  const isProcessing = paymentState === "processing" || paymentState === "polling" || paymentState === "pending_async";
  const priceCents = getPriceCents(tier.id, interval);
  const priceLabel = formatPricePEN(priceCents);

  // Determina si el spinner de carga corresponde a un botón específico.
  const isCardProcessing =
    isProcessing &&
    pendingCheckout?.tier === tier.id &&
    pendingCheckout?.method === "card";
  const isYapeProcessing =
    isProcessing &&
    pendingCheckout?.tier === tier.id &&
    pendingCheckout?.method === "yape";

  const isRecommended = tier.id === "profesional";

  return (
    <article
      aria-label={`Plan ${tier.label}`}
      className={`relative flex flex-col rounded-2xl border bg-surface p-5 transition-shadow ${
        isRecommended
          ? "border-primary shadow-md shadow-primary/10"
          : tier.highlightClass
      }`}
    >
      {/* Badge de recomendado / mejor valor */}
      {tier.badge && (
        <span
          aria-label={`${tier.badge}`}
          className={`absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-0.5 text-xs font-semibold ${
            isRecommended
              ? "bg-primary text-background"
              : "bg-surface-elevated text-text-muted border border-border"
          }`}
        >
          {tier.badge}
        </span>
      )}

      {/* Encabezado: icono + nombre */}
      <div className="flex items-center gap-2">
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
        <h3 className="font-display text-sm font-semibold text-text">{tier.label}</h3>
      </div>

      {/* Precio */}
      <div className="mt-3">
        <span className="font-display text-2xl font-bold text-text">{priceLabel}</span>
        <span className="ml-1 text-xs text-text-muted">
          {interval === "annual" ? "/año" : "/mes"}
        </span>
        {interval === "annual" && (
          <p className="mt-0.5 text-xs text-primary">
            Equivale a {formatPricePEN(Math.round(priceCents / 12))}/mes
          </p>
        )}
      </div>

      {/* Lista de beneficios */}
      <ul
        className="mt-4 flex-1 space-y-1.5 text-xs text-text-muted"
        aria-label={`Beneficios del plan ${tier.label}`}
      >
        {tier.bullets.map((bullet) => (
          <li key={bullet} className="flex items-start gap-2">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span>{bullet}</span>
          </li>
        ))}
        {/* Bloque "próximamente" — solo en Ilimitado, marcado como NO garantizado */}
        {tier.id === "ilimitado" && (
          <li className="flex items-start gap-2 opacity-60">
            <Clock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" />
            <span>
              <em>En evaluación (sin fecha comprometida):</em> repositorio propio de
              casos e integración IA
            </span>
          </li>
        )}
      </ul>

      {/* Estado activo */}
      {isActive ? (
        <div
          className="mt-4 flex items-center gap-2 rounded-xl bg-primary/10 px-4 py-2.5 text-sm font-medium text-primary"
          aria-label={`Plan ${tier.label} activo`}
        >
          <BadgeCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
          Plan activo
        </div>
      ) : (
        /* Botones de pago */
        <div className="mt-4 flex flex-col gap-2">
          {/* Botón: pagar con tarjeta */}
          <button
            type="button"
            onClick={() => onCheckout(tier.id, interval, "card")}
            disabled={isProcessing || !culqiReady}
            aria-label={`Pagar plan ${tier.label} con tarjeta — ${priceLabel} ${interval === "annual" ? "al año" : "al mes"}`}
            aria-busy={isCardProcessing}
            className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${
              isRecommended
                ? "bg-primary text-background hover:bg-primary/90"
                : "border border-primary bg-transparent text-primary hover:bg-primary/10"
            }`}
          >
            {isCardProcessing ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <CreditCard aria-hidden="true" className="h-4 w-4" />
            )}
            {isCardProcessing ? "Procesando…" : "Pagar con tarjeta"}
          </button>

          {/* Botón: pagar con Yape (siempre mensual — pase de 1 mes) */}
          <button
            type="button"
            onClick={() => onCheckout(tier.id, "monthly", "yape")}
            disabled={isProcessing || !culqiReady}
            aria-label={`Pagar plan ${tier.label} con Yape — ${formatPricePEN(getPriceCents(tier.id, "monthly"))} pase de 1 mes, sin renovación automática`}
            aria-busy={isYapeProcessing}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-transparent px-4 text-sm font-medium text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isYapeProcessing ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Smartphone aria-hidden="true" className="h-4 w-4" />
            )}
            {isYapeProcessing ? "Procesando…" : "Yape · pase 1 mes"}
          </button>
          {/* Aclaración Yape (sin renovación automática) */}
          <p className="text-center text-xs text-text-muted" aria-live="polite">
            Yape: pase de 1 mes · {formatPricePEN(getPriceCents(tier.id, "monthly"))} · sin renovación
          </p>
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Selector de planes colapsable con tiers filtrados según el plan actual.
 *
 * Flujo de estados:
 * - trial activo: muestra días restantes + botón para expandir todos los tiers.
 * - plan pagado (profesional/ilimitado): muestra estado activo + gestión.
 *   Si es profesional, permite upgrade a ilimitado expandiendo la card.
 * - estudiante: muestra plan actual + botón para expandir upgrades disponibles.
 * - trial expirado: muestra los 3 tiers para convertir.
 *
 * @param props plan actual, is_trial y fecha de fin de trial del usuario
 * @returns la sección de selección de planes con colapsado por defecto
 */
export function UpgradePlans({ plan, trialEndsAt }: UpgradePlansProps): JSX.Element {
  const router = useRouter();

  // Toggle de intervalo: default "annual" (mejor conversión percibida y ahorro mayor).
  const [interval, setInterval] = useState<BillingInterval>("annual");

  // Estado del proceso de pago global.
  const [paymentState, setPaymentState] = useState<PaymentState>("idle");
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  // Guarda el checkout pendiente (tier + interval + method) para el callback de Culqi.
  const pendingCheckout = useRef<PendingCheckout | null>(null);

  // Indica si el SDK de Culqi ya está cargado y listo.
  const [culqiReady, setCulqiReady] = useState(false);

  // Estado de colapso de la sección de planes. Por defecto compacto (false).
  const [expanded, setExpanded] = useState(false);

  // Tiers disponibles para upgrade según el plan actual.
  const upgradeTiers = getUpgradeTiers(plan);
  // El plan ilimitado no tiene upgrade posible.
  const hasUpgradeAvailable = upgradeTiers.length > 0;

  // Contadores de polling (máx 5 intentos × 3 s = 15 s de espera).
  const pollCount = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Limpia el timer de polling al desmontar el componente.
  useEffect(() => {
    return () => {
      if (pollTimer.current !== null) {
        clearTimeout(pollTimer.current);
      }
    };
  }, []);

  /**
   * Llama al endpoint de checkout con el token generado por Culqi.
   * Maneja loading, errores y estado pending_confirmation.
   *
   * @param tokenId ID del token de Culqi (tkn_...)
   * @param checkout contexto de la operación en curso
   */
  const submitCheckout = useCallback(
    async (tokenId: string, checkout: PendingCheckout): Promise<void> => {
      setPaymentState("processing");
      setFeedback(null);

      const token = await getAccessToken();
      if (!token) {
        setPaymentState("error");
        setFeedback({ type: "error", message: "Sesión expirada. Por favor, volvé a iniciar sesión." });
        return;
      }

      const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
      const body: CheckoutRequest = {
        token_id: tokenId,
        method: checkout.method,
        tier: checkout.tier,
        // Yape siempre es mensual (pase de 1 mes); la selección de intervalo del toggle
        // solo aplica a tarjeta. Se envía el intervalo real que viene del pendingCheckout.
        interval: checkout.interval,
      };

      try {
        const res = await fetch(`${apiBase}/api/billing/checkout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          setPaymentState("error");
          setFeedback({
            type: "error",
            message:
              res.status === 402
                ? "El pago fue rechazado. Verificá los datos de tu tarjeta."
                : `Error al procesar el pago (${res.status}). ${errText ? errText : "Intentá de nuevo."}`,
          });
          return;
        }

        const data = (await res.json()) as CheckoutResponse;

        if (data.plan === "profesional" || data.plan === "ilimitado" || data.plan === "estudiante") {
          // Plan activo inmediatamente: refrescar la UI.
          setPaymentState("success");
          setFeedback({ type: "ok", message: "Plan activado. Gracias por tu suscripción." });
          router.refresh();
          return;
        }

        if (data.status === "pending_confirmation") {
          // Confirmación asíncrona (webhook): iniciar polling corto.
          setPaymentState("pending_async");
          setFeedback({
            type: "info",
            message: "Estamos confirmando tu pago… Esto puede tomar unos segundos.",
          });
          pollCount.current = 0;
          startPolling(token, apiBase);
          return;
        }

        // Cualquier otro estado: actualizar la UI.
        setPaymentState("success");
        setFeedback({ type: "ok", message: "Pago procesado. Actualizando tu plan…" });
        router.refresh();
      } catch (error) {
        console.error("[Edubba] Error al procesar el checkout:", error);
        setPaymentState("error");
        setFeedback({ type: "error", message: "Error de red al procesar el pago. Intentá de nuevo." });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router],
  );

  /**
   * Polling a GET /api/billing/subscription hasta confirmar el plan activo.
   * Máximo 5 intentos con 3 s de intervalo.
   *
   * @param accessToken token de Supabase para el header Authorization
   * @param apiBase URL base de la API sin barra final
   */
  function startPolling(accessToken: string, apiBase: string): void {
    const MAX_POLLS = 5;
    const POLL_INTERVAL_MS = 3000;

    async function poll(): Promise<void> {
      pollCount.current += 1;

      try {
        const res = await fetch(`${apiBase}/api/billing/subscription`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
        });

        if (res.ok) {
          const sub = (await res.json()) as SubscriptionDTO | null;
          if (sub?.status === "active") {
            setPaymentState("success");
            setFeedback({ type: "ok", message: "Plan activado. Gracias por tu suscripción." });
            router.refresh();
            return;
          }
        }
      } catch {
        // Error de red durante el polling: no interrumpir, intentar de nuevo.
      }

      if (pollCount.current < MAX_POLLS) {
        pollTimer.current = setTimeout(() => void poll(), POLL_INTERVAL_MS);
      } else {
        // Agotamos los intentos: mostrar mensaje de espera manual.
        setPaymentState("pending_async");
        setFeedback({
          type: "info",
          message:
            "Recibirás un correo cuando se confirme tu pago. Si ya pagaste, recargá la página en unos minutos.",
        });
      }
    }

    pollTimer.current = setTimeout(() => void poll(), POLL_INTERVAL_MS);
  }

  /**
   * Configura el SDK de Culqi y define el callback global `window.culqi`.
   * Se llama una vez cuando el script externo termina de cargar (onLoad).
   */
  const handleCulqiLoad = useCallback((): void => {
    if (!window.Culqi) {
      console.error("[Edubba] Culqi SDK no se cargó correctamente.");
      return;
    }

    window.Culqi.publicKey = env.NEXT_PUBLIC_CULQI_PUBLIC_KEY;

    // Configuración inicial con valores del primer tier activo.
    window.Culqi.settings({
      title: "Edubba",
      currency: "PEN",
      amount: env.NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_MONTHLY,
      description: "Plan Edubba",
    });

    /**
     * Callback global que Culqi.js invoca al terminar el checkout (éxito o error).
     * Se ejecuta en el contexto de window; usamos la ref `pendingCheckout` para
     * saber qué tier/interval/method se estaba procesando.
     */
    window.culqi = (): void => {
      if (!window.Culqi) {
        return;
      }

      if (window.Culqi.token) {
        // Pago exitoso: token de tarjeta disponible.
        const tokenId = window.Culqi.token.id;
        window.Culqi.close();
        const checkout = pendingCheckout.current;
        if (checkout) {
          void submitCheckout(tokenId, checkout);
        }
        return;
      }

      if (window.Culqi.order) {
        // Flujo con orden (Yape en Checkout V4 puede usar order en lugar de token).
        // VERIFY: confirmar si el flujo Yape en Checkout V4 usa order o token.
        const orderId = window.Culqi.order.id;
        if (orderId) {
          window.Culqi.close();
          const checkout = pendingCheckout.current;
          if (checkout) {
            void submitCheckout(orderId, checkout);
          }
        }
        return;
      }

      if (window.Culqi.error) {
        // El usuario canceló o hubo un error en el checkout.
        const msg =
          window.Culqi.error.user_message ??
          window.Culqi.error.merchant_message ??
          "Pago cancelado.";
        setPaymentState("idle");
        setFeedback({ type: "error", message: msg });
      }
    };

    setCulqiReady(true);
  }, [submitCheckout]);

  /**
   * Abre el modal de Culqi Checkout configurado para un tier, intervalo y método.
   * Yape fuerza interval='monthly' (pase de 1 mes, sin renovación automática).
   *
   * @param tier tier de suscripción a comprar
   * @param requestedInterval intervalo del toggle (puede ser sobreescrito por Yape)
   * @param method medio de pago seleccionado
   */
  const openCheckout = useCallback(
    (tier: PaidTier, requestedInterval: BillingInterval, method: PaymentMethod): void => {
      if (!window.Culqi || !culqiReady) {
        setFeedback({ type: "error", message: "El sistema de pago no está listo. Recargá la página." });
        return;
      }

      // Yape siempre es pase mensual (no recurre anualmente).
      const effectiveInterval: BillingInterval = method === "yape" ? "monthly" : requestedInterval;

      const checkout: PendingCheckout = { tier, interval: effectiveInterval, method };
      pendingCheckout.current = checkout;
      setPaymentState("opening");
      setFeedback(null);

      const amount = getPriceCents(tier, effectiveInterval);
      const tierLabel = TIERS.find((t) => t.id === tier)?.label ?? tier;
      const intervalLabel = effectiveInterval === "annual" ? "Anual" : method === "yape" ? "Yape (1 mes)" : "Mensual";

      // VERIFY: confirmar que re-llamar settings() antes de open() actualiza el monto.
      window.Culqi.settings({
        title: `Edubba ${tierLabel}`,
        currency: "PEN",
        amount,
        description: `Plan ${tierLabel} — ${intervalLabel}`,
      });
      window.Culqi.open();
    },
    [culqiReady],
  );

  // ---------------------------------------------------------------------------
  // Renderizado: plan ilimitado activo (tope máximo — sin upgrade posible)
  // ---------------------------------------------------------------------------
  if (plan === "ilimitado" && paymentState !== "success") {
    return (
      <div className="space-y-4" aria-label="Estado del plan Ilimitado activo">
        <div className="flex items-center gap-3">
          <BadgeCheck aria-hidden="true" className="h-6 w-6 shrink-0 text-primary" />
          <div>
            <p className="font-display text-sm font-semibold text-text">
              Plan Ilimitado activo
            </p>
            <p className="text-xs text-text-muted">
              Acceso completo a todos los módulos y profesiones.
            </p>
          </div>
        </div>
        <p className="rounded-xl bg-surface-elevated px-4 py-3 text-xs text-text-muted">
          Ya tenés el plan máximo de Edubba.
        </p>
        <a
          href="mailto:soporte.edubba@gmail.com?subject=Gestionar%20suscripción%20Edubba"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border px-4 text-sm font-medium text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Gestionar o cancelar suscripción activa por correo"
        >
          <ExternalLink aria-hidden="true" className="h-4 w-4" />
          Gestionar / Cancelar suscripción
        </a>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Renderizado: selector de planes (trial / estudiante / trial expirado)
  // Profesional activo con upgrade disponible a Ilimitado también llega aquí.
  // ---------------------------------------------------------------------------

  const isProcessing =
    paymentState === "processing" ||
    paymentState === "polling" ||
    paymentState === "pending_async";

  // Calcular ahorro anual usando el tier "profesional" como referencia para la etiqueta del toggle.
  const proAnnualSavings = annualSavingsCents("profesional");

  // Aviso de trial activo con días restantes.
  const trialDays = trialEndsAt ? daysRemaining(trialEndsAt) : 0;
  const hasActiveTrial = plan === "trial" && trialDays > 0;

  // Etiqueta del plan actual para mostrar en el estado compacto.
  const currentPlanLabel: Record<string, string> = {
    trial: "Prueba",
    estudiante: "Estudiante",
    profesional: "Profesional",
    ilimitado: "Ilimitado",
  };
  const planLabel = currentPlanLabel[plan] ?? "Prueba";

  return (
    <>
      {/* Script de Culqi Checkout V4 — carga después del hydration. */}
      <Script
        src="https://checkout.culqi.com/js/v4"
        strategy="afterInteractive"
        onLoad={handleCulqiLoad}
        onError={() => {
          console.error("[Edubba] No se pudo cargar el script de Culqi Checkout.");
          setFeedback({
            type: "error",
            message: "No se pudo cargar el sistema de pago. Verificá tu conexión y recargá la página.",
          });
        }}
      />

      <div className="space-y-5">
        {/* ----------------------------------------------------------------
            Estado compacto: muestra el plan actual + botón "Mejorar plan".
            Si el plan es profesional activo (sin ser ilimitado), también
            aparece aquí con un botón de upgrade a Ilimitado.
        ---------------------------------------------------------------- */}

        {/* Aviso de trial activo */}
        {hasActiveTrial && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-xl bg-primary/10 px-4 py-3 text-sm text-primary"
          >
            <Clock aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">
                {trialDays === 1 ? "Te queda 1 día" : `Te quedan ${trialDays} días`} de prueba.
              </span>{" "}
              Elegí un plan para continuar.
            </span>
          </div>
        )}

        {/* Estado compacto de plan activo (para plan profesional activo) */}
        {plan === "profesional" && paymentState !== "success" && (
          <div className="flex items-center gap-3">
            <BadgeCheck aria-hidden="true" className="h-6 w-6 shrink-0 text-primary" />
            <div className="flex-1">
              <p className="font-display text-sm font-semibold text-text">
                Plan {planLabel} activo
              </p>
              <p className="text-xs text-text-muted">
                Acceso a los módulos de tu profesión.
              </p>
            </div>
            <a
              href="mailto:soporte.edubba@gmail.com?subject=Gestionar%20suscripción%20Edubba"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Gestionar suscripción por correo"
            >
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
              Gestionar
            </a>
          </div>
        )}

        {/* Estado compacto para trial/estudiante (solo si no hay upgrade en proceso) */}
        {plan !== "profesional" && paymentState !== "success" && !hasActiveTrial && (
          <div className="flex items-center gap-2 text-sm text-text-muted">
            <span className="rounded-md bg-surface-elevated px-2.5 py-1 text-xs font-semibold text-text">
              Plan {planLabel}
            </span>
            {plan === "trial" && !hasActiveTrial && (
              <span className="text-xs text-text-muted">· Trial expirado</span>
            )}
          </div>
        )}

        {/* Botón para expandir/colapsar las cards de upgrade */}
        {hasUpgradeAvailable && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-controls="upgrade-plans-panel"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-primary bg-transparent px-4 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {expanded ? (
              <>
                <ChevronUp aria-hidden="true" className="h-4 w-4" />
                Ocultar planes
              </>
            ) : (
              <>
                <ChevronDown aria-hidden="true" className="h-4 w-4" />
                {plan === "profesional" ? "Actualizar a Ilimitado" : "Mejorar plan"}
              </>
            )}
          </button>
        )}

        {/* Panel expandible con las cards de upgrade */}
        {expanded && hasUpgradeAvailable && (
          <div id="upgrade-plans-panel" className="space-y-4">
            {/* Toggle Mensual / Anual */}
            <div
              role="radiogroup"
              aria-label="Seleccionar período de facturación"
              className="flex flex-wrap items-center gap-3"
            >
              <span className="text-xs font-medium text-text-muted">Facturación:</span>
              <div className="flex rounded-xl border border-border bg-surface-elevated p-0.5" role="group">
                {(["monthly", "annual"] as const).map((opt) => (
                  <button
                    key={opt}
                    role="radio"
                    aria-checked={interval === opt}
                    type="button"
                    onClick={() => setInterval(opt)}
                    className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      interval === opt
                        ? "bg-surface text-text shadow-sm"
                        : "text-text-muted hover:text-text"
                    }`}
                  >
                    {opt === "monthly" ? "Mensual" : "Anual"}
                  </button>
                ))}
              </div>
              {/* Etiqueta de ahorro anual — visible cuando se selecciona Anual */}
              {interval === "annual" && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary" aria-live="polite">
                  2 meses gratis · ahorrás {formatPricePEN(proAnnualSavings)}
                </span>
              )}
            </div>

            {/* Cards de los tiers disponibles para upgrade (filtrados por plan actual) */}
            <div
              className={`grid gap-4 ${upgradeTiers.length === 1 ? "sm:grid-cols-1 max-w-sm" : upgradeTiers.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
              aria-label="Planes disponibles para upgrade"
            >
              {upgradeTiers.map((tier) => (
                <TierCard
                  key={tier.id}
                  tier={tier}
                  interval={interval}
                  currentPlan={plan}
                  paymentState={paymentState}
                  pendingCheckout={pendingCheckout.current}
                  culqiReady={culqiReady}
                  onCheckout={openCheckout}
                />
              ))}
            </div>

            {/* Spinner de polling (confirmación asíncrona) */}
            {(paymentState === "pending_async" || paymentState === "polling") && (
              <div
                className="flex items-center gap-2 text-sm text-text-muted"
                aria-live="polite"
                aria-label="Verificando confirmación del pago"
              >
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-primary" />
                <span>Verificando confirmación…</span>
              </div>
            )}

            {/* Nota de seguridad */}
            {!isProcessing && (
              <p className="text-xs text-text-muted">
                Pago seguro procesado por{" "}
                <span className="font-medium text-text">Culqi</span>. Tu información bancaria
                nunca llega a los servidores de Edubba.
              </p>
            )}
          </div>
        )}

        {/* Área de feedback accesible (éxito / info / error) — siempre visible */}
        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            aria-live={feedback.type === "error" ? "assertive" : "polite"}
            aria-atomic="true"
            className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${
              feedback.type === "ok"
                ? "bg-severity-none/10 text-severity-none"
                : feedback.type === "error"
                  ? "bg-severity-severe/10 text-severity-severe"
                  : "bg-primary/10 text-primary"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            ) : feedback.type === "error" ? (
              <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}
      </div>
    </>
  );
}
