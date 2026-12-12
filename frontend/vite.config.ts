import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // le front appelle /api/... et Vite transmet au backend lancé à côté
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
})
