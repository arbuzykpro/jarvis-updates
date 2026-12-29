import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { KIND_ENDINGS } from '../shared/finder'
import type { FileHit, FileQuery } from '../shared/types'
import { newId } from './data'

/** Opening these would run something, so they are only shown in their folder. */
export const RUNS = /\.(?:exe|msi|msix|appx|bat|cmd|com|scr|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|reg|jar|cpl|msc|pif|inf|scf|py|pyw|sh|application|gadget|chm|iso|img|vhdx?)$/i
const SKIP = /^(?:node_modules|\..*|\$.*|appdata|__pycache__|venv|dist|build|system volume information)$/i
const MOST = 80_000, MS = 6000
const clean = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** How well a name fits. Zero is not at all. */
export function fits(name: string, words: string): number {
  if (!words.trim()) return 1
  const n = clean(name), q = clean(words)
  if (!q) return 0
  if (n === q || n.startsWith(`${q} `)) return 4
  if (n.includes(q) || n.replaceAll(' ', '').includes(q.replaceAll(' ', ''))) return 3
  const parts = q.split(' ').filter((w) => w.length > 1 && !/^(?:the|my|of|and|for|a|an)$/.test(w))
  return parts.length && parts.every((w) => n.includes(w)) ? 2 : 0
}

/** Looks for files by name, kind and age in the user's own folders. What is in the files is never read. */
export class Finder {
  private readonly known = new Map<string, string>()
  constructor(private readonly roots: () => string[]) {}
  path(id: string): string | null { return this.known.get(id) ?? null }

  async find({ words, kind, days }: FileQuery): Promise<FileHit[]> {
    const end = Date.now() + MS, since = days ? new Date().setHours(0, 0, 0, 0) - (days - 1) * 86_400_000 : 0
    const roots = [...new Set(this.roots())].filter((r, _i, all) => !all.some((o) => o !== r && r.startsWith(o + sep)))
    const found: { path: string; root: string; score: number }[] = []
    let seen = 0
    let level = roots.map((dir) => ({ dir, root: dir }))
    // Level by level, because what people look for is rarely deep down.
    for (let depth = 0; level.length && depth < 8 && seen < MOST && Date.now() < end; depth++) {
      const next: typeof level = []
      for (let i = 0; i < level.length && seen < MOST && Date.now() < end; i += 24) {
        const lists = await Promise.all(level.slice(i, i + 24).map(async (l) => ({ ...l, all: await readdir(l.dir, { withFileTypes: true }).catch((): Dirent[] => []) })))
        for (const { dir, root, all } of lists) for (const d of all) {
          seen++
          const folder = d.isDirectory()
          if (folder && !SKIP.test(d.name)) next.push({ dir: join(dir, d.name), root })
          if (folder ? kind !== 'folder' || SKIP.test(d.name) : !d.isFile() || kind === 'folder' || (kind && !KIND_ENDINGS[kind].test(d.name)) || /^(?:desktop\.ini|thumbs\.db|~\$.*)$/i.test(d.name)) continue
          const score = fits(d.name, words)
          if (score) found.push({ path: join(dir, d.name), root, score })
        }
      }
      level = next
    }
    const best = found.sort((a, b) => b.score - a.score).slice(0, 3000), hits: (FileHit & { score: number })[] = []
    for (let i = 0; i < best.length; i += 64) for (const h of await Promise.all(best.slice(i, i + 64).map(async (f) => {
      const s = await stat(f.path).catch(() => null)
      if (!s) return null
      // A download keeps the date of its making in some cases, so the newer of both counts.
      const at = Math.max(s.mtimeMs, s.birthtimeMs)
      return at >= since ? { ...f, at, size: s.isDirectory() ? 0 : s.size } : null
    }))) if (h) hits.push({ id: h.path, name: h.path.split(sep).at(-1)!, folder: [h.root.split(sep).at(-1)!, ...relative(h.root, h.path).split(sep).slice(0, -1)].join(' › '), size: h.size, at: h.at, score: h.score })
    if (this.known.size > 2000) this.known.clear()
    return hits.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, 40).map(({ score: _, ...h }) => { const id = newId(); this.known.set(id, h.id); return { ...h, id } })
  }
}
