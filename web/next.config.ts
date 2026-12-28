import type { NextConfig } from 'next'
import { API_URL } from './lib/api'

// Replays show recorded pages, so the browser may load nothing from outside.
const policy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ')

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: policy }] }],
  rewrites: async () => [{ source: '/api/:path*', destination: `${API_URL.replace(/\/$/, '')}/api/:path*` }],
}

export default config
