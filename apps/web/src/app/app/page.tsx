import { AppHeader } from "@/components/layout/AppHeader";
import { HomeSearch } from "@/components/search/HomeSearch";

/**
 * Home search-first de Edubba (design system "Clinical Minimal").
 *
 * Es la pantalla principal de la APLICACIÓN (vive en `/app`; la landing de
 * marketing ocupa `/`). Barra superior fina (wordmark enlazado a `/app` + país +
 * estado offline + accesos a módulos según plan) y un hero centrado con
 * el SearchBar grande y los chips de búsquedas recientes.
 *
 * El header (`AppHeader`) trae su propio `MeProvider` para alimentar `AppNav` y
 * `UserMenu`. `HomeSearch` no depende del contexto de perfil.
 *
 * @returns la pantalla principal de la app web
 */
export default function AppHomePage(): JSX.Element {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      {/* Hero centrado */}
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-8 px-4 py-16 sm:px-6">
        <h1 className="text-center font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Referencia farmacológica inteligente
        </h1>

        <HomeSearch />
      </main>
    </div>
  );
}
