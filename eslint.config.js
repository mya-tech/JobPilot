import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,
  { settings: { next: { rootDir: "app" } } },
  globalIgnores(["**/.next/**", "**/next-env.d.ts", "storage/**"]),
]);
