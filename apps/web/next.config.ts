import type { NextConfig } from 'next';

/**
 * Where the Next.js server forwards `/api/*`. The browser only ever talks to the web origin, so
 * the refresh-token cookie (M3) stays first-party and the API needs no public CORS setup.
 */
function resolveApiInternalUrl(): string {
  const value = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
  try {
    return new URL(value).origin;
  } catch {
    throw new Error(
      `API_INTERNAL_URL must be an absolute URL such as http://localhost:4000, got "${value}"`,
    );
  }
}

const apiInternalUrl = resolveApiInternalUrl();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Keep `next dev` from adding generated guidance files to the project directory.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // Defaults of the official Next.js 16.5 template.
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      // Tailwind CSS v4 runs as a Turbopack loader instead of a PostCSS plugin.
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  rewrites() {
    return Promise.resolve([
      {
        source: '/api/:path*',
        destination: `${apiInternalUrl}/api/:path*`,
      },
    ]);
  },
};

export default nextConfig;
