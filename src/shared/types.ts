import type { Watching } from './watch'
import { z } from 'zod'
import { OWN_VOICE_NAMES, type OwnVoiceStatus } from './ownvoice'
import { UI_LANGUAGES } from './language'
import { REPEATS, type Repeat } from './repeat'
import type { Doc } from './document'
import type { Habit } from './habits'
import { LANG_CODES, type Lang } from './languages'
import { PERSONALITY_NAMES, PRESET_IDS } from './style'
import { ACCENT_NAMES, MAX_CORRECTIONS, PAUSE_NAMES } from './accent'
import { HEX, MAX_THEMES, OWN_ID, THEMES } from './theme'
import { MAX_LIMITS, type UsageLog } from './usage'
import { ruleSchema, type Rule } from './rules'
import type { FocusEntry } from './weekly'
import type { LiveName } from './live'

export const AI_NAMES = ['claude', 'groq', 'gemini', 'openai', 'nvidia', 'openrouter'] as const
export const VOICE_NAMES = ['jarvis', 'elevenlabs', 'fish'] as const
export type AiName = (typeof AI_NAMES)[number]
export type VoiceName = (typeof VOICE_NAMES)[number]
/** Voices from a service that needs a key. The JARVIS voice is made on this computer. */
export type OnlineVoice = Exclude<VoiceName, 'jarvis'>
export const SERVICE_NAMES = { claude: 'Claude', groq: 'Groq', gemini: 'Gemini', openai: 'OpenAI', nvidia: 'NVIDIA', openrouter: 'OpenRouter', jarvis: 'JARVIS voice', elevenlabs: 'ElevenLabs', fish: 'Fish Audio' } as const
export type ServiceName = (typeof SERVICE_NAMES)[AiName | VoiceName] | 'network'

/** Languages the user can choose to speak in. 'auto' lets the listening service work it out. */
export const SPEECH_LANGUAGES = ['auto', 'en', 'uk', 'ru', 'pl', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'cs', 'sk', 'ro', 'hu', 'bg', 'el', 'tr', 'sv', 'da', 'no', 'fi', 'ar', 'he', 'hi', 'id', 'vi', 'ja', 'ko', 'zh'] as const
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number]

export const settingsSchema = z.object({
  shortcut: z.string().min(1).max(60),
  wakeWord: z.boolean(),
  wakeSensitivity: z.number().min(0).max(1),
  /** Whether “Hey Jarvis” wakes him, beside the words the user has taught. */
  heyJarvis: z.boolean(),
  /** Taught words: how each recording sounds, not the recording itself. */
  wakeWords: z.array(z.object({ name: z.string().trim().min(1).max(40), samples: z.array(z.string().max(12_000).regex(/^[A-Za-z0-9+/=]+$/)).min(1).max(5) })).max(5),
  bargeIn: z.boolean(),
  followUp: z.boolean(),
  microphoneId: z.string().max(300),
  speakerId: z.string().max(300),
  voiceVolume: z.number().min(0).max(1),
  subtitles: z.boolean(),
  address: z.string().trim().min(1).max(40),
  animationIntensity: z.number().min(0).max(1.5),
  openAtLogin: z.boolean(),
  muted: z.boolean(),
  city: z.string().trim().max(80),
  ai: z.enum(AI_NAMES),
  voice: z.enum(VOICE_NAMES),
  /** Which of his own voices he uses when `voice` is 'jarvis'. */
  ownVoice: z.enum(OWN_VOICE_NAMES),
  disabledTools: z.array(z.string().max(60)).max(100),
  /** How long a focus session lasts, in minutes. */
  focusMinutes: z.number().int().min(1).max(240),
  dailyBriefing: z.boolean(),
  /** Loudness of the small interface sounds. Zero is off. */
  sounds: z.number().min(0).max(1),
  /** A built-in theme, or the id of one the user has made. */
  theme: z.string().refine((t) => Object.hasOwn(THEMES, t) || OWN_ID.test(t)),
  ownThemes: z.array(z.object({ id: z.string().regex(OWN_ID), name: z.string().trim().min(1).max(30), a: z.string().regex(HEX), b: z.string().regex(HEX), h: z.string().regex(HEX), bg: z.string().regex(HEX) })).max(MAX_THEMES),
  language: z.enum(UI_LANGUAGES),
  speechLanguage: z.enum(SPEECH_LANGUAGES),
  accent: z.enum(ACCENT_NAMES),
  /** Words that are regularly misheard, and what they should be. */
  corrections: z.array(z.object({ heard: z.string().trim().min(1).max(80), meant: z.string().trim().min(1).max(80) })).max(MAX_CORRECTIONS),
  /** How long he waits before he takes a sentence as finished. */
  pause: z.enum(PAUSE_NAMES),
  /** Counts how long each program is used. On this computer only. */
  screenTime: z.boolean(),
  screenLimits: z.array(z.object({ app: z.string().trim().min(1).max(80), minutes: z.number().int().min(1).max(1440) })).max(MAX_LIMITS),
  /** Whether JARVIS may look at the screen when asked. */
  screen: z.boolean(),
  /** Which AI may help out while the chosen one has reached its limit. */
  spare: z.enum(['off', 'free', 'all']),
  /** Tells the user when memory runs short. */
  guard: z.boolean(),
  /** Keeps what the user copies, encrypted and on this computer only. */
  clips: z.boolean(),
  /** Whether the user's paired iPhone may connect over the home network. */
  phone: z.boolean(),
  /** Whether JARVIS may use other programs' windows: clicking, typing and pressing keys. */
  control: z.boolean(),
  /** Whether the paired iPhone may be used as a touchpad and keyboard. */
  remote: z.boolean(),
  personality: z.enum(PERSONALITY_NAMES),
  /** Ready-made wishes about how he talks. */
  presets: z.array(z.enum(PRESET_IDS)).max(PRESET_IDS.length),
  /** The two languages of the interpreter. */
  languages: z.tuple([z.enum(LANG_CODES), z.enum(LANG_CODES)]),
  /** The GitHub repository that holds new versions, as owner/name. */
  updateRepo: z.string().trim().regex(/^$|^[A-Za-z0-9-]{1,39}\/[\w.-]{1,100}$/)
})
export type Settings = z.infer<typeof settingsSchema>

export const defaultSettings: Settings = {
  shortcut: 'CommandOrControl+Shift+J',
  wakeWord: false,
  wakeSensitivity: 0.5,
  heyJarvis: true,
  wakeWords: [],
  bargeIn: true,
  followUp: true,
  microphoneId: 'default',
  speakerId: 'default',
  voiceVolume: 0.9,
  subtitles: true,
  address: 'sir',
  animationIntensity: 1,
  openAtLogin: false,
  muted: false,
  city: '',
  ai: 'groq',
  voice: 'fish',
  ownVoice: 'gentleman',
  disabledTools: [],
  updateRepo: '',
  focusMinutes: 25,
  dailyBriefing: true,
  sounds: 0.4,
  theme: 'arc',
  ownThemes: [],
  language: 'en',
  speechLanguage: 'auto',
  accent: 'none',
  corrections: [],
  pause: 'short',
  screenTime: false,
  screenLimits: [],
  screen: false,
  spare: 'free',
  guard: true,
  clips: false,
  phone: false,
  control: false,
  remote: false,
  personality: 'butler',
  presets: [],
  languages: ['en', 'de']
}

export const CONTROL_TOOLS: readonly string[] = ['window', 'read_window', 'click', 'type_text', 'press_keys']
/** Looking at the screen and controlling the computer have their own settings, because they are off until the user allows them. */
export const toolOn = (s: Settings, name: string): boolean => name === 'see_screen' || name === 'watch_screen' ? s.screen : CONTROL_TOOLS.includes(name) ? s.control : !s.disabledTools.includes(name)

const keyField = z.string().trim().min(1).max(400).regex(/^[\x21-\x7e]+$/)
export const KEY_NAMES = ['claude', 'groq', 'gemini', 'openai', 'nvidia', 'openrouter', 'elevenlabs', 'elevenlabsVoice', 'fish', 'fishModel'] as const
export const keyNameSchema = z.enum(KEY_NAMES)
const oneKey = keyField.optional()
export const keysSchema = z.object({ claude: oneKey, groq: oneKey, gemini: oneKey, openai: oneKey, nvidia: oneKey, openrouter: oneKey, elevenlabs: oneKey, elevenlabsVoice: oneKey, fish: oneKey, fishModel: oneKey }).strict()
export type KeyInput = z.infer<typeof keysSchema>
export type KeyName = keyof KeyInput
/** Only says where a key comes from. The key itself never leaves the main process. */
export type KeyStatus = Record<KeyName, 'missing' | 'env' | 'saved'>

export interface Memory { id: string; text: string; createdAt: number }
export interface Note { id: string; text: string; createdAt: number }
export interface Todo { id: string; text: string; done: boolean; createdAt: number; dueAt?: number; doneAt?: number }
export interface Reminder { id: string; kind: 'timer' | 'reminder'; text: string; dueAt: number; repeat?: Repeat }
export interface Schedule { time: string; repeat: 'daily' | 'weekdays' }
/** Something JARVIS would like to remember. Dropped ones are kept, so that he never asks twice. */
export interface Suggestion { id: string; text: string; createdAt: number; replaces?: string; dropped?: true }
/** `say` holds the phrases that start it. */
export interface Workflow { id: string; name: string; steps: string[]; say?: string[]; schedule?: Schedule; lastRun?: number }
export const workflowPrompt = (w: Workflow): string => `Run my workflow "${w.name}". Carry out every step in order with your tools, then report briefly.\n${w.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
/** A program and all the memory its processes use. */
export interface Program { name: string; process: string; mb: number; window: boolean }
export interface Clip { id: string; text: string; at: number }
export interface ChatLine { role: 'user' | 'assistant'; content: string; at?: number }
export interface Agent {
  id: string; name: string; description: string; example: string; tools: string[]
  status: 'standby' | 'working' | 'done' | 'failed'
  task: string; result: string; steps: string[]; at: number
  /** The project it has built or is building, and the files in it. */
  folder: string; files: string[]
}
/** Something the agents have built. `cover` changes with its picture and is 0 without one. */
export interface Project { name: string; files: number; page: boolean; at: number; cover: number; undo: boolean }
/** How much of its allowance a model has left. Null where the service does not say. */
export interface LimitRow { service: ServiceName; model: string; left: number | null; most: number | null; /** Percent of what is allowed in a minute. */ minute: number | null; tokens: number; requests: number; /** When it can answer again, or 0. */ back: number }
export interface FileQuery { words: string; kind?: FileKind; days?: number }
export const FILE_KINDS = ['pdf', 'document', 'picture', 'video', 'music', 'archive', 'program', 'folder'] as const
export type FileKind = (typeof FILE_KINDS)[number]
export interface FileHit { id: string; name: string; folder: string; size: number; at: number }
/** What the PC doctor has found. `process` can be closed with a button, `link` opens a page of the Windows settings. */
export interface Finding { level: 'bad' | 'hint' | 'good'; title: string; text: string; process?: string; link?: 'startup' | 'storage' | 'power' | 'update' }
/** One line of the intelligence feed. `act` is what a click opens. */
export interface FeedItem { icon: string; title: string; sub: string; tag: 'INFO' | 'WARN' | 'TIP' | 'LIVE' | ''; tone: 'cyan' | 'amber' | 'green' | 'red' | 'blue' | 'purple'; act: string }
export interface Forecast { place: string; now: { sky: string; celsius: number; feels: number; humidity: number; wind: number }; days: { date: string; sky: string; high: number; low: number; rain: number }[] }
/** One place on the map. `box` is west, south, east, north. */
export interface MapStop { name: string; full: string; lon: number; lat: number; box?: [number, number, number, number]; country?: string; what?: string; when?: string }
/** Places in the order of events. `connect` draws the way between them. */
export interface MapStory { title: string; stops: MapStop[]; connect: boolean; /** Shows the borders of that year. Negative is BC. */ year?: number }
export interface ServiceCard { id: string; name: string; state: string; on: boolean }
export interface UpdateStatus { state: 'unsupported' | 'unset' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'failed'; version: string; next: string; percent: number; message: string }

/** Everything the tabs show. */
export interface Snapshot {
  memories: Memory[]; suggestions: Suggestion[]; notes: Note[]; todos: Todo[]; reminders: Reminder[]; workflows: Workflow[]; habits: Habit[]; conversation: ChatLine[]
  /** The open document, and the languages he is interpreting between. */
  document: { name: string; pages: number; scanned: number } | null
  interpreting: [Lang, Lang] | null
  agents: Agent[]; feed: FeedItem[]; projects: Project[]; limits: LimitRow[]; rules: Rule[]; focusLog: FocusEntry[]
  /** The AI that answers now, if it is not the chosen one. */
  /** The ids of the connected apps. */
  apps: string[]
  standIn: string | null
  tools: { name: string; description: string; on: boolean; uses: number }[]
  system: { name: string; value: string }[]
  models: { name: string; model: string }[]
  forecast: Forecast | null
  /** Seconds in each program, by day. Null where it cannot be counted. */
  usage: UsageLog | null
}

const id = z.string().min(1).max(60)
const text = z.string().trim().min(1).max(4000)
const when = z.number().int().positive().max(8.64e15)
/** Every change the tabs can make. */
export const changeSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('todo.add'), text, dueAt: when.optional() }),
  z.object({ do: z.literal('todo.set'), id, done: z.boolean() }),
  z.object({ do: z.literal('todo.delete'), id }),
  z.object({ do: z.literal('reminder.add'), text: z.string().trim().min(1).max(300), dueAt: when, repeat: z.enum(REPEATS).optional() }),
  z.object({ do: z.literal('reminder.delete'), id }),
  z.object({ do: z.literal('memory.add'), text: z.string().trim().min(2).max(300) }),
  z.object({ do: z.literal('memory.delete'), id }),
  z.object({ do: z.literal('suggestion.keep'), id }),
  z.object({ do: z.literal('suggestion.drop'), id }),
  z.object({ do: z.literal('note.save'), id: id.optional(), text }),
  z.object({ do: z.literal('note.delete'), id }),
  z.object({ do: z.literal('workflow.save'), id: id.optional(), name: z.string().trim().min(1).max(80), say: z.array(z.string().trim().min(2).max(60)).max(5).optional(), steps: z.array(z.string().trim().min(1).max(500)).min(1).max(20), schedule: z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), repeat: z.enum(['daily', 'weekdays']) }).optional() }),
  z.object({ do: z.literal('workflow.delete'), id }),
  z.object({ do: z.literal('habit.add'), text: z.string().trim().min(2).max(80) }),
  z.object({ do: z.literal('habit.log'), id, by: z.union([z.literal(1), z.literal(-1)]) }),
  z.object({ do: z.literal('habit.delete'), id }),
  z.object({ do: z.literal('conversation.clear') }),
  z.object({ do: z.literal('usage.clear') }),
  z.object({ do: z.literal('agent.run'), id, task: text }),
  z.object({ do: z.literal('agent.stop'), id }),
  z.object({ do: z.literal('rule.save'), rule: ruleSchema }),
  z.object({ do: z.literal('rule.delete'), id }),
  z.object({ do: z.literal('project.undo'), id: z.string().min(1).max(60) }), z.object({ do: z.literal('project.delete'), id: z.string().min(1).max(60) }),
  z.object({ do: z.literal('tool.set'), id, on: z.boolean() })
])
export type Change = z.infer<typeof changeSchema>
export type TurnSource = 'voice' | 'text' | 'system'
export type ErrorKind = 'offline' | 'auth' | 'rate' | 'credit' | 'timeout' | 'server' | 'voice' | 'microphone' | 'missing-key' | 'unknown'

/** Real values for the interface, sent every two seconds while the window is visible. */
export interface HudData {
  cpu: number; ram: number; disk: number
  memories: number; todos: number; tools: number; exchanges: number; turns: number; toolCalls: number
  ai: boolean; voice: boolean; listening: boolean; muted: boolean; online: boolean; address: string; version: string
  /** Changes whenever a tab has something new to show. */
  revision: number
  upcoming: { text: string; dueAt: number; done: boolean }[]
  agents: { id: string; status: Agent['status'] }[]
  feed: FeedItem[]
  services: ServiceCard[]
  weather: { place: string; celsius: number; sky: string } | null
  /** The running focus session. */
  focus: { from: number; until: number } | null
  /** The running quiet time. */
  quiet: { from: number; until: number } | null
  /** The newest memories and notes, and which of them belong together. */
  stars: { count: number; links: [number, number][] }
}

export type AppEvent =
  | { type: 'hud'; data: HudData }
  | { type: 'turn-start'; turn: number; source: TurnSource; userText: string }
  | { type: 'sentence'; turn: number; index: number; text: string; audio: Uint8Array | null }
  | { type: 'turn-end'; turn: number; count: number; expectsReply: boolean }
  | { type: 'ignored' }
  /** `voiceOnly` means the reply carries on as text. */
  | { type: 'error'; kind: ErrorKind; message: string; voiceOnly?: boolean }
  | { type: 'notice'; message: string; action?: 'restart' | 'settings' | 'programs' | 'report'; snooze?: string }
  /** Opens the map with this story, or closes it with null. */
  | { type: 'map'; story: MapStory | null }
  | { type: 'scale'; ids: string[] }
  /** Opens the map with what happens right now. */
  | { type: 'live'; show: LiveName[] }
  | { type: 'alert' }
  /** Asks how long he should be quiet. */
  | { type: 'ask-quiet' }
  | { type: 'watching'; state: Watching }
  | { type: 'watched'; jpeg: Uint8Array }
  /** Opens the clipboard history with this search. */
  | { type: 'clips'; search: string }
  | { type: 'clips-changed' }
  /** Opens a tab, and hands it something to begin with. */
  | { type: 'open-view'; view: 'files' | 'doctor' | 'report' | 'projects'; detail: string }
  | { type: 'mini'; on: boolean }
  | { type: 'update'; update: UpdateStatus }
  | { type: 'settings'; settings: Settings }
  | { type: 'keys'; keys: KeyStatus }
  | { type: 'own-voice'; status: OwnVoiceStatus; ukrainian?: boolean }
  | { type: 'push-to-talk' }
  | { type: 'open-settings'; section?: 'phone' }
  | { type: 'phone' }
  | { type: 'visible'; visible: boolean }

export interface InitData {
  settings: Settings
  keys: KeyStatus
  platform: string
  packaged: boolean
  shortcutError: string | null
  update: UpdateStatus
  listener: string | null
  own: OwnVoiceStatus
  ukrainian: OwnVoiceStatus
  /** Someone new, who gets the welcome tour. */
  tour: boolean
}

export interface PhoneStatus { on: boolean; error: string | null; lastSeen: number }
/** What the phone scans: the text itself, and the squares of its picture. */
export interface PhoneCode { value: string; size: number; path: string }
/** Whether the phone can reach this computer from another network. */
export interface Away { state: 'missing' | 'signed-out' | 'off' | 'no-phone' | 'ready'; phoneOnline?: boolean }
export interface PhoneAnswer { status: PhoneStatus; code: PhoneCode | null; away: Away; waiting: string[] }

export interface KeyTest { name: KeyName; ok: boolean; message: string }

export const LINKS = {
  claude: 'https://platform.claude.com/settings/keys',
  groq: 'https://console.groq.com/keys',
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
  nvidia: 'https://build.nvidia.com/settings/api-keys',
  openrouter: 'https://openrouter.ai/settings/keys',
  elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
  elevenlabsVoice: 'https://elevenlabs.io/app/voice-library',
  fish: 'https://fish.audio/app/developers/get-started/',
  fishModel: 'https://fish.audio/app/my-voices/',
  github: 'https://github.com/new'
} as const
export type LinkName = keyof typeof LINKS

export interface JarvisApi {
  init(): Promise<InitData>
  ready(): void
  updateSettings(patch: Partial<Settings>): Promise<{ settings: Settings; error: string | null }>
  saveKeys(keys: KeyInput): Promise<KeyStatus>
  removeKeys(names: KeyName[]): Promise<KeyStatus>
  testKeys(names: KeyName[]): Promise<KeyTest[]>
  /** The service that turns speech into text with the current choices, or null. */
  listener(): Promise<string | null>
  /** Downloads the JARVIS voice once. Progress arrives as 'own-voice' events. */
  downloadVoice(ukrainian: boolean): void
  /** Says one line, to hear how he sounds. */
  tryVoice(): void
  sendText(text: string): void
  sendVoice(wav: ArrayBuffer): void
  /** Only turns speech into text, to try out how well he understands. Nothing is answered or kept. */
  hear(wav: ArrayBuffer): Promise<{ text: string } | { error: string }>
  /** Reports that everything of this turn has been played or shown. */
  played(turn: number): void
  /** Stops the current reply. `spoken` is how many sentences were actually heard. */
  cancel(spoken: number): void
  requestMicrophone(): Promise<boolean>
  snapshot(): Promise<Snapshot>
  change(change: Change): Promise<{ snapshot: Snapshot; error: string | null }>
  /** Speaks a summary made from real data, without using the AI. */
  tell(what: 'briefing' | 'weather' | 'review' | 'week'): void
  /** Opens a document that was read here, or closes it with null. */
  document(doc: Doc | null): Promise<void>
  askDocument(question: string): void
  /** Starts interpreting between two languages, or stops with null. */
  interpret(pair: [Lang, Lang] | null): void
  /** Finds a place and opens the map there. Empty means the user's own city. Returns what went wrong, or null. */
  findPlace(name: string): Promise<string | null>
  checkForUpdates(): void
  installUpdate(): void
  editPersonality(): void
  openLink(link: LinkName): void
  /** Connects an app. Returns what went wrong, or null. */
  connectApp(id: string, fields: Record<string, string>): Promise<string | null>
  disconnectApp(id: string): Promise<void>
  /** The page where the user gets the key for an app. */
  appHelp(id: string): void
  /** Tries what a connected app says right now. */
  tryApp(id: string): Promise<string>
  windowAction(action: 'minimize' | 'close' | 'fullscreen' | 'mini'): void
  /** Starts a focus session, or ends the running one. */
  focus(): void
  /** The welcome tour was finished or closed. */
  toured(done: boolean): void
  /** Nobody sees the screen live any more, neither JARVIS nor the phone. */
  stopWatching(): void
  /** Starts a quiet time of this many minutes, or ends it with null. */
  quiet(minutes: number | null): void
  /** What uses the most memory right now. */
  programs(): Promise<Program[]>
  /** Asks a program to close. Returns what happened. */
  closeProgram(process: string): Promise<string>
  /** What the user has copied. Null when it is not kept. */
  clips(): Promise<Clip[] | null>
  clip(action: 'copy' | 'delete' | 'clear', id: string): Promise<void>
  /** Saves, restores or clears the user's data. Returns what to tell the user. */
  backup(action: 'save' | 'restore' | 'clear'): Promise<string>
  /** Shows the pairing code, makes a new one, switches the connection off, or only asks how it is. */
  /** Opens what an agent has built: its folder, or its page in the browser. */
  openProject(agent: string, page: boolean): void
  /** The picture of a project, or null. */
  projectCover(name: string): Promise<Uint8Array | null>
  openFolder(project: string, page: boolean): void
  findFiles(query: FileQuery): Promise<FileHit[]>
  file(action: 'open' | 'show' | 'phone', id: string): Promise<string>
  doctor(): Promise<Finding[]>
  windowsSettings(page: NonNullable<Finding['link']>): void
  phone(action: 'status' | 'pair' | 'renew' | 'off' | 'copy' | 'tailscale' | 'send' | 'folder' | 'unsend' | 'show'): Promise<PhoneAnswer>
  onEvent(listener: (event: AppEvent) => void): void
}
