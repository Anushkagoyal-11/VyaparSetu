import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@vyaparsetu/config', '@vyaparsetu/shared-types', '@vyaparsetu/validation'],
};

export default nextConfig;
