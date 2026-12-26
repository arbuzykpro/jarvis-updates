import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    define: { __TEST_FEED__: JSON.stringify(process.env.JARVIS_BUILD_TEST_FEED ?? '') },
    build: { rollupOptions: { input: resolve('src/main/index.ts') } }
  },
  // Sandboxed preload scripts must be a single CommonJS file.
  preload: {
    build: {
      rollupOptions: { input: resolve('src/preload/index.ts'), output: { format: 'cjs', entryFileNames: 'index.cjs' } }
    }
  },
  renderer: {
    root: 'src/renderer',
    // Never inline: the Content Security Policy forbids data: scripts and models.
    build: { assetsInlineLimit: 0, rollupOptions: { input: resolve('src/renderer/index.html') } },
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['onnxruntime-web'] },
    server: { fs: { allow: [resolve('.')] } }
  }
})
