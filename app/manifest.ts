import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Delivery Hub',
    short_name: 'Delivery Hub',
    description: 'Track project progress, releases, and customer feedback from JIRA · Smartsheet',
    start_url: '/',
    display: 'standalone',
    background_color: '#F3F5F9',
    theme_color: '#1A5EE8',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
