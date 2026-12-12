import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },

  output: "standalone",

  serverExternalPackages: [
    "@prisma/client",
    "@napi-rs/canvas",
    "@prisma/adapter-mariadb",
    "firebase-admin",
    "mariadb",
  ],
};

export default nextConfig;