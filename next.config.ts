import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

// What pages may load. Outside scripts, frames and plugins are blocked.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, // Next.js puts small inline scripts in every page
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:", // QR codes, previews before sending, and the WhatsApp profile photo from Meta
  "media-src 'self' data: blob:", // voice and video messages, and previews of them
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Checklist PDFs and chat files (up to 16 MB) are uploaded through server actions (default limit is 1 MB).
  experimental: { serverActions: { bodySizeLimit: "20mb" } },
  // ffmpeg ships its own binary; Next must not bundle it (used to convert voice notes).
  serverExternalPackages: ["ffmpeg-static"],
  poweredByHeader: false,
  // E2E tests run a second dev server next to yours, so it builds into its own folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Old lead links (bookmarks, earlier alert emails) open the new chat screen.
  async redirects() {
    return [
      { source: "/leads", destination: "/chats", permanent: false },
      { source: "/leads/:id((?!export$)[^/]+)", destination: "/chats/:id", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Browsers ignore this on plain http, so local development is not affected
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
      // Not for /api: chat files send their own, stricter policy
      { source: "/((?!api/).*)", headers: [{ key: "Content-Security-Policy", value: csp }] },
    ];
  },
};

export default nextConfig;
