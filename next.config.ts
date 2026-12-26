import type { NextConfig } from "next";

// Every page is per-user and reads the session cookie, so Cache Components (static shells) is intentionally off.
const nextConfig: NextConfig = {
  // Testing moved inside Build. Old Testing addresses (bench, procedures, history) keep working.
  async redirects() {
    return [
      { source: "/projects/:id/testing", destination: "/projects/:id/build/testing", permanent: false },
      { source: "/projects/:id/testing/:path*", destination: "/projects/:id/build/testing/:path*", permanent: false },
    ];
  },
};

export default nextConfig;
