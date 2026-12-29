import { safeStorage } from 'electron'
import { appOf, APPS, type AppAction } from '../../shared/apps'
import type { JsonFile } from '../store'
import { asks, CONNECTORS, type Ask, type Result, type Tools } from './apps'

type Fields = Record<string, string>
/** The connected apps. Their keys are encrypted like the AI keys, and never leave the main process. */
export class Connections {
  revision = 0
  private readonly busy = new Map<string, AbortController>()
  constructor(private readonly file: JsonFile<Record<string, string>>, private readonly tools: Omit<Tools, 'save'>) {}
  list(): string[] { return APPS.filter((a) => this.file.get()[a.id]).map((a) => a.id) }
  private fields(id: string): Fields | null { const s = this.file.get()[id]; if (!s) return null; try { return JSON.parse(safeStorage.decryptString(Buffer.from(s, 'base64'))) as Fields } catch { return null } }
  private store(id: string, fields: Fields): void { this.file.update((all) => ({ ...all, [id]: safeStorage.encryptString(JSON.stringify(fields)).toString('base64') })); this.revision++ }
  private kit(id: string): Tools { return { ...this.tools, save: (more) => { const now = this.fields(id); if (now) this.store(id, { ...now, ...more }) } } }

  /** Tries the details first. Returns what went wrong, or null. */
  async connect(id: string, given: Fields): Promise<string | null> {
    const app = appOf(id), connector = CONNECTORS[id]
    if (!app || !connector) return 'There is no such app.'
    const fields = Object.fromEntries(app.fields.map((f) => [f.id, (given[f.id] ?? '').trim()]))
    const empty = app.fields.find((f) => !f.optional && !fields[f.id])
    if (empty) return `Fill in: ${empty.label}.`
    if (!safeStorage.isEncryptionAvailable()) return 'Encrypted storage is not available on this computer, so nothing was saved.'
    this.busy.get(id)?.abort()
    const stop = new AbortController()
    this.busy.set(id, stop)
    try { const more = await connector.check(fields, this.kit(id), stop.signal); if (stop.signal.aborted) return 'Stopped.'; this.store(id, { ...fields, ...more }); return null } catch (error) { return `${(error as Error).message.replace(/[.]*$/, '')}.` } finally { if (this.busy.get(id) === stop) this.busy.delete(id) }
  }
  disconnect(id: string): void { this.busy.get(id)?.abort(); this.file.update((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id))); this.revision++ }
  asks = asks
  async run(id: string, action: AppAction, ask: Ask): Promise<Result> {
    const app = appOf(id), fields = this.fields(id), act = CONNECTORS[id]?.run[action]
    if (!app) throw new Error('I do not know that app')
    if (!fields) throw new Error(`${app.name} is not connected yet. You can do that in the Connect apps tab`)
    if (!act) throw new Error(`I cannot do that with ${app.name}. There I can: ${app.actions.join(', ')}`)
    try { return await act(fields, ask, this.kit(id)) } catch (error) { if (ask.signal.aborted) throw error; throw new Error(`${app.name}: ${(error as Error).message.replace(/[.]*$/, '')}`) }
  }
}
