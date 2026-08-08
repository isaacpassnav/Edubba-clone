/**
 * Configuración de Vitest para la app web de MEDEX.
 *
 * La lógica bajo test (`src/lib/**`) es pura y sin DOM, por lo que el entorno
 * es `node`. Se replica el alias `@` → `./src` del `tsconfig.json` mediante
 * `resolve.alias` (Vitest no lee `paths` de TypeScript). La cobertura usa el
 * provider `v8` y se restringe a `src/lib/**`, los módulos críticos a cubrir.
 */

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["src/lib/**"],
    },
  },
});
