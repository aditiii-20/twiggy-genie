import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/** Next.js puts small inline scripts in each page, so 'unsafe-inline' stays. Development also needs eval and a socket. */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Vercel adds Strict-Transport-Security itself. There are no CORS headers on purpose: no other site may call us.
const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), payment=()" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const config: NextConfig = {
  poweredByHeader: false,
  // PGlite loads its WASM from disk by relative path, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default config;
