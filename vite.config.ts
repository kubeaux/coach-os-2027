import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// En dev : Vite (port 5173) relaie /api et /uploads vers le serveur local (port 4174).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4174',
      '/uploads': 'http://localhost:4174',
    },
  },
})
