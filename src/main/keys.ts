import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'dotenv'
import { app, safeStorage } from 'electron'
import type { KeyInput, KeyName, KeyStatus } from '../shared/types'
import { JsonFile } from './store'

const ENV_NAMES: Record<KeyName, string> = {
  claude: 'ANTHROPIC_API_KEY', groq: 'GROQ_API_KEY', gemini: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY', nvidia: 'NVIDIA_API_KEY', openrouter: 'OPENROUTER_API_KEY',
  elevenlabs: 'ELEVENLABS_API_KEY', elevenlabsVoice: 'ELEVENLABS_VOICE_ID', fish: 'FISH_API_KEY', fishModel: 'FISH_MODEL_ID'
}
const NAMES = Object.keys(ENV_NAMES) as KeyName[]

/**
 * Keys come from .env during development, otherwise from an encrypted file.
 * .env is parsed directly rather than loaded into process.env, so child processes never inherit it.
 */
export class KeyStore {
  private readonly file = new JsonFile<Partial<Record<KeyName, string>>>(join(app.getPath('userData'), 'keys.json'), {})
  private readonly env: Partial<Record<KeyName, string>> = {}
  constructor() {
    if (app.isPackaged) return
    const path = join(app.getAppPath(), '.env')
    if (!existsSync(path)) return
    const values = parse(readFileSync(path))
    for (const name of NAMES) {
      const value = values[ENV_NAMES[name]]?.trim()
      if (value) this.env[name] = value
    }
  }
  get(name: KeyName): string | null {
    if (this.env[name]) return this.env[name]
    const stored = this.file.get()[name]
    if (!stored) return null
    try { return safeStorage.decryptString(Buffer.from(stored, 'base64')) } catch { return null }
  }
  has(name: KeyName): boolean { return this.get(name) !== null }
  status(): KeyStatus {
    const of = (name: KeyName) => (this.env[name] ? 'env' : this.has(name) ? 'saved' : 'missing')
    return Object.fromEntries(NAMES.map((name) => [name, of(name)])) as KeyStatus
  }
  save(keys: KeyInput): void {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Encrypted storage is not available on this computer, so the keys were not saved.')
    this.file.update((all) => {
      const next = { ...all }
      for (const [name, value] of Object.entries(keys)) if (value) next[name as KeyName] = safeStorage.encryptString(value).toString('base64')
      return next
    })
  }
  remove(names: KeyName[]): void { this.file.update((all) => Object.fromEntries(Object.entries(all).filter(([name]) => !names.includes(name as KeyName)))) }
}
