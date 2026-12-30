import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { Script } from 'node:vm'
import { z } from 'zod'
import type { Project } from '../shared/types'
import { defineTool, type Tool } from './toolbox'

const MAX_FILE = 500_000, MAX_FILES = 200, MAX_PROJECT = 10_000_000
/** Programs, shortcuts and files that Windows acts on by itself. */
const NEVER = /\.(?:exe|dll|com|scr|msi|msix|appx|lnk|url|pif|reg|hta|cpl|sys|drv|jar|jse|vbe|wsf|wsh|msc|inf|chm|scf|library-ms|search-ms|settingcontent-ms)$|^(?:desktop\.ini|autorun\.inf)$/i
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i
const OLD = '.old'
/** What a call looks like in the memory of the model once the file is saved. */
export const SAVED = '(already saved in the file)'

/** Words that stand for code instead of being it. */
const GAP = /already saved in the file|placeholder|(?:rest|remainder) of (?:the |your )?(?:code|file)|(?:code|content|file) (?:stays|remains|goes|is) (?:here|the same|unchanged)|existing code|same as before/i

/** A path inside a project, or null when it could lead anywhere else. */
export function safePath(path: string): string | null {
  const parts = path.trim().replace(/^\.[\\/]/, '').split(/[\\/]/)
  if (!parts.length || parts.length > 6 || parts[0]!.toLowerCase() === OLD) return null
  if (parts.some((p) => !/^\.?[\p{L}\p{N}_][\p{L}\p{N}_ .@()+-]{0,80}$/u.test(p) || /[. ]$/.test(p) || RESERVED.test(p))) return null
  return NEVER.test(parts.at(-1)!) ? null : parts.join('/')
}
const folderName = (name: string): string => name.normalize('NFC').replace(/[^\p{L}\p{N}_ -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim()

export interface Work { folder: string; files: string[] }
/** The one folder in which the Coding Agent may build. It can only write and read there: nothing is deleted and nothing is run. */
export class Workshop {
  constructor(readonly root: string) {}
  /** The newest first. */
  projects(most = 15): string[] {
    try { return readdirSync(this.root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => ({ name: d.name, at: statSync(join(this.root, d.name)).mtimeMs })).sort((a, b) => b.at - a.at).map((d) => d.name).slice(0, most) } catch { return [] }
  }
  /** The real name of a project, however it was said. */
  called(name: string): string | null { const q = name.trim().toLowerCase(), all = this.projects(500); return all.find((p) => p.toLowerCase() === q) ?? null }
  private files(folder: string): { path: string; size: number }[] {
    const base = join(this.root, folder), out: { path: string; size: number }[] = []
    const walk = (at: string, depth: number) => {
      for (const d of readdirSync(join(base, at), { withFileTypes: true })) {
        if (out.length > MAX_FILES) return
        const path = at ? `${at}/${d.name}` : d.name
        if (d.isDirectory()) { if (depth < 6 && d.name !== OLD && d.name !== 'node_modules' && d.name !== '.git') walk(path, depth + 1) } else if (d.isFile()) out.push({ path, size: statSync(join(base, path)).size })
      }
    }
    walk('', 0)
    return out
  }
  /** Where a file is on the disk. A link that leads out of the folder is refused. */
  private inside(folder: string, path: string): string {
    const safe = safePath(path)
    if (!safe) throw new Error('That name is not possible here. Use a simple path inside the project, such as "js/game.js".')
    const base = realpathSync(join(this.root, folder)), full = join(base, safe)
    let near = dirname(full)
    while (!existsSync(near)) near = dirname(near)
    const real = realpathSync(near)
    if (real !== base && !real.startsWith(base + sep)) throw new Error('That leads out of the project.')
    if (existsSync(full) && !lstatSync(full).isFile()) throw new Error('That is not a normal file.')
    return full
  }
  /** The folder of a finished project, and its page if it has one. Null when it is gone. */
  /** Where one file of a project is, or null when there is none. */
  at(folder: string, path: string): string | null { try { return folderName(folder) === folder ? this.inside(folder, path) : null } catch { return null } }
  place(folder: string, page: boolean): string | null {
    if (!folder || folderName(folder) !== folder) return null
    const base = join(this.root, folder)
    if (!existsSync(base)) return null
    if (!page) return base
    const found = this.page(this.files(folder).map((f) => f.path))
    try { return found ? this.inside(folder, found) : null } catch { return null }
  }
  page(files: string[]): string | null { const pages = files.filter((f) => /\.html?$/i.test(f)); return pages.find((f) => /^index\.html?$/i.test(f)) ?? pages.find((f) => /index\.html?$/i.test(f)) ?? pages[0] ?? null }

  // --- the gallery ---
  private cover(folder: string): string | null { const base = this.place(folder, false); return base && join(base, OLD, 'cover.jpg') }
  read(folder: string, full: string): string { const base = this.place(folder, false); return base && realpathSync(full).startsWith(realpathSync(base) + sep) ? readFileSync(full, 'utf8') : '' }
  setCover(folder: string, jpeg: Buffer): void {
    const file = this.cover(folder)
    if (!file || !jpeg.length) return
    try { mkdirSync(dirname(file), { recursive: true }); if (existsSync(file) && !lstatSync(file).isFile()) return; writeFileSync(file, jpeg) } catch { /* Only a picture. */ }
  }
  coverOf(folder: string): Buffer | null { const file = this.cover(folder); try { return file && lstatSync(file).isFile() ? readFileSync(file) : null } catch { return null } }
  /** Earlier versions of files, the newest first. */
  private versions(folder: string): string[] {
    try { return readdirSync(join(this.root, folder, OLD), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse() } catch { return [] }
  }
  gallery(): Project[] {
    return this.projects(60).flatMap((name) => {
      try {
        const files = this.files(name), file = this.cover(name)
        const at = Math.max(0, ...files.map((f) => statSync(join(this.root, name, f.path)).mtimeMs))
        return [{ name, files: files.length, page: this.page(files.map((f) => f.path)) !== null, at, cover: file && existsSync(file) ? Math.round(statSync(file).mtimeMs) : 0, undo: this.versions(name).length > 0 }]
      } catch { return [] }
    }).sort((a, b) => b.at - a.at)
  }
  /** Puts back the files as they were before the last task. The present ones take their place, so doing it twice changes nothing. */
  undo(folder: string): number {
    if (!this.place(folder, false)) throw new Error('That project is no longer in its folder.')
    const version = this.versions(folder)[0]
    if (!version) throw new Error('There is no earlier version.')
    const from = join(this.root, folder, OLD, version)
    let n = 0
    const walk = (at: string) => {
      for (const d of readdirSync(join(from, at), { withFileTypes: true })) {
        const path = at ? `${at}/${d.name}` : d.name
        if (d.isDirectory()) { walk(path); continue }
        if (!d.isFile() || !safePath(path)) continue
        const full = this.inside(folder, path), old = readFileSync(join(from, path))
        if (existsSync(full)) copyFileSync(full, join(from, path))
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, old)
        n++
      }
    }
    walk('')
    return n
  }

  /** Mistakes in scripts that keep them from starting at all. They are only read here, not run. */
  mistakes(work: Work): string[] {
    const out: string[] = []
    for (const path of work.files) {
      if (!/\.(?:js|cjs|html?)$/i.test(path)) continue
      let text = ''
      try { text = readFileSync(this.inside(work.folder, path), 'utf8') } catch { continue }
      const parts = /\.html?$/i.test(path) ? [...text.matchAll(/<script(?![^>]*\b(?:src|type)\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!) : /^\s*(?:import|export)\b/m.test(text) ? [] : [text]
      for (const part of parts) { try { new Script(part) } catch (error) { out.push(`${path}: ${error instanceof Error ? error.message : 'mistake'}`) } }
    }
    return out.slice(0, 4)
  }

  /** The tools for one task. `work` tells afterwards what was built. */
  tools(work: Work, saved: (path: string) => void = () => {}): Tool[] {
    const kept = new Set<string>(), warned = new Set<string>(), stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const need = () => { if (!work.folder) throw new Error('Call open_project first.'); return work.folder }
    return [
      defineTool({
        name: 'open_project', description: 'Make a new project folder, or go on with one that exists. Call this before writing files.',
        input: z.object({ name: z.string().min(1).max(80).describe('Short name, such as "Snake game"') }),
        run: async ({ name }) => {
          const folder = folderName(name)
          if (!folder || RESERVED.test(folder)) throw new Error('Choose another name.')
          const path = join(this.root, folder), old = existsSync(path)
          if (old && (lstatSync(path).isSymbolicLink() || !statSync(path).isDirectory())) throw new Error('Choose another name.')
          mkdirSync(path, { recursive: true })
          work.folder = folder
          return old ? { opened: folder, files: this.files(folder), note: 'This project already existed. Unless the user wants it changed, open another name instead.' } : { created: folder }
        }
      }),
      defineTool({
        name: 'write_file', description: 'Save a file in the project, replacing it if it exists. With append, the content is added at the end, for writing a long file in several parts.',
        input: z.object({ path: z.string().min(1).max(300), content: z.string().max(MAX_FILE), append: z.boolean().optional() }),
        run: async ({ path, content, append }) => {
          const folder = need(), full = this.inside(folder, path), name = safePath(path)!
          const all = this.files(folder), before = all.find((f) => f.path === name)
          if (content.trim() === SAVED || (content.length < 400 && GAP.test(content))) throw new Error('Nothing was saved. Write the whole real content of the file, not a note about it.')
          if (before && !append && before.size > 600 && content.length < before.size / 4 && !warned.has(name)) { warned.add(name); throw new Error(`Nothing was saved. ${name} has ${before.size} characters and this would leave only ${content.length}. Write the whole file. If it really should be this short, send it again.`) }
          if (!before && all.length >= MAX_FILES) throw new Error('This project has too many files.')
          const size = Buffer.byteLength(content) + (append ? before?.size ?? 0 : 0)
          if (size > MAX_FILE || all.reduce((n, f) => n + f.size, 0) + size > MAX_PROJECT) throw new Error('That is too large.')
          // A file from an earlier task is kept as it was.
          if (before && !kept.has(name) && !work.files.includes(name)) { const to = join(realpathSync(join(this.root, folder)), OLD, stamp, name); mkdirSync(dirname(to), { recursive: true }); copyFileSync(full, to) }
          kept.add(name)
          mkdirSync(dirname(full), { recursive: true })
          if (append) appendFileSync(full, content); else writeFileSync(full, content)
          if (!work.files.includes(name)) work.files.push(name)
          saved(name)
          return { saved: name, characters: size }
        }
      }),
      defineTool({
        name: 'read_file', description: 'Read a file of the project, to check or change it.', limit: 9000,
        input: z.object({ path: z.string().min(1).max(300), from_line: z.number().int().min(1).optional() }),
        run: async ({ path, from_line = 1 }) => {
          const full = this.inside(need(), path)
          if (!existsSync(full)) throw new Error('There is no such file.')
          if (statSync(full).size > MAX_FILE) throw new Error('That is too large.')
          const lines = readFileSync(full, 'utf8').split('\n'), text = lines.slice(from_line - 1).join('\n')
          return text.length > 7000 ? { content: text.slice(0, 7000), shortened: true, lines: lines.length } : { content: text, lines: lines.length }
        }
      })
    ]
  }
}
