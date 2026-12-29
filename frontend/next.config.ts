import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
const rawPublicApiUrl = process.env.NEXT_PUBLIC_API_URL;
const sameOriginApi = rawPublicApiUrl === "";
const internalApiProxy = process.env.INTERNAL_API_PROXY_URL;

function extractOrigin(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const publicApiOrigin = extractOrigin(rawPublicApiUrl);
const connectSources = new Set<string>(["'self'"]);
if (!sameOriginApi) {
  if (publicApiOrigin) {
    connectSources.add(publicApiOrigin);
  } else {
    connectSources.add("http://127.0.0.1:8000");
    connectSources.add("http://localhost:8000");
  }
  if (!isProd) {
    connectSources.add("http://127.0.0.1:8000");
    connectSources.add("http://localhost:8000");
    connectSources.add("ws://127.0.0.1:3000");
    connectSources.add("ws://localhost:3000");
  }
}
const connectSrc = `connect-src ${Array.from(connectSources).join(" ")}`;

const cspDirectives = [
  "default-src 'self'",
  isProd ? "script-src 'self' 'unsafe-inline'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  connectSrc,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(sameOriginApi ? ["upgrade-insecure-requests"] : []),
];

const securityHeaders = [
  { key: "Content-Security-Policy", value: cspDirectives.join("; ") },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  poweredByHeader: false,
  compress: true,
  images: { unoptimized: true },
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"],
  },
  async headers() {
    return [
      {
        source: "/_next/static/(.*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  async rewrites() {
    if (!internalApiProxy) return [];
    const target = internalApiProxy.replace(/\/$/, "");
    return [
      {
        source: "/api/:path*",
        destination: `${target}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
