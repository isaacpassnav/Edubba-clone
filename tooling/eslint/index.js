/**
 * Config ESLint base compartida de MEDEX.
 * Los paquetes la consumen con `extends: ["@medex/eslint-config"]` en su .eslintrc.cjs.
 * Aplica la regla no-explicit-any como error (ver CLAUDE.md).
 */
module.exports = {
  parser: "@typescript-eslint/parser",
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
  },
  plugins: ["@typescript-eslint"],
  extends: [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended",
    "prettier",
  ],
  env: {
    node: true,
    es2022: true,
  },
  rules: {
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
  },
  ignorePatterns: ["dist", "build", ".next", "node_modules", "*.config.*"],
};
