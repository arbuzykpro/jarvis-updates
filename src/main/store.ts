import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Antivirus and backup programs hold files open for a moment, which Windows reports as one of these. */
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES'])
const pause = new Int32Array(new SharedArrayBuffer(4))
const RETRY_MS = 3000

/** A small JSON file that is written atomically, so a crash cannot corrupt it. */
export class JsonFile<T> {
  /** Told once when a file cannot be saved, and again when it could be after all. */
  static onTrouble: (saved: boolean) => void = () => {}
  private static readonly unsaved = new Set<JsonFile<unknown>>()
  private static timer: NodeJS.Timeout | undefined
  private value: T

  constructor(private readonly path: string, fallback: T, parse: (raw: unknown) => T = (raw) => raw as T, private readonly changed: () => void = () => {}) {
    this.value = fallback
    let text: string
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      return
    }
    try {
      this.value = parse(JSON.parse(text))
    } catch {
      // Keep the unreadable file for recovery instead of overwriting it.
      try { renameSync(path, `${path}.corrupt-${Date.now()}`) } catch { /* nothing else to do */ }
    }
  }
  get(): T { return this.value }

  /** The new value counts at once. If the disk refuses it, saving is tried again until it works. */
  set(value: T): void {
    this.value = value
    this.save()
    this.changed()
  }
  update(change: (value: T) => T): T {
    this.set(change(this.value))
    return this.value
  }

  /** Tries everything that is still unsaved once more. */
  static flush(): void {
    for (const file of JsonFile.unsaved) file.save()
    if (!JsonFile.unsaved.size && JsonFile.timer) { clearInterval(JsonFile.timer); JsonFile.timer = undefined; JsonFile.onTrouble(true) }
  }

  private save(): void {
    try {
      this.write()
      JsonFile.unsaved.delete(this)
    } catch (error) {
      console.error('[store]', (error as NodeJS.ErrnoException).code ?? 'failed')
      JsonFile.unsaved.add(this)
      if (JsonFile.timer) return
      JsonFile.timer = setInterval(() => JsonFile.flush(), RETRY_MS)
      JsonFile.onTrouble(false)
    }
  }
  private write(): void {
    mkdirSync(dirname(this.path), { recursive: true })
    const temp = `${this.path}.tmp`
    for (let attempt = 0; ; attempt++) {
      try {
        writeFileSync(temp, JSON.stringify(this.value, null, 2), { mode: 0o600 })
        renameSync(temp, this.path)
        return
      } catch (error) {
        if (attempt >= 4 || !BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error
        Atomics.wait(pause, 0, 0, 10 * 2 ** attempt)
      }
    }
  }
}
