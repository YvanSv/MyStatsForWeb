import type { NextConfig } from "next";
import packageJson from "./package.json";

const isProduction = process.env.NODE_ENV === "production";
// Relais /api/* → backend (NEXT_PUBLIC_API_PROXY=on) : les cookies de session restent sur le domaine du site
const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const apiProxy = process.env.NEXT_PUBLIC_API_PROXY?.trim() === "on" && apiUrl;

const nextConfig: NextConfig = {
  // Version affichée dans le pied de page : celle de package.json
  env: {
    NEXT_PUBLIC_APP_VERSION: packageJson.version,
  },
  async rewrites() {
    return apiProxy ? [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }] : [];
  },
  images: {
    remotePatterns: [
      // Pochettes et images d'artistes (Spotify) : les seules images distantes passées à next/image
      {
        protocol: 'https',
        hostname: 'i.scdn.co',
        port: '',
        pathname: '/image/**',
      },
      // Serveur de développement local uniquement : jamais autorisé en production
      ...(isProduction ? [] : [{
        protocol: 'http' as const,
        hostname: '127.0.0.1',
        port: '3001',
        pathname: '/**',
      }]),
    ],
  },
};

export default nextConfig;
