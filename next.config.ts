import type { NextConfig } from "next";

/**
 * Content Security Policy. Scripts and styles are limited to our own origin; 'unsafe-inline'
 * is required for Next's inline RSC payload and the theme boot script (no nonce middleware is
 * used — auth is enforced in layouts/actions). No third-party script hosts are allowed at all.
 * Learning materials are uploaded from the browser straight to our private Vercel Blob store.
 * Payments leave the site by top-level redirect to Flutterwave, so it is allowed as a form and
 * navigation target only.
 */
const isDev = process.env.NODE_ENV !== "production";
const csp = (extraConnect = "", frames = "'none'") => [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the self-hosted face tracker compile; it does not allow eval() of strings.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self' https://*.flutterwave.com https://vercel.com/api/blob https://vercel.com/api/blob/${isDev ? " ws: wss:" : ""}${extraConnect}`,
  `frame-src ${frames}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.flutterwave.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  ...((process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https:") ? ["upgrade-insecure-requests"] : []),
].join("; ");
const contentSecurityPolicy = csp();
// The outside camera check, when its keys are set, streams from the /verify page only.
const camera = process.env.REKOGNITION_REGION?.trim().replace(/[^a-z0-9-]/g, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["pg", "@node-rs/argon2"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: { remotePatterns: [] },
  // Verification documents are uploaded through a server action; the 8 MB document limit
  // plus multipart overhead has to fit inside the action body limit (default 1 MB).
  experimental: { serverActions: { bodySizeLimit: "9mb" } },
  async headers() {
    return [
      {
        // Everything but interactive packages, which carry a stricter policy of their own (app/api/library/app).
        source: "/((?!api/library/app/).*)",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Camera on our own origin only (identity check); never microphone/location/payment APIs.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
      ...(camera ? [{ source: "/verify", headers: [{ key: "Content-Security-Policy", value: csp(` wss://streaming-rekognition.${camera}.amazonaws.com https://streaming-rekognition.${camera}.amazonaws.com https://cdn.liveness.rekognition.amazonaws.com`) }] }] : []),
      {
        // The page that holds a package in a sealed frame.
        source: "/play/(.*)",
        headers: [{ key: "Content-Security-Policy", value: csp("", "'self'") }],
      },
      {
        // Pictures inside newsletters are loaded by other sites' mail pages.
        source: "/media/(.*)",
        headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }],
      },
      {
        // Private areas and API responses must never be cached by shared proxies.
        source: "/((?:api(?!/library/app/)|admin|account|dashboard|tutor|guardian|library|messages|play|profile|settings|security|onboarding|book|publishing|support|verify|receipts|notifications).*)",
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      },
    ];
  },
};

export default nextConfig;
