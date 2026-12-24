import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@trellis/sdk"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
