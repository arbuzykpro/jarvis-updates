import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** A small JSON file that is written atomically, so a crash cannot corrupt it. */
export class JsonFile<T> {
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
  set(value: T): void {
    mkdirSync(dirname(this.path), { recursive: true })
    const temp = `${this.path}.tmp`
    writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 })
    renameSync(temp, this.path)
    this.value = value
    this.changed()
  }
  update(change: (value: T) => T): T {
    this.set(change(this.value))
    return this.value
  }
}
