import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, globalShortcut, ipcMain, Menu, nativeImage, shell, systemPreferences, Tray, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { changeSchema, defaultSettings, keyNameSchema, keysSchema, LINKS, SERVICE_NAMES, settingsSchema, type AiName, type AppEvent, type InitData, type KeyName, type KeyTest, type Settings, type VoiceName } from '../shared/types'
import { Agents } from './agents'
import { Assistant } from './assistant'
import { applyChange } from './changes'
import { checkAi } from './chat'
import { DataStore } from './data'
import { spokenError } from './errors'
import { iconPath, personalityPath, readPersonality, registerScheme, serveFiles } from './files'
import { greeting } from './greeting'
import { HudSource } from './hud'
import { KeyStore } from './keys'
import { listeners } from './listen'
import { startReminders } from './reminders'
import { checkVoiceId, checkVoiceKey } from './speak'
import { JsonFile } from './store'
import { health } from './services'
import { ToolBox } from './toolbox'
import { allTools } from './tools'
import { Updates } from './updates'
import { createWindow, isOwnPage, secureSession } from './window'

if (app.isPackaged) delete process.env.JARVIS_TEST_API_URL
else if (process.env.JARVIS_TEST_USER_DATA) app.setPath('userData', process.env.JARVIS_TEST_USER_DATA)

registerScheme()
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

function start(): void {
  app.setAppUserModelId('com.jarvis.assistant')
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null)
  serveFiles()
  secureSession()

  const dir = app.getPath('userData')
  const settingsFile = new JsonFile<Settings>(join(dir, 'settings.json'), defaultSettings, (raw) => {
    // Keep every valid field, so one bad value does not reset the rest.
    const merged = { ...defaultSettings, ...(raw as object) }
    const parsed = settingsSchema.safeParse(merged)
    if (parsed.success) return parsed.data
    const bad = new Set(parsed.error.issues.map((i) => i.path[0]))
    return settingsSchema.parse({ ...defaultSettings, ...Object.fromEntries(Object.entries(merged).filter(([k]) => !bad.has(k))) })
  })
  const settings = () => settingsFile.get()
  const updatedFrom = previousVersion(dir)
  const keys = new KeyStore()
  const data = new DataStore(dir)

  let quitting = false
  let greeted = false
  let shortcutError: string | null = null
  const win = createWindow()
  const emit = (event: AppEvent) => { if (!win.isDestroyed()) win.webContents.send('event', event) }
  const show = () => { win.show(); if (win.isMinimized()) win.restore(); win.focus() }

  const context = { data, openExternal: (url: string) => shell.openExternal(url) }
  const tools = new ToolBox(allTools, context, (name) => !settings().disabledTools.includes(name))
  const assistant = new Assistant({ data, keys, tools, settings, personality: readPersonality, emit })
  const agents = new Agents({
    data, keys, settings, tools: allTools, context,
    finished: (agent) => void assistant.say(agent.status === 'done' ? `The ${agent.name} has finished, ${settings().address}. The result is in the Agents tab.` : `The ${agent.name} could not finish, ${settings().address}. The reason is in the Agents tab.`)
  })
  const updates = new Updates(settings, emit)
  startReminders(data, (line) => void assistant.say(line), () => settings().address)

  const hud = new HudSource({ data, keys, settings, tools, assistant, agents, updates, visible: () => !win.isDestroyed() && win.isVisible() && !win.isMinimized(), emit })

  // --- shortcut, login item, tray ---
  const bindShortcut = (accelerator: string): boolean => {
    try { return globalShortcut.register(accelerator, () => emit({ type: 'push-to-talk' })) } catch { return false }
  }
  if (!bindShortcut(settings().shortcut)) shortcutError = `The shortcut ${settings().shortcut} is already used by another program.`

  const update = (patch: Partial<Settings>): string | null => {
    const before = settings()
    let error: string | null = null
    const next = settingsSchema.parse({ ...before, ...patch })
    if (next.shortcut !== before.shortcut) {
      globalShortcut.unregisterAll()
      if (!bindShortcut(next.shortcut)) {
        error = `${next.shortcut} is not available. I kept ${before.shortcut}.`
        next.shortcut = before.shortcut
        bindShortcut(before.shortcut)
      } else shortcutError = null
    }
    if (next.openAtLogin !== before.openAtLogin && app.isPackaged) app.setLoginItemSettings({ openAtLogin: next.openAtLogin })
    settingsFile.set(next)
    refreshTray()
    if (next.updateRepo !== before.updateRepo) { updates.applySource(); if (next.updateRepo) void updates.check('user') }
    emit({ type: 'settings', settings: next })
    void hud.tick(false)
    return error
  }

  const tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: process.platform === 'darwin' ? 18 : 32 }))
  tray.setToolTip('JARVIS')
  tray.on('click', show)
  const refreshTray = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show', click: show },
    { label: 'Mute', type: 'checkbox', checked: settings().muted, click: (item) => { update({ muted: item.checked }) } },
    { label: 'Settings', click: () => { show(); emit({ type: 'open-settings' }) } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]))
  refreshTray()

  // --- window life cycle ---
  win.once('ready-to-show', () => win.show())
  win.on('close', (event) => { if (!quitting) { event.preventDefault(); win.hide() } })
  for (const name of ['show', 'restore'] as const) win.on(name as 'show', () => emit({ type: 'visible', visible: true }))
  for (const name of ['hide', 'minimize'] as const) win.on(name as 'hide', () => emit({ type: 'visible', visible: false }))
  win.webContents.on('render-process-gone', (_e, details) => { if (!quitting && details.reason !== 'clean-exit') win.reload() })
  // The installer starts JARVIS with this flag when it finds him already installed.
  const fromInstaller = (args: string[]) => args.includes('--from-installer')
  app.on('second-instance', (_e, args) => { show(); if (fromInstaller(args)) void updates.check('installer') })
  app.on('activate', show)
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => app.quit())

  // --- IPC. Every message must come from our own page and match its schema. ---
  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && isOwnPage(event.senderFrame?.url ?? '')
  const nothing = z.undefined()
  const listener = () => { const first = listeners(settings().ai, settings().voice, keys)[0]; return first ? SERVICE_NAMES[first] : null }
  function handle<T extends z.ZodType>(channel: string, schema: T, action: (input: z.infer<T>) => unknown): void {
    ipcMain.handle(channel, (event, input: unknown) => {
      if (!trusted(event)) throw new Error('Rejected')
      const parsed = schema.safeParse(input)
      if (!parsed.success) throw new Error('Invalid input')
      return action(parsed.data)
    })
  }
  function on<T extends z.ZodType>(channel: string, schema: T, action: (input: z.infer<T>) => unknown): void {
    ipcMain.on(channel, (event, input: unknown) => {
      const parsed = schema.safeParse(input)
      if (trusted(event) && parsed.success) void action(parsed.data)
    })
  }

  handle('init', nothing, (): InitData => ({ settings: settings(), keys: keys.status(), platform: process.platform, packaged: app.isPackaged, shortcutError, update: updates.status, listener: listener() }))
  on('ready', nothing, () => {
    if (greeted) return
    greeted = true
    void assistant.say(greeting(settings().address))
    void hud.tick()
    if (updatedFrom !== null) emit({ type: 'notice', message: `JARVIS is now version ${app.getVersion()}. Your keys, settings and memory are as you left them.` })
    if (fromInstaller(process.argv)) void updates.check('installer')
  })
  handle('settings:update', settingsSchema.partial().strict(), (patch) => {
    const error = update(patch)
    return { settings: settings(), error }
  })
  const keysChanged = () => { health.clear(); const status = keys.status(); void hud.tick(false); emit({ type: 'keys', keys: status }); return status }
  handle('keys:save', keysSchema, (input) => { keys.save(input); return keysChanged() })
  handle('keys:remove', z.array(keyNameSchema).max(8), (names) => { keys.remove(names); return keysChanged() })
  handle('listener', nothing, listener)
  handle('keys:test', z.array(keyNameSchema).max(8), (names): Promise<KeyTest[]> => Promise.all(names.map(async (name): Promise<KeyTest> => {
    const key = keys.get(name)
    if (!key) return { name, ok: false, message: 'Not set' }
    try { return { name, ok: true, message: await testKey(name, key) } } catch (error) { return { name, ok: false, message: spokenError(error, settings().address).message } }
  })))
  const testKey = async (name: KeyName, key: string): Promise<string> => {
    if (name === 'elevenlabsVoice' || name === 'fishModel') {
      const service: VoiceName = name === 'fishModel' ? 'fish' : 'elevenlabs'
      const account = keys.get(service)
      return account ? checkVoiceId(service, account, key) : `Saved. Add the ${SERVICE_NAMES[service]} key to check it.`
    }
    if (name === 'elevenlabs' || name === 'fish') return checkVoiceKey(name, key)
    await checkAi(name satisfies AiName, key)
    return 'Working'
  }
  on('chat:text', z.string().trim().min(1).max(4000), (text) => assistant.text(text))
  // 45 seconds of 16 kHz audio is about 1.4 MB.
  on('chat:voice', z.instanceof(ArrayBuffer).refine((b) => b.byteLength > 44 && b.byteLength < 2_000_000), (wav) => assistant.voice(new Uint8Array(wav)))
  on('chat:cancel', z.number().int().min(0).max(1000), (spoken) => assistant.cancel(spoken))
  handle('microphone:request', nothing, async () => {
    if (process.platform === 'darwin') return systemPreferences.askForMediaAccess('microphone')
    return process.platform !== 'win32' || systemPreferences.getMediaAccessStatus('microphone') !== 'denied'
  })
  handle('snapshot', nothing, () => hud.snapshot())
  handle('change', changeSchema, (change) => {
    const error = applyChange(change, data, agents, (name, on) => {
      // Confirming is part of the safety of the other tools, so it stays.
      if (name !== 'confirm_action' && allTools.some((t) => t.name === name)) update({ disabledTools: [...settings().disabledTools.filter((n) => n !== name), ...(on ? [] : [name])] })
    })
    void hud.tick(false)
    return { snapshot: hud.snapshot(), error }
  })
  on('tell', z.enum(['briefing', 'weather']), (what) => { assistant.cancel(0); void assistant.say(hud.line(what)) })
  on('update:check', nothing, () => updates.check('user'))
  on('update:install', nothing, () => updates.install())
  on('personality:edit', nothing, () => shell.openPath(personalityPath()))
  on('link:open', z.enum(Object.keys(LINKS) as [keyof typeof LINKS]), (link) => shell.openExternal(LINKS[link]))
  on('window:action', z.enum(['minimize', 'close', 'fullscreen']), (action) => {
    if (action === 'minimize') win.minimize()
    else if (action === 'close') win.close()
    else win.setFullScreen(!win.isFullScreen())
  })
}

/** The version that ran before this one, or null when nothing has changed. */
function previousVersion(dir: string): string | null {
  const file = new JsonFile<{ version: string }>(join(dir, 'version.json'), { version: '' })
  const before = file.get().version
  if (before === app.getVersion()) return null
  file.set({ version: app.getVersion() })
  // Version 1.0.0 did not write this file, but it did leave its data.
  return before || (existsSync(join(dir, 'conversation.json')) ? '1.0.0' : null)
}
