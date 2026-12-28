import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// The site calls /api on its own address and Vite passes it to the backend, so it
// works on localhost and on any Wi-Fi network without changing settings.
const proxy = { '/api': process.env.BACKEND_PROXY || 'http://localhost:5000' }

export default defineConfig({
  plugins: [react()],
  preview: { host: true, port: 5173, proxy },
  server: {
    host: true,
    port: 5173,
    proxy,
  },
})
