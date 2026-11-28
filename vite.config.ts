import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'
import { BRAND } from './src/shared/config'

// Brand lives in src/shared/config.ts only; the HTML title and the manifest are filled from it.
const manifest = JSON.stringify({
  name: BRAND.name,
  short_name: BRAND.name,
  start_url: '/',
  display: 'standalone',
  background_color: '#E6ECF1',
  theme_color: '#E6ECF1',
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
})
const brand = (): Plugin => ({
  name: 'brand',
  applyToEnvironment: env => env.name === 'client',
  transformIndexHtml: html => html.replaceAll('%BRAND%', BRAND.name),
  configureServer(server) {
    server.middlewares.use('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json')
      res.end(manifest)
    })
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest })
  },
})

export default defineConfig({
  plugins: [react(), cloudflare(), brand()],
  server: { host: true }, // reachable from phones on the same Wi-Fi
})
