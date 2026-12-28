import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// The site calls /api on its own address and Vite passes it to the backend, so it
// works on localhost and on any Wi-Fi network without changing settings.
const proxy = { '/api': process.env.BACKEND_PROXY || 'http://localhost:5000' }

// Vite refuses unknown domain names, so ngrok's have to be listed
const allowedHosts = ['.ngrok-free.dev', '.ngrok-free.app', '.ngrok.dev', '.ngrok.app', '.ngrok.io']

export default defineConfig({
  plugins: [react()],
  preview: { host: true, port: 5173, strictPort: true, allowedHosts, proxy },
  server: {
    host: true,
    port: 5173,
    allowedHosts,
    proxy,
  },
})
