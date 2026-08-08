import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, Lexend } from "next/font/google";
import { Footer } from "@/components/layout/Footer";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import "./globals.css";

/**
 * Inter — fuente de cuerpo. Se expone como `--font-inter` y se mapea a
 * `font-sans` en Tailwind.
 */
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

/**
 * Lexend — fuente de titulares/UI. Se expone como `--font-lexend` y se mapea a
 * `font-display` en Tailwind.
 */
const lexend = Lexend({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-lexend",
});

export const metadata: Metadata = {
  title: "Edubba — Medical Intelligence Platform",
  description: "Referencia farmacológica inteligente para profesionales de salud.",
  // Manifest de la PWA — habilita la instalación en escritorio y móvil.
  manifest: "/manifest.webmanifest",
  applicationName: "Edubba",
  // Meta de Apple para instalación "Añadir a pantalla de inicio" en iOS Safari.
  appleWebApp: {
    capable: true,
    title: "Edubba",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  // Equivalente estándar de `apple-mobile-web-app-capable` (el de Apple está
  // deprecado en Chrome). Se mantienen ambos: Apple para iOS Safari, el estándar
  // para el resto. Silencia el warning de deprecación en consola.
  other: {
    "mobile-web-app-capable": "yes",
  },
};

/**
 * Viewport de la PWA. `themeColor` tiñe la barra del navegador / status bar con
 * el color de fondo del tema oscuro (token background #0B1220).
 */
export const viewport: Viewport = {
  themeColor: "#0B1220",
  width: "device-width",
  initialScale: 1,
};

/**
 * Layout raíz de Edubba.
 *
 * Incluye un script inline que lee localStorage ANTES del primer paint para
 * aplicar la clase `dark` en <html> si corresponde (evita FOUC).
 * Default: "dark" (modo oscuro para clínicas con luz baja).
 * El ThemeProvider (client) se encarga de sincronizar el estado React con la DOM.
 *
 * @param children contenido de la ruta renderizada
 * @returns documento HTML con tema y variables de fuente activas
 */
export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  return (
    <html
      lang="es"
      className={`${inter.variable} ${lexend.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/*
         * Script anti-FOUC: se ejecuta de forma síncrona ANTES del primer paint.
         * Lee localStorage y aplica la clase `dark` en <html> si el tema almacenado
         * es "dark" o si no hay preferencia guardada (default dark).
         * suppressHydrationWarning en <html> evita el warning de React por la
         * diferencia de clase entre servidor (sin clase) y cliente (con "dark").
         */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('medex-theme');if(t!=='light'){document.documentElement.classList.add('dark');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="flex min-h-dvh flex-col bg-background font-sans text-text antialiased">
        <ThemeProvider>
          {/* Contenido de la ruta: ocupa el alto disponible y empuja el footer al fondo. */}
          <div className="flex flex-1 flex-col">{children}</div>
          <Footer />
        </ThemeProvider>
      </body>
    </html>
  );
}
