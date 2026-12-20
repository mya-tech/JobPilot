import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // core is raw TypeScript, so Next has to compile it.
  transpilePackages: ["@jobpilot/core"],
  // Native module: load it from node_modules instead of bundling it.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
