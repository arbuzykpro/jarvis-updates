import { review } from '../shared/review'
import { sayWeek } from '../shared/weekly'
import { limits } from './limits'
import { dayKey, sayUsage, total } from '../shared/usage'
import { statfs } from 'node:fs/promises'
import os from 'node:os'
import { net } from 'electron'
import models from '../../config/models.json'
import { AI_NAMES, SERVICE_NAMES, VOICE_NAMES, type AppEvent, toolOn, type Forecast, type HudData, type KeyName, type ServiceCard, type Settings, type Snapshot, type VoiceName } from '../shared/types'
import { OWN_VOICES } from '../shared/ownvoice'
import { connect } from '../shared/graph'
import type { Agents } from './agents'
import type { Assistant } from './assistant'
import type { DataStore } from './data'
import { briefing, buildFeed, weatherLine, type Facts } from './feed'
import type { KeyStore } from './keys'
import { listeners } from './listen'
import { health } from './services'
import type { Focus } from './focus'
import { VOICE_ID } from './speak'
import type { ToolBox } from './toolbox'
import { fetchWeather } from './tools/get_weather'
import type { Updates } from './updates'

interface Sources { data: DataStore; keys: KeyStore; tools: ToolBox; assistant: Assistant; agents: Agents; updates: Updates; focus: Focus; quiet: Focus; document: () => Snapshot['document']; interpreting: () => Snapshot['interpreting']; usage: () => Snapshot['usage']; projects: () => Snapshot['projects']; standIn: () => string | null; apps: () => { list(): string[]; revision: number }; settings: () => Settings; ownVoice: () => boolean; visible: () => boolean; emit: (event: AppEvent) => void }

const WEATHER_EVERY = 20 * 60_000
const WEATHER_RETRY = 60_000
const DAY = 86_400_000

/** Collects what the interface shows about this computer and about JARVIS. */
export class HudSource {
  private before = cpu()
  private weather: HudData['weather'] = null
  private forecast: Forecast | null = null
  private stars: { revision: number; value: HudData['stars'] } = { revision: -1, value: { count: 0, links: [] } }
  private asking: Promise<void> | null = null
  private weatherCity = ''
  private nextWeather = 0
  private load = { cpu: 0, ram: 0, disk: 0, diskFreeGb: 0, diskGb: 0 }

  constructor(private readonly s: Sources) {
    void this.measure()
    setInterval(() => void this.tick(), 2000)
  }

  /** What JARVIS still needs before he can think and speak with the current choices. */
  missing(): string[] {
    const { keys, settings } = this.s
    const { ai, voice } = settings()
    const need: [KeyName, string][] = [[ai, `${SERVICE_NAMES[ai]} key`], ...(voice === 'jarvis' ? [] : [[voice, `${SERVICE_NAMES[voice]} key`], [VOICE_ID[voice], `${SERVICE_NAMES[voice]} voice ID`]] satisfies [KeyName, string][])]
    return [...need.filter(([name]) => !keys.has(name)).map(([, label]) => label), ...(voice === 'jarvis' && !this.s.ownVoice() ? ['JARVIS voice download'] : [])]
  }

  private facts(): Facts {
    const { data, agents, updates } = this.s
    return {
      now: Date.now(), suggestions: data.suggestions.get().filter((s) => !s.dropped).length, todos: data.todos.get(), reminders: data.reminders.get(), agents: agents.list(), update: updates.status, ...this.load,
      online: net.isOnline(), weather: this.weather, missing: this.missing(),
      declined: [...health].map(([service, kind]) => kind === 'credit' ? `${service} is out of credit` : `${service} declined its key`)
    }
  }
  /** Waits a moment for the weather if it is not known yet, for example right after the start. */
  async line(what: 'briefing' | 'weather' | 'review' | 'week', opening = ''): Promise<string> {
    const { address, city } = this.s.settings()
    const { data } = this.s
    if (what === 'week') return sayWeek({ now: Date.now(), address, todos: data.todos.get(), habits: data.habits.get(), focus: data.focusLog.get(), usage: this.s.settings().screenTime ? this.s.usage() : null })
    if (what === 'review') return this.withUsage(review({ now: Date.now(), address, todos: data.todos.get(), reminders: data.reminders.get(), habits: data.habits.get() }))
    this.keepWeather()
    if (!this.weather && this.asking) await Promise.race([this.asking, new Promise((done) => setTimeout(done, 5000))])
    if (what === 'briefing') { await this.measure(); return briefing(this.facts(), address, opening) }
    return this.weather ? weatherLine(this.weather) : city ? `I have no weather for ${city} at the moment, ${address}.` : `Tell me your city in Settings, ${address}, and I will watch its weather.`
  }

  private withUsage(line: string): string {
    const day = this.s.settings().screenTime ? this.s.usage()?.[dayKey(Date.now())] : undefined
    return total(day) < 60 ? line : `${line} ${sayUsage(day, 'today')}`
  }

  /** A fresh look at this computer, also while the window is hidden. */
  async health(): Promise<{ cpu: number; ram: number; disk: number; freeGb: number }> {
    const now = cpu(), before = this.watched
    this.watched = now
    const load = percent(1 - (now.idle - before.idle) / Math.max(1, now.total - before.total))
    const disk = await statfs(os.homedir()).catch(() => null)
    return { cpu: load, ram: percent(1 - os.freemem() / os.totalmem()), disk: disk ? percent(1 - disk.bavail / disk.blocks) : 0, freeGb: Math.round((disk?.bavail ?? 0) * (disk?.bsize ?? 0) / 1024 ** 3) }
  }
  private watched = cpu()

  private hasVoice(voice: VoiceName): boolean { return voice === 'jarvis' ? this.s.ownVoice() : this.s.keys.has(voice) && this.s.keys.has(VOICE_ID[voice]) }

  private services(): ServiceCard[] {
    const { keys, settings, updates } = this.s
    const { ai, voice } = settings()
    const card = (id: (typeof AI_NAMES)[number] | (typeof VOICE_NAMES)[number], ready: boolean, chosen: boolean): ServiceCard => {
      const name = SERVICE_NAMES[id]
      const trouble = health.get(name)
      return { id, name, on: ready && !trouble, state: !ready ? (id === 'jarvis' ? 'Not downloaded' : 'Not linked') : trouble ? (trouble === 'credit' ? 'Out of credit' : 'Key declined') : chosen ? 'In use' : id === 'jarvis' ? 'Ready' : 'Key saved' }
    }
    const listener = listeners(ai, voice, keys)[0]
    const update = { unsupported: 'Installed app only', unset: 'Not set up', idle: 'Waiting', checking: 'Checking', current: 'Up to date', downloading: `Downloading ${updates.status.percent}%`, ready: 'Ready to install', failed: 'Check failed' }[updates.status.state]
    return [
      ...(['claude', 'openai', 'gemini', 'groq', 'nvidia', 'openrouter'] as const).map((id) => card(id, keys.has(id), id === ai)),
      ...VOICE_NAMES.map((id) => card(id, this.hasVoice(id), id === voice)),
      { id: 'listening', name: 'Listening', on: !!listener, state: listener ? SERVICE_NAMES[listener] : 'Needs a key' },
      { id: 'weather', name: 'Open-Meteo', on: !!this.weather, state: this.weather ? 'Connected' : 'No data' },
      { id: 'updates', name: 'Updates', on: ['current', 'ready', 'downloading', 'checking', 'idle'].includes(updates.status.state), state: update }
    ]
  }

  snapshot(): Snapshot {
    const { data, tools, agents, settings, updates } = this.s
    const { ai, voice } = settings()
    const gb = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`
    const hours = os.uptime() / 3600
    const listener = listeners(ai, voice, this.s.keys)[0]
    return {
      memories: data.memories.get(), suggestions: data.suggestions.get().filter((s) => !s.dropped), notes: data.notes.get(), todos: data.todos.get(), reminders: data.reminders.get(), workflows: data.workflows.get(), habits: data.habits.get(), document: this.s.document(), interpreting: this.s.interpreting(), conversation: data.conversation.get(),
      projects: this.s.projects(), limits: limits.rows(), rules: data.rules.get(), focusLog: data.focusLog.get(), standIn: this.s.standIn(), apps: this.s.apps().list(),
      agents: agents.list(), feed: buildFeed(this.facts()),
      tools: tools.all().map(({ name, description }) => ({ name, description, on: toolOn(settings(), name), uses: tools.uses.get(name) ?? 0 })),
      forecast: this.forecast, usage: this.s.usage(),
      models: [
        { name: 'Thinking', model: `${SERVICE_NAMES[ai]}, ${models.chat[ai].model}` },
        { name: 'Listening', model: listener ? `${SERVICE_NAMES[listener]}, ${models.listen[listener]}` : 'Needs a key' },
        { name: 'Voice', model: voice === 'jarvis' ? `${OWN_VOICES[settings().ownVoice].name}, Kokoro 82M on this computer` : `${SERVICE_NAMES[voice]}, ${models.voice[voice].model}` }
      ],
      system: [
        { name: 'Computer', value: os.hostname() }, { name: 'System', value: `${os.version()} (${os.release()})` },
        { name: 'Processor', value: `${os.cpus()[0]?.model.trim() ?? 'Unknown'}, ${os.cpus().length} threads` }, { name: 'Processor load', value: `${this.load.cpu}%` },
        { name: 'Memory', value: `${gb(os.totalmem() - os.freemem())} of ${gb(os.totalmem())} in use` }, { name: 'Disk', value: `${this.load.diskFreeGb} GB free of ${this.load.diskGb} GB` },
        { name: 'Running for', value: hours < 24 ? `${Math.floor(hours)}h ${Math.round((hours % 1) * 60)}m` : `${Math.floor(hours / 24)} days ${Math.floor(hours % 24)}h` },
        { name: 'Network', value: net.isOnline() ? 'Online' : 'Offline' }, { name: 'JARVIS', value: `Version ${updates.status.version}` }
      ]
    }
  }

  private async refreshWeather(city: string): Promise<void> {
    this.nextWeather = Date.now() + WEATHER_RETRY
    try {
      const w = await fetchWeather(city, undefined, 7)
      if (city !== this.weatherCity) return
      const [name, ...rest] = w.place.split(', ')
      this.weather = { place: [name, rest.at(-1)].filter(Boolean).join(', '), celsius: w.now.celsius!, sky: w.now.sky }
      this.forecast = {
        place: w.place, now: { sky: w.now.sky, celsius: w.now.celsius!, feels: w.now.feels_like!, humidity: w.now.humidity_percent!, wind: w.now.wind_kmh! },
        days: w.days.map((d) => ({ date: String(d.date), sky: d.sky, high: Number(d.high), low: Number(d.low), rain: Number(d.rain_chance_percent ?? 0) }))
      }
      this.nextWeather = Date.now() + WEATHER_EVERY
      this.own++
    } catch { /* the last known weather stays until the next attempt */ }
  }

  private async measure(): Promise<void> {
    const now = cpu()
    const load = 1 - (now.idle - this.before.idle) / Math.max(1, now.total - this.before.total)
    this.before = now
    const disk = await statfs(os.homedir()).catch(() => null)
    const gb = (blocks: number) => Math.round(blocks * (disk?.bsize ?? 0) / 1024 ** 3)
    this.load = { cpu: percent(load), ram: percent(1 - os.freemem() / os.totalmem()), disk: disk ? percent(1 - disk.bavail / disk.blocks) : 0, diskFreeGb: gb(disk?.bavail ?? 0), diskGb: gb(disk?.blocks ?? 0) }
  }

  /** Raised when something changes that is not in the data files. */
  private own = 0
  private keepWeather(): void {
    const { city } = this.s.settings()
    if (city !== this.weatherCity) { this.weatherCity = city; this.weather = null; this.forecast = null; this.nextWeather = 0; this.own++ }
    if (city && net.isOnline() && Date.now() > this.nextWeather) this.asking = this.refreshWeather(city).finally(() => { this.asking = null })
  }
  /** The small constellation: the newest memories and notes, joined where they share words. */
  private constellation(): HudData['stars'] {
    const { data } = this.s
    if (this.stars.revision !== data.revision) {
      const items = [...data.memories.get(), ...data.notes.get()].toSorted((a, b) => b.createdAt - a.createdAt).slice(0, 17)
      this.stars = { revision: data.revision, value: { count: items.length, links: connect(items).slice(0, 40) } }
    }
    return this.stars.value
  }

  /** Runs every two seconds, and at once after a change in a tab. */
  async tick(measure = true): Promise<void> {
    const { data, keys, tools, assistant, agents, updates, settings, visible, emit } = this.s
    if (!visible()) return
    const { muted, address, ai, voice } = settings()
    this.keepWeather()
    if (measure) await this.measure()
    const now = Date.now()
    const upcoming = [
      ...data.reminders.get().map(({ text, dueAt }) => ({ text, dueAt, done: false })),
      ...data.todos.get().flatMap((t) => t.dueAt && t.dueAt > now - DAY ? [{ text: t.text, dueAt: t.dueAt, done: t.done }] : [])
    ].toSorted((a, b) => a.dueAt - b.dueAt).slice(0, 40)
    emit({
      type: 'hud',
      data: {
        cpu: this.load.cpu, ram: this.load.ram, disk: this.load.disk,
        memories: data.memories.get().length, todos: data.todos.get().filter((t) => !t.done).length, tools: tools.specs().length,
        exchanges: data.conversation.get().filter((l) => l.role === 'user').length, turns: assistant.answered, toolCalls: tools.calls + agents.calls,
        ai: keys.has(ai) && !health.has(SERVICE_NAMES[ai]), voice: this.hasVoice(voice) && !health.has(SERVICE_NAMES[voice]), listening: listeners(ai, voice, keys).length > 0,
        muted, online: net.isOnline(), address, version: updates.status.version, revision: data.revision + this.s.apps().revision + limits.revision + agents.revision + this.own, focus: this.s.focus.running, quiet: this.s.quiet.running, stars: this.constellation(),
        upcoming, agents: agents.list().map(({ id, status }) => ({ id, status })), feed: buildFeed(this.facts()).slice(0, 6), services: this.services(), weather: this.weather
      }
    })
  }
}

const percent = (n: number): number => Math.max(0, Math.min(100, Math.round(n * 100)))
const cpu = () => os.cpus().reduce((sum, { times }) => ({ idle: sum.idle + times.idle, total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq }), { idle: 0, total: 0 })
