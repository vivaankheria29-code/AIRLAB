import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The lab mounts once and owns its DOM; Strict Mode's double effects would boot it twice in dev.
  reactStrictMode: false,
  async rewrites() {
    return [
      // NIH 3D downloads go through this proxy (was vercel.json).
      { source: "/nih/:path*", destination: "https://3d.nih.gov/api/:path*" },
      // catalogue.json and the landing page still point at /public/models/…; Next serves public/ at the root.
      { source: "/public/:path*", destination: "/:path*" },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self)" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
