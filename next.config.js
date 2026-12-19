/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'export', // Enabled only for static export
  
  // ✅ No trailing slashes (cleaner URLs)
  trailingSlash: false,
  
  // ✅ Image optimization disabled for static export
  // Use unoptimized images or external CDN
  images: {
    unoptimized: true,
  },
  
  // ✅ Optional: Add base path if deploying to subdirectory
  // basePath: '/coaching',
  
  // ✅ Strict mode for better React practices
  reactStrictMode: true,
  
  // ✅ Performance optimizations
  swcMinify: true,
  
  // ✅ Cloudflare Pages compatibility
  experimental: {
    serverComponentsExternalPackages: ['@whiskeysockets/baileys', 'better-sqlite3', 'pino', 'qrcode'],
  },
}

module.exports = nextConfig
