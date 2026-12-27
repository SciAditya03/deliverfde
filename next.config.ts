import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite ships a WASM binary and is only used when DATABASE_URL is unset (local dev and tests).
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
};
export default config;
