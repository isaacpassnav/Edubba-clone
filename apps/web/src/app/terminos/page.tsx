/**
 * Términos y Condiciones — `/terminos`.
 *
 * Describe: qué es Edubba, planes de suscripción, renovación automática,
 * Yape como pase de 1 mes sin renovación, trial de 7 días, cancelación,
 * exención de responsabilidad clínica.
 *
 * Server Component público — no requiere sesión.
 */

import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Términos y Condiciones — Edubba",
  description: "Condiciones de uso de la plataforma Edubba — referencia farmacológica para profesionales de salud.",
};

/** Fecha de última actualización de este documento. */
const LAST_UPDATED = "13 de junio de 2026";

/**
 * Página de Términos y Condiciones.
 *
 * @returns la página `/terminos`
 */
export default function TerminosPage(): JSX.Element {
  return (
    <div className="flex flex-col">
      {/* Header simple */}
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Edubba
          </Link>
        </div>
      </header>

      <main
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6"
        aria-label="Términos y Condiciones"
      >
        <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
          Términos y Condiciones
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          Última actualización: {LAST_UPDATED}
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-text-muted">

          {/* 1. Definición del servicio */}
          <section aria-labelledby="tc-que-es">
            <h2
              id="tc-que-es"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              1. ¿Qué es Edubba?
            </h2>
            <p>
              Edubba (Medical Intelligence Platform) es una plataforma de consulta
              farmacológica de acceso digital, desarrollada con fines educativos y
              referenciales. Ofrece información sobre medicamentos, interacciones,
              calculadoras clínicas y escalas validadas.
            </p>
            <p className="mt-3 rounded-xl border border-border bg-surface px-4 py-3 font-medium text-text">
              Edubba NO es un servicio médico. La información contenida en la plataforma
              tiene carácter informativo y referencial únicamente. No reemplaza el
              juicio clínico de un profesional de la salud habilitado. Toda decisión
              diagnóstica o terapéutica es responsabilidad exclusiva del profesional
              tratante.
            </p>
          </section>

          {/* 2. Aceptación */}
          <section aria-labelledby="tc-aceptacion">
            <h2
              id="tc-aceptacion"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              2. Aceptación de los términos
            </h2>
            <p>
              Al registrarte y usar Edubba aceptas estos Términos y Condiciones. Si no
              estás de acuerdo, no debes usar la plataforma. Nos reservamos el derecho
              de modificar estos términos en cualquier momento; la versión vigente se
              publicará siempre en esta página con la fecha de actualización.
            </p>
          </section>

          {/* 3. Planes y suscripciones */}
          <section aria-labelledby="tc-planes">
            <h2
              id="tc-planes"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              3. Planes de suscripción
            </h2>
            <p>Edubba ofrece tres planes de pago:</p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>
                <span className="font-medium text-text">Estudiante</span> — acceso al
                núcleo de la plataforma (fichas, calculadoras, escalas e interacciones).
              </li>
              <li>
                <span className="font-medium text-text">Profesional</span> — Estudiante
                más módulos premium de la profesión del usuario.
              </li>
              <li>
                <span className="font-medium text-text">Ilimitado</span> — acceso
                completo a todos los módulos de todas las profesiones.
              </li>
            </ul>
            <p className="mt-3">
              Cada plan puede contratarse en modalidad{" "}
              <span className="font-medium text-text">mensual</span> o{" "}
              <span className="font-medium text-text">anual</span>. Los precios
              vigentes se muestran en{" "}
              <Link href="/planes" className="text-primary underline hover:text-primary-hover">
                la sección Planes
              </Link>
              .
            </p>
          </section>

          {/* 4. Trial */}
          <section aria-labelledby="tc-trial">
            <h2
              id="tc-trial"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              4. Período de prueba (trial)
            </h2>
            <p>
              Al registrarte por primera vez recibirás{" "}
              <span className="font-medium text-text">7 días de acceso total</span>{" "}
              sin necesidad de ingresar datos de pago. Una vez finalizado el trial, el
              acceso se limita hasta que elijas y pagues un plan. No se realizará
              ningún cobro automático al terminar el trial.
            </p>
          </section>

          {/* 5. Renovación automática */}
          <section aria-labelledby="tc-renovacion">
            <h2
              id="tc-renovacion"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              5. Renovación automática con tarjeta
            </h2>
            <p>
              Las suscripciones pagadas con{" "}
              <span className="font-medium text-text">tarjeta de crédito o débito</span>{" "}
              se renuevan automáticamente al final de cada período (mensual o anual).
              La renovación se cargará a la misma tarjeta registrada en la pasarela
              de pago. Recibirás una notificación antes de cada cargo.
            </p>
            <p className="mt-3">
              Puedes cancelar la renovación automática en cualquier momento desde tu{" "}
              <span className="font-medium text-text">Configuración → Plan y facturación</span>.
              El acceso se mantendrá hasta el final del período ya pagado.
            </p>
          </section>

          {/* 6. Yape */}
          <section aria-labelledby="tc-yape">
            <h2
              id="tc-yape"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              6. Pago con Yape (pase de 1 mes)
            </h2>
            <p>
              El pago con <span className="font-medium text-text">Yape</span>{" "}
              corresponde a un <em>pase de 1 mes</em> sin renovación automática. Al
              vencer el mes, el acceso se limita nuevamente y el usuario deberá
              realizar un nuevo pago si desea continuar usando la plataforma.
            </p>
            <p className="mt-2">
              El pago con Yape es un cargo único; no se almacenan datos de pago para
              cobros futuros a través de este medio.
            </p>
          </section>

          {/* 7. Cancelación */}
          <section aria-labelledby="tc-cancelacion">
            <h2
              id="tc-cancelacion"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              7. Cancelación
            </h2>
            <p>
              Puedes cancelar tu suscripción en cualquier momento. Al cancelar:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>
                No se realizará el siguiente cobro recurrente.
              </li>
              <li>
                Conservarás acceso hasta el final del período ya pagado.
              </li>
              <li>
                No se emitirá reembolso por el período en curso (ver{" "}
                <Link href="/devoluciones" className="text-primary underline hover:text-primary-hover">
                  Política de Devoluciones
                </Link>
                ).
              </li>
            </ul>
          </section>

          {/* 8. Propiedad intelectual */}
          <section aria-labelledby="tc-pi">
            <h2
              id="tc-pi"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              8. Propiedad intelectual
            </h2>
            <p>
              Todo el contenido de Edubba (textos, diseño, código, marca) es propiedad
              de los titulares de la plataforma. No está permitida la reproducción,
              distribución o uso comercial sin autorización expresa.
            </p>
          </section>

          {/* 9. Uso aceptable y conductas prohibidas */}
          <section aria-labelledby="tc-uso-aceptable">
            <h2 id="tc-uso-aceptable" className="mb-3 font-display text-lg font-semibold text-text">
              9. Uso aceptable y conductas prohibidas
            </h2>
            <p>
              El acceso a Edubba es <span className="font-medium text-text">personal, autenticado e intransferible</span>, y se concede únicamente para el uso legítimo de la plataforma conforme a estos Términos. El catálogo farmacológico curado, las fichas, las bases de datos y el software de la plataforma constituyen contenido propio y protegido (ver sección 8). Al usar Edubba te obligas a <span className="font-medium text-text">no realizar, directa o indirectamente, por ti o a través de terceros</span>, ninguna de las siguientes conductas:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-2 pl-2">
              <li><span className="font-medium text-text">Extracción masiva o automatizada.</span> Realizar scraping, crawling, indexación, minería o cualquier extracción masiva, sistemática o automatizada del catálogo, las fichas, los datos o el contenido de la plataforma, mediante bots, scripts, agentes u otros medios.</li>
              <li><span className="font-medium text-text">Ingeniería inversa y copia.</span> Descompilar, desensamblar, aplicar ingeniería inversa, copiar, clonar, replicar, reproducir o revender el sistema, su contenido, sus bases de datos o cualquier parte de ellos, salvo en la medida estrictamente permitida por ley imperativa.</li>
              <li><span className="font-medium text-text">Uso indebido de credenciales.</span> Compartir, ceder, revender, publicar o transferir tus credenciales de acceso, o permitir el uso de tu cuenta por terceros no autorizados.</li>
              <li><span className="font-medium text-text">Elusión de límites y seguridad.</span> Eludir, desactivar o interferir con cuotas, límites de uso, controles de acceso, mecanismos de autenticación o cualquier medida de seguridad de la plataforma.</li>
              <li><span className="font-medium text-text">Acceso no autorizado y suplantación.</span> Acceder o intentar acceder sin autorización a cuentas, áreas, sistemas o datos que no te correspondan, o suplantar la identidad de otra persona o entidad.</li>
            </ul>
            <p className="mt-3">
              Para proteger a los usuarios, la integridad del servicio y su contenido, Edubba <span className="font-medium text-text">monitorea el uso de la plataforma</span> (incluidos patrones de acceso y registros técnicos de seguridad) y aplica controles automáticos de cuota y de prevención de abuso. El tratamiento de estos datos se rige por nuestra{" "}
              <Link href="/privacidad" className="text-primary underline hover:text-primary-hover">Política de Privacidad</Link>.
            </p>
            <div className="mt-4 rounded-xl border border-border bg-surface px-4 py-3">
              <p className="font-medium text-text">Consecuencias del incumplimiento</p>
              <p className="mt-1">
                El incumplimiento de esta sección podrá dar lugar a la <span className="font-medium text-text">suspensión o terminación inmediata de la cuenta</span>, sin derecho a reembolso, y al ejercicio de las acciones que correspondan conforme a estos Términos y a la normativa peruana aplicable. Según los hechos, ello podrá comprender, entre otras: la protección del derecho de autor sobre el software y las bases de datos (Decreto Legislativo N° 822); la normativa de protección de datos personales (Ley N° 29733 y su Reglamento); el Código de Protección y Defensa del Consumidor (Ley N° 29571); y, en los supuestos de acceso o interferencia no autorizada a sistemas informáticos que tipifica la Ley N° 30096 de Delitos Informáticos (p. ej. el acceso ilícito previsto en su artículo 2), la puesta de los hechos en conocimiento de las autoridades competentes.
              </p>
            </div>
          </section>

          {/* 10. Limitación de responsabilidad */}
          <section aria-labelledby="tc-responsabilidad">
            <h2
              id="tc-responsabilidad"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              10. Limitación de responsabilidad
            </h2>
            <p>
              Edubba no garantiza la exactitud, completitud ni actualidad de la
              información farmacológica. La plataforma se provee &ldquo;tal como
              está&rdquo;. En ningún caso los titulares serán responsables por daños
              derivados del uso de la información contenida en la plataforma.
            </p>
          </section>

          {/* 11. Ley aplicable */}
          <section aria-labelledby="tc-ley">
            <h2
              id="tc-ley"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              11. Ley aplicable
            </h2>
            <p>
              Estos términos se rigen por la legislación de la República del Perú.
              Cualquier disputa se someterá a los tribunales competentes de Lima.
            </p>
          </section>

          {/* 12. Contacto */}
          <section aria-labelledby="tc-contacto">
            <h2
              id="tc-contacto"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              12. Contacto
            </h2>
            <p>
              Para consultas sobre estos términos, visita{" "}
              <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                Contacto
              </Link>{" "}
              o escríbenos a través del{" "}
              <Link href="/reclamaciones" className="text-primary underline hover:text-primary-hover">
                Libro de Reclamaciones
              </Link>
              .
            </p>
          </section>

        </div>
      </main>
    </div>
  );
}
