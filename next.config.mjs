/** @type {import('next').NextConfig} */
const spaRoutes = [
  '/login',
  '/register',
  '/levels',
  '/levels/:path*',
  '/battle/:path*',
  '/characters',
  '/collection',
  '/gacha',
  '/shop',
  '/pvp',
  '/profile',
  '/achievements',
  '/leaderboard',
]

const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  async rewrites() {
    return spaRoutes.map((source) => ({ source, destination: '/' }))
  },
}

export default nextConfig
