/**
 * Panel de solicitudes de prueba — Edubba Admin (`/admin/solicitudes`).
 *
 * Server Component que verifica la sesión y carga las solicitudes de acceso de
 * prueba recibidas vía el formulario público. Pasa los datos a `SolicitudesClient`
 * para las interacciones de cambio de estado (PATCH).
 *
 * Solo accesible para super admins (is_admin). Si el fetch devuelve 403,
 * se muestra un aviso amable en vez de un crash.
 *
 * Patrón idéntico a `/admin/feedback/page.tsx`:
 *   1. Verifica sesión (redirect /login si no hay).
 *   2. Llama a listDemoRequests con el access_token.
 *   3. Renderiza SolicitudesClient con la lista inicial.
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Inbox } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { listDemoRequests, type DemoRequest } from "@/lib/demo-requests-api";
import { SolicitudesClient } from "@/components/admin/SolicitudesClient";

// ---------------------------------------------------------------------------
// Página principal
// ---------------------------------------------------------------------------

/**
 * Página del panel de solicitudes de prueba (solo super admin).
 *
 * @returns el listado de solicitudes con controles de cambio de estado
 */
export default async function AdminSolicitudesPage(): Promise<JSX.Element> {
  // 1. Verificar sesión — redirect a /login si no autenticado.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Obtener solicitudes — maneja 403 (no admin) con aviso amable.
  let solicitudes: DemoRequest[] = [];
  let isForbidden = false;

  try {
    solicitudes = await listDemoRequests(session.access_token);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("403")) {
      isForbidden = true;
    } else {
      // Error de red u otro — mostrar vacío con nota.
      solicitudes = [];
    }
  }

  // ---------------------------------------------------------------------------
  // Render: sin acceso
  // ---------------------------------------------------------------------------

  if (isForbidden) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <BackLink />
        <div className="mt-8 flex flex-col items-center gap-3 py-16 text-center">
          <Inbox
            aria-hidden="true"
            className="h-10 w-10 text-text-muted opacity-40"
          />
          <p className="font-medium text-text">Sin acceso</p>
          <p className="text-sm text-text-muted">
            Solo el super administrador puede ver las solicitudes de prueba.
          </p>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Render: listado
  // ---------------------------------------------------------------------------

  const count = solicitudes.length;
  const pendingCount = solicitudes.filter((s) => s.status === "pendiente").length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <BackLink />

      {/* Encabezado */}
      <div className="mb-8 mt-4">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
            Solicitudes de prueba
          </h1>
          {pendingCount > 0 && (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-400">
              {pendingCount} pendiente{pendingCount !== 1 ? "s" : ""}
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {count > 0
            ? `${count} solicitud${count !== 1 ? "es" : ""} recibida${count !== 1 ? "s" : ""}`
            : "Sin solicitudes aún"}
        </p>
      </div>

      {/* Lista — delega a Client Component para interactividad */}
      <SolicitudesClient initialItems={solicitudes} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helper: enlace de retorno
// ---------------------------------------------------------------------------

/**
 * Enlace de retorno al panel de administración principal.
 *
 * @returns el enlace con icono de flecha
 */
function BackLink(): JSX.Element {
  return (
    <Link
      href="/admin"
      className="inline-flex items-center gap-1.5 rounded-lg text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      aria-label="Volver al panel de administración"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      Panel de Revisión
    </Link>
  );
}
