import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

const apiProxy = {
  '/api': {
    target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:3000',
    changeOrigin: true,
  },
}

if (process.env.NETLIFY === 'true') {
  for (const name of ['VITE_API_BASE_URL', 'VITE_ANALYTICS_URL']) {
    const url = URL.parse(process.env[name] || '')
    if (!url || url.protocol !== 'https:' || url.username || url.password) {
      throw new Error(`${name} wajib berisi URL HTTPS publik saat build Netlify.`)
    }
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: process.env.DEV_SERVER_HOST || '0.0.0.0',
    port: parseInt(process.env.PORT || '8443'),
    strictPort: true,
    allowedHosts: true,
    proxy: apiProxy,
  },
  preview: {
    host: process.env.DEV_SERVER_HOST || '0.0.0.0',
    port: parseInt(process.env.PORT || '8443'),
    allowedHosts: true,
  },
})
