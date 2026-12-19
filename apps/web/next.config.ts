import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@muxpay/sdk"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
