/**
 * Configuración de Vitest para la app API (NestJS) de MEDEX.
 *
 * El entorno es `node` (sin DOM). Los tests viven en `test/` a nivel raíz de
 * la app (no dentro de src/) para mantenerlos visibles y separados del código
 * de producción. El `include` refleja esa ubicación.
 *
 * NOTA SOBRE MÓDULOS: apps/api usa `moduleResolution: NodeNext` con CommonJS.
 * Vitest transforma los archivos con Vite (ESM) en el runner de test, por lo que
 * los imports relativos sin extensión funcionan correctamente aquí sin configuración
 * adicional — Vite resuelve los `.ts` automáticamente.
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["src/patients/**"],
    },
  },
});
