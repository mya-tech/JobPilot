import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // core is raw TypeScript, so Next has to compile it.
  transpilePackages: ["@jobpilot/core"],
  // Native module, browser driver and PDF reader: loaded from node_modules, not bundled.
  serverExternalPackages: ["better-sqlite3", "playwright", "playwright-core", "pdfjs-dist"],
};

export default nextConfig;
