import type { NextConfig } from "next";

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
        ],
      },
    ];
  },
};

export default nextConfig;
