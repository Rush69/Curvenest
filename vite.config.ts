import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages project site serves at /Curvenest/ — repo name has a
  // capital C (Rush69/Curvenest), and the Pages URL path is case-sensitive.
  // All built asset URLs must use this exact base or the page 404s.
  base: '/Curvenest/',
  plugins: [react()],
  define: {
    // Anchor / web3.js reference the Node `global` in browser bundles.
    global: 'globalThis',
  },
  resolve: {
    alias: {
      buffer: 'buffer',
    },
  },
})
