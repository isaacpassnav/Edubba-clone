import Link from "next/link";
import {
  Activity,
  ArrowRight,
  ChevronDown,
  FileText,
  FlaskConical,
  GitCompareArrows,
  Calculator,
  HeartPulse,
  Moon,
  Pill,
  Search,
  Stethoscope,
  WifiOff,
} from "lucide-react";
import { LandingPricingSection } from "@/components/landing/LandingPricingSection";
import { SIGNUP_ENABLED } from "@/lib/featureFlags";
import { DemoRequestWidget } from "@/components/demo/DemoRequestWidget";

/** Una feature de la landing (icono lucide + título + descripción). */
interface Feature {
  /** Componente de icono de lucide-react. */
  readonly icon: typeof Search;
  /** Título corto de la feature. */
  readonly title: string;
  /** Descripción de una o dos líneas. */
  readonly description: string;
}

/**
 * Catálogo de features destacadas en la landing. Se itera para construir el
 * grid responsive (1/2/3 columnas). Mantener 4–6 items.
 */
const FEATURES: readonly Feature[] = [
  {
    icon: Search,
    title: "Búsqueda multimodal",
    description:
      "Encuentra fármacos por texto, voz o código de barras. Resultados al instante mientras escribes.",
  },
  {
    icon: FileText,
    title: "Fichas completas en español",
    description:
      "Más de 1000 fármacos con posología, mecanismo, contraindicaciones y efectos adversos.",
  },
  {
    icon: GitCompareArrows,
    title: "Verificador de interacciones",
    description:
      "Compara hasta 5 fármacos y visualiza la severidad de cada par con manejo clínico sugerido.",
  },
  {
    icon: Calculator,
    title: "Calculadoras clínicas",
    description:
      "Dosificación, función renal y antropometría a pie de cama, al estilo MDCalc.",
  },
  {
    icon: WifiOff,
    title: "PWA offline",
    description:
      "Instálala y consulta el top de fármacos sin conexión. Pensada para clínicas y zonas sin señal.",
  },
  {
    icon: Moon,
    title: "Modo oscuro por defecto",
    description:
      "Interfaz de bajo brillo, legible en quirófanos y salas con luz tenue. Accesible y con buen contraste.",
  },
] as const;

/**
 * Capa de fondo animada del hero (sólo decorativa, `aria-hidden`).
 *
 * Logra el efecto "se mueve como video" sin asset de video: dos manchas de
 * gradiente radial (mesh) con `blur` grande que derivan lento en direcciones
 * opuestas, más formas SVG flotantes (anillos tipo molécula y una cruz médica)
 * que suben/bajan con micro-rotación. Todas las animaciones se aplican con
 * `motion-safe:` → si el usuario pidió menos movimiento, el hero queda estático.
 *
 * @returns el fondo decorativo del hero
 */
function HeroBackground(): JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Capa mesh 1 — halo teal que deriva en diagonal. */}
      <div className="absolute -left-1/4 top-[-15%] h-[70vh] w-[70vh] rounded-full bg-[radial-gradient(circle,theme(colors.primary.DEFAULT)_0%,transparent_70%)] opacity-30 blur-3xl motion-safe:animate-hero-drift" />

      {/* Capa mesh 2 — halo frío (surface elevado) en contramovimiento. */}
      <div className="absolute -right-1/4 bottom-[-20%] h-[80vh] w-[80vh] rounded-full bg-[radial-gradient(circle,#2563EB_0%,transparent_70%)] opacity-20 blur-3xl motion-safe:animate-hero-drift-alt" />

      {/* Capa mesh 3 — acento teal claro central, pulso de opacidad. */}
      <div className="absolute left-1/2 top-1/3 h-[50vh] w-[50vh] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,theme(colors.primary.hover)_0%,transparent_70%)] opacity-20 blur-3xl motion-safe:animate-hero-pulse" />

      {/* Íconos médicos flotantes (lucide), desincronizados y con movimiento amplio. */}
      <Pill
        aria-hidden="true"
        className="absolute left-[8%] top-[20%] h-20 w-20 text-primary/40 motion-safe:animate-hero-float"
      />
      <HeartPulse
        aria-hidden="true"
        className="absolute right-[4%] top-[8%] h-14 w-14 text-primary-hover/35 motion-safe:animate-hero-float-slow sm:right-[11%] sm:top-[26%] sm:h-24 sm:w-24"
      />
      <Stethoscope
        aria-hidden="true"
        className="absolute bottom-[20%] right-[20%] h-16 w-16 text-primary/30 motion-safe:animate-hero-float"
      />
      <FlaskConical
        aria-hidden="true"
        className="absolute bottom-[24%] left-[16%] h-20 w-20 text-primary-hover/30 motion-safe:animate-hero-float-slow"
      />
      <Activity
        aria-hidden="true"
        className="absolute left-[44%] top-[14%] hidden h-14 w-14 text-primary/25 motion-safe:animate-hero-float sm:block"
      />

      {/* Velo inferior para fundir el hero con la sección de features. */}
      <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-background" />
    </div>
  );
}

/**
 * Landing de marketing de Edubba (ruta `/`, Server Component).
 *
 * Estructura: header fino (wordmark + "Entrar" → `/app` + "Ver más") · hero a
 * pantalla completa con fondo animado en CSS/SVG (mesh en deriva + moléculas
 * flotantes, respetando `prefers-reduced-motion`), headline, subhead y CTAs ·
 * sección `#features` con cards de íconos lucide · CTA final. El Footer global
 * lo aporta el layout raíz.
 *
 * La app de búsqueda vive ahora en `/app`.
 *
 * @returns la página de marketing en la raíz del sitio
 */
export default function LandingPage(): JSX.Element {
  return (
    <div className="flex flex-col">
      {/* Header fino de la landing (sticky para que "Entrar" siga a mano). */}
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Edubba
          </Link>
          <nav aria-label="Acciones principales" className="flex items-center gap-2 sm:gap-3">
            <a
              href="#features"
              className="hidden min-h-[44px] items-center rounded-lg px-3 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:inline-flex"
            >
              Conocer más
            </a>
            <a
              href="#planes"
              className="hidden min-h-[44px] items-center rounded-lg px-3 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:inline-flex"
            >
              Planes
            </a>
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-sm font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Iniciar sesión
            </Link>
            {SIGNUP_ENABLED && (
              <Link
                href="/registro"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                Probar gratis
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            )}
          </nav>
        </div>
      </header>

      {/* HERO a pantalla completa con fondo animado. */}
      <section className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-24 text-center sm:px-6">
        <HeroBackground />

        {/* Contenido del hero (por encima del fondo). */}
        <div className="relative z-10 mx-auto flex max-w-3xl flex-col items-center gap-6">
          {/* <span className="inline-flex items-center rounded-full border border-primary-hover/40 bg-primary/10 px-3 py-1 text-xs font-medium text-primary-hover">
            Referencia farmacológica inteligente
          </span> */}

          <h1 className="font-display text-4xl font-semibold leading-[1.1] tracking-tight text-text sm:text-5xl lg:text-6xl">
            Inteligencia farmacológica{" "}
            <span className="text-primary-hover">al instante</span>
          </h1>

          <p className="max-w-2xl text-balance text-base leading-relaxed text-text sm:text-lg">
            Más de <span className="font-semibold text-text">1.000 fármacos</span> en
            español: posología, interacciones, mecanismo y efectos adversos. Buscá
            por texto, voz o código de barras — online y offline.
          </p>
          <p className="text-sm text-text-muted">
            Para profesionales y estudiantes de la salud.
          </p>
        </div>

        {/* Indicador de scroll (decorativo). */}
        <a
          href="#features"
          aria-label="Ir a las características"
          className="absolute bottom-8 left-1/2 z-10 -translate-x-1/2 rounded-full p-2 text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronDown
            aria-hidden="true"
            className="h-6 w-6 motion-safe:animate-bounce"
          />
        </a>
      </section>

      {/* SECCIÓN DE FEATURES */}
      <section
        id="features"
        aria-labelledby="features-title"
        className="border-t border-border bg-background px-4 py-20 sm:px-6"
      >
        <div className="mx-auto w-full max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2
              id="features-title"
              className="font-display text-3xl font-semibold tracking-tight text-text sm:text-4xl"
            >
              Todo lo que necesitas a pie de cama
            </h2>
            <p className="mt-4 text-base leading-relaxed text-text-muted">
              Una sola herramienta para consultar, comparar y calcular — rápida,
              en español y siempre disponible.
            </p>
          </div>

          <ul className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <li
                  key={feature.title}
                  className="group rounded-2xl border border-border bg-surface p-6 transition-colors hover:border-primary/50"
                >
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <h3 className="mt-4 font-display text-lg font-semibold text-text">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-text-muted">
                    {feature.description}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* SECCIÓN DE PLANES */}
      <LandingPricingSection />

      {/* CTA FINAL — solo cuando el auto-registro está abierto (beta cerrada lo oculta). */}
      {SIGNUP_ENABLED && (
        <section
          aria-labelledby="cta-title"
          className="border-t border-border bg-background px-4 py-20 sm:px-6"
        >
          <div className="mx-auto w-full max-w-4xl rounded-3xl border border-border bg-surface px-6 py-14 text-center sm:px-12">
            <h2
              id="cta-title"
              className="font-display text-3xl font-semibold tracking-tight text-text sm:text-4xl"
            >
              7 días gratis, sin tarjeta
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-text-muted">
              Verificás tu correo y tenés acceso total al instante. Sin fricción,
              sin instalación obligatoria.
            </p>
            <Link
              href="/registro"
              className="mt-8 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-8 text-base font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Probar 7 días gratis
              <ArrowRight aria-hidden="true" className="h-5 w-5" />
            </Link>
          </div>
        </section>
      )}

      {/* CTA DE SOLICITUD DE PRUEBA — visible en beta cerrada como alternativa al signup. */}
      {!SIGNUP_ENABLED && (
        <section
          aria-labelledby="demo-cta-title"
          className="border-t border-border bg-background px-4 py-20 sm:px-6"
        >
          <div className="mx-auto w-full max-w-4xl rounded-3xl border border-border bg-surface px-6 py-14 text-center sm:px-12">
            <h2
              id="demo-cta-title"
              className="font-display text-3xl font-semibold tracking-tight text-text sm:text-4xl"
            >
              Acceso anticipado
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-text-muted">
              Estamos en acceso por invitación. Dejanos tus datos y te enviamos
              las credenciales de prueba en menos de 48 h. Sin costo, sin tarjeta.
            </p>
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <DemoRequestWidget
                buttonLabel="Solicita tu prueba gratis"
                buttonVariant="primary"
              />
              <Link
                href="/login"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border px-6 text-sm font-medium text-text-muted transition-colors hover:border-primary hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Ya tengo cuenta
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
