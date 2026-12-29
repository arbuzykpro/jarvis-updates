import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { app, protocol } from 'electron'
import { mapFile } from './tiles'

const root = () => (app.isPackaged ? process.resourcesPath : app.getAppPath())
export const iconPath = () => (app.isPackaged ? join(root(), 'icon.png') : join(root(), 'build', 'icon.png'))

/** The video tool. It is there only when it was put into `vendor/ffmpeg` before building. */
export const ffmpegPath = () => join(root(), app.isPackaged ? 'ffmpeg' : join('vendor', 'ffmpeg'), 'ffmpeg.exe')

/** The packaged app keeps an editable copy, because its own folder may be read-only. */
export function personalityPath(): string {
  const original = join(root(), 'prompts', 'jarvis.md')
  if (!app.isPackaged) return original
  const copy = join(app.getPath('userData'), 'prompts', 'jarvis.md')
  if (!existsSync(copy)) {
    mkdirSync(join(app.getPath('userData'), 'prompts'), { recursive: true })
    copyFileSync(original, copy)
  }
  return copy
}
export function readPersonality(): string {
  try {
    const text = readFileSync(personalityPath(), 'utf8').trim()
    if (text) return text.slice(0, 12_000)
  } catch { /* use the short version below */ }
  return 'You are JARVIS, a calm, precise, loyal and quietly witty British assistant. Your replies are spoken aloud: use one to three short sentences without markdown. Never claim to have done something unless a tool confirmed it.'
}

export const DEV_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
export const APP_ORIGIN = 'app://jarvis'

export const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')
/** Vite injects styles and uses a socket while developing. */
export const DEV_CSP = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("style-src 'self'", "style-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws://localhost:*")

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' }

export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])
}

export function serveFiles(): void {
  const base = resolve(import.meta.dirname, '../renderer')
  protocol.handle('app', async (req) => {
    const url = new URL(req.url)
    if (url.host !== 'jarvis') return new Response('Not found', { status: 404 })
    const part = await mapFile(url.pathname)
    if (part) return part
    try {
      const file = resolve(base, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`)
      if (!file.startsWith(base + sep)) return new Response('Forbidden', { status: 403 })
      const body = new Uint8Array(await readFile(file))
      return new Response(body, { headers: { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' } })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
