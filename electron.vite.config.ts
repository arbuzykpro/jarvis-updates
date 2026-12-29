import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'electron-vite'

/** The engine of the JARVIS voice, next to the program because it loads these files itself. */
const engine = {
  name: 'voice-engine',
  generateBundle(this: { emitFile(file: { type: 'asset'; fileName: string; source: Uint8Array }): void }) {
    for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) this.emitFile({ type: 'asset', fileName: `voice-engine/${f}`, source: readFileSync(resolve('node_modules/onnxruntime-web/dist', f)) })
  }
}

export default defineConfig({
  main: {
    define: { __TEST_FEED__: JSON.stringify(process.env.JARVIS_BUILD_TEST_FEED ?? '') },
    plugins: [engine],
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), voice: resolve('src/main/voice/worker.ts') } } }
  },
  // Sandboxed preload scripts must be a single CommonJS file.
  preload: {
    build: {
      rollupOptions: { input: { index: resolve('src/preload/index.ts'), eye: resolve('src/preload/eye.ts'), iphone: resolve('src/preload/iphone.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } }
    }
  },
  renderer: {
    root: 'src/renderer',
    // Never inline: the Content Security Policy forbids data: scripts and models.
    build: { assetsInlineLimit: 0, rollupOptions: { input: { index: resolve('src/renderer/index.html'), eye: resolve('src/renderer/eye.html'), iphone: resolve('src/renderer/iphone.html') } } },
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['onnxruntime-web'] },
    server: { fs: { allow: [resolve('.')] } }
  }
})
