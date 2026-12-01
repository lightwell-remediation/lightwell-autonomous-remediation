import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Served from the root: the page runs locally with `make dev`, there is no Pages site.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/',
})
