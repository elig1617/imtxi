import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Admin functions take an AdminViewer they may not read, as proof of the caller.
    rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }] },
  },
  globalIgnores([".next/**", ".netlify/**", "node_modules/**", "next-env.d.ts"]),
]);
