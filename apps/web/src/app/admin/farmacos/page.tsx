/**
 * Hub de revisión de Fármacos.
 *
 * Server Component mínimo: verifica sesión y delega la búsqueda al Client
 * Component FarmacosHub (reusa el SearchBar de la app). La traducción ENG→ESP
 * es ahora un módulo independiente del desplegable (/admin/revision).
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { FarmacosHub } from "@/components/admin/FarmacosHub";

/**
 * Página del hub de fármacos.
 *
 * @returns el buscador de revisión de fármacos
 */
export default async function FarmacosHubPage(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      {/* Encabezado con navegación hacia atrás */}
      <div className="mb-6 flex items-center gap-3">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Volver al panel"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            Fármacos
          </h1>
          <p className="text-sm text-text-muted">
            Busca un fármaco en producción y propón cambios, o agrega uno nuevo.
          </p>
        </div>
      </div>

      <FarmacosHub />
    </div>
  );
}
