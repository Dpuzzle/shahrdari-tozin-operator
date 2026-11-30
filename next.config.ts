import type { NextConfig } from "next";


const nextConfig: NextConfig = {
  output: 'standalone',
  // Django routes end with a slash. Without this Next.js would 308-redirect
  // `/api/cars/` to `/api/cars`, which Django then rejects.
  skipTrailingSlashRedirect: true,
}

export default nextConfig;
