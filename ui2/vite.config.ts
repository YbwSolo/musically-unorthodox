import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// The built page is packed into the plugin and served from the web view's own origin, so every path is relative
// and nothing may point at the internet. macOS 11 with an up-to-date WebKit and current WebView2 are the floor.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: ['safari15', 'chrome109'],
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    sourcemap: false,
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
