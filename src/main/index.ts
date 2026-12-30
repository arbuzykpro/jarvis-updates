import { existsSync } from 'node:fs'
import { tr } from '../shared/language'
import { freemem, totalmem } from 'node:os'
import { join } from 'node:path'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { app, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, powerMonitor, safeStorage, shell, systemPreferences, utilityProcess, Tray, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { FILE_KINDS, toolOn, changeSchema, CONTROL_TOOLS, KEY_NAMES, defaultSettings, keyNameSchema, keysSchema, LINKS, SERVICE_NAMES, settingsSchema, type AiName, type AppEvent, type FileQuery, type InitData, type KeyName, type KeyTest, type MapStory, type PhoneAnswer, type Settings, type OnlineVoice } from '../shared/types'
import { Agents, aloud, ROLES } from './agents'
import { APP_IDS, appOf } from '../shared/apps'
import { Connections } from './connect'
import { Shelf } from './shelf'
import { diagnose, vitals } from './doctor'
import { Finder, RUNS } from './finder'
import { limits, mayHelp, pickAi, type LimitLog } from './limits'
import { Rules } from './rules'
import { searcher, searchWeb } from './search'
import { sayRule, type Rule } from '../shared/rules'
import { tryPage } from './tryout'
import { Workshop } from './workshop'
import { Alerts, alertsSchema, type PcAlert } from './alerts'
import { Assistant } from './assistant'
import { clearData, makeBackup, readBackup, restoreBackup } from './backup'
import { applyChange } from './changes'
import { patience, checkAi } from './chat'
import { DataStore } from './data'
import { AppError, spokenError } from './errors'
import { Exchange, MAX_FILE, type Outgoing } from './exchange'
import { iconPath, personalityPath, readPersonality, registerScheme, serveFiles, ffmpegPath } from './files'
import { Focus } from './focus'
import { greeting } from './greeting'
import { HudSource } from './hud'
import { spokenDuration } from './instant'
import { KeyStore } from './keys'
import { listeners, speechHints, transcribe } from './listen'
import { ScreenTime } from './screentime'
import { spoken } from '../shared/usage'
import { MAX_THEMES } from '../shared/theme'
import { newId } from './data'
import { Clips } from './clips'
import { Guard, guardLine, programs, running } from './programs'
import { closeProcess } from './tools/close_app'
import { isWindows } from './os'
import { keepRunning } from './log'
import { Phone } from './phone'
import { Remote } from './remote'
import { Desk, MAX_CHARS, MAX_IMAGES, MAX_PAGES } from '../shared/document'
import { LANG_CODES, langName, type Lang } from '../shared/languages'
import { scaleOf } from '../shared/scale'
import type { LiveName } from '../shared/live'
import type { OwnTheme } from '../shared/theme'
import type { Limit } from '../shared/usage'
import { lengthText, MAX_QUIET, QUIET_CHOICES } from '../shared/quiet'
import { readYear } from '../shared/year'
import { away, tailscaleApp } from './tailscale'
import { plan } from './places'
import { startReminders } from './reminders'
import { mouse, ScreenCamera, filmed } from './camera'
import { ScreenVideo } from './video'
import { ACCENTS, IphoneWindow } from './iphone-window'
import { Mirror } from './mirror'
import { PostBox } from './post'
import { webLink } from '../shared/mirror'
import { Eye, Lookout, LOOKOUT_MS, LOOKOUT_SLOW_MS } from './eye'
import { capture, captureForPhone, inFront } from './screen'
import { checkVoiceId, checkVoiceKey } from './speak'
import { JsonFile } from './store'
import { health } from './services'
import { OwnVoice, UKRAINIAN_FILES } from './voice'
import { voiceFor } from '../shared/ownvoice'
import { ToolBox } from './toolbox'
import { allTools } from './tools'
import { battery } from './tools/system_status'
import { findNames, knownNames } from './tools/open_app'
import { Updates } from './updates'
import { askDocument, interpret, look, inspect } from './vision'
import { createWindow, isMini, isOwnPage, secureSession, setMini } from './window'

if (app.isPackaged) delete process.env.JARVIS_TEST_API_URL
else if (process.env.JARVIS_TEST_USER_DATA) app.setPath('userData', process.env.JARVIS_TEST_USER_DATA)

registerScheme()
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(() => {
  const report = keepRunning(join(app.getPath('userData'), 'log.txt'))
  try { start() } catch (error) {
    // Without this he would run invisibly after a failed start.
    report(error)
    dialog.showErrorBox('JARVIS could not start', `${(error as Error).message}\n\nDetails are in ${join(app.getPath('userData'), 'log.txt')}`)
    app.exit(1)
  }
})

function start(): void {
  // Only the installed app: a test run would otherwise put a wrong entry into the Start menu.
  if (app.isPackaged) app.setAppUserModelId('com.jarvis.assistant')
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
  let quiet: Focus | null = null
  /** During a quiet time he counts as muted, without touching what the user has saved. */
  const settings = (): Settings => quiet?.running ? { ...settingsFile.get(), muted: true } : settingsFile.get()
  /** The same, with the AI that answers now. It is another one while the chosen one has reached its limit. */
  const working = (): Settings => { const s = settings(); return { ...s, ai: pickAi(s.ai, s.spare, (ai) => keys.has(ai)) } }
  const limitFile = new JsonFile<LimitLog>(join(dir, 'limits.json'), { day: '', used: {} })
  limits.keep(limitFile.get(), (log) => limitFile.set(log))
  patience.spare = () => { const { ai, spare } = settings(); return mayHelp(ai, spare, (other) => keys.has(other)) }
  const updatedFrom = previousVersion(dir)
  const keys = new KeyStore()
  const data = new DataStore(dir)

  let quitting = false
  let greeted = false
  let shortcutError: string | null = null
  const win = createWindow()
  const emit = (event: AppEvent) => { if (!win.isDestroyed()) win.webContents.send('event', event) }
  const show = () => { if (isMini()) void mini(false); win.show(); if (win.isMinimized()) win.restore(); win.focus() }
  const mini = async (on: boolean) => {
    await setMini(win, on)
    emit({ type: 'mini', on: isMini() })
  }
  JsonFile.onTrouble = (saved) => emit({ type: 'notice', message: saved ? 'Everything is saved again.' : `I can't save to the disk at the moment, ${settings().address}. It may be full or locked. I'll keep trying, so please don't quit yet.` })

  // The engine lies outside the archive, because it starts threads of its own from there.
  const own = new OwnVoice({
    dir: join(dir, 'voice'),
    start: (threads) => utilityProcess.fork(join(import.meta.dirname, 'voice.js'), [join(dir, 'voice'), join(import.meta.dirname, 'voice-engine').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked'), String(threads)], { serviceName: 'JARVIS voice' }),
    changed: (status) => { emit({ type: 'own-voice', status }); if (status.state !== 'loading') void hud.tick(false) }
  })

  const ukrainian = new OwnVoice({
    dir: join(dir, 'voice-uk'), files: UKRAINIAN_FILES,
    start: (threads) => utilityProcess.fork(join(import.meta.dirname, 'voice.js'), [join(dir, 'voice-uk'), join(import.meta.dirname, 'voice-engine').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked'), String(threads), 'uk'], { serviceName: 'JARVIS voice, Ukrainian' }),
    changed: (status) => { emit({ type: 'own-voice', status, ukrainian: true }); if (status.state !== 'loading') void hud.tick(false) }
  })
  const currentVoice = () => (settings().language === 'uk' ? ukrainian : own)

  const focus = new Focus((minutes, held, finished) => {
    data.focusLog.update((all) => [...all, { at: Date.now(), minutes }].slice(-400))
    if (!finished && !held.length) return
    if (quiet?.running) { for (const line of held) quiet.hold(line); return }
    const opening = finished ? `Your focus session is over, ${settings().address}. That was ${spokenDuration(minutes * 60)}.` : ''
    if (finished) emit({ type: 'alert' })
    if (finished) notify('Focus session finished', `${minutes} minutes. Time for a break.`)
    // A tool may have ended the session, so its own answer goes first.
    setTimeout(() => void assistant.say(`${opening} ${held.length ? `While you were busy: ${held.join(' ')}` : 'Nothing came up in the meantime.'}`.trim()), finished ? 0 : 1500)
  })
  const setFocus = (minutes: number | null): string => {
    if (minutes === null) return focus.stop() ? 'Focus is over.' : 'No focus session is running.'
    const length = minutes || settings().focusMinutes
    focus.start(length)
    void hud.tick(false)
    return `Focus starts now, for ${spokenDuration(length * 60)}. I'll keep everything else for later.`
  }
  const state = new JsonFile<{ briefed?: string; weekly?: string; /** The welcome tour was shown. */ toured?: boolean; quiet?: { from: number; until: number } }>(join(dir, 'state.json'), {})
  quiet = new Focus((_minutes, held, finished) => {
    state.set({ ...state.get(), quiet: undefined })
    emit({ type: 'settings', settings: settings() })
    refreshTray()
    void hud.tick(false)
    if (!finished && !held.length) return
    // The interface has to hear first that he may speak again.
    setTimeout(() => void assistant.say(`${finished ? `Quiet mode is over, ${settings().address}. ` : ''}${held.length ? `While it was quiet: ${held.slice(0, 12).join(' ')}${held.length > 12 ? ` And ${held.length - 12} more.` : ''}` : 'You missed nothing.'}`), finished ? 300 : 1500)
  })
  /** Only for someone who has never talked to him. */
  let tour = state.get().toured === undefined && !state.get().briefed && !data.conversation.get().length
  // Someone new without a voice key starts with the voice that needs none.
  if (tour && settings().voice === 'fish' && !keys.has('fish') && !keys.has('elevenlabs')) settingsFile.set({ ...settingsFile.get(), voice: 'jarvis' })
  const quietUntil = () => new Date(quiet!.running!.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const quietChanged = () => { emit({ type: 'settings', settings: settings() }); refreshTray(); void hud.tick(false) }
  const setQuiet = (minutes: number | null): string => {
    if (minutes === null) return quiet!.stop() ? 'Quiet mode is over.' : 'Quiet mode is not on.'
    if (!minutes) { show(); emit({ type: 'ask-quiet' }); return 'For how long? You can choose it on the screen.' }
    quiet!.stop()
    quiet!.start(minutes)
    state.set({ ...state.get(), quiet: quiet!.running! })
    quietChanged()
    return `Quiet mode is on until ${quietUntil()}. I'll tell you afterwards what you missed.`
  }
  /** `must` is for what the user has to know at once, such as someone using this computer. */
  const say = (text: string) => tr(text, settings().language)
  const notify = (title: string, body: string, open: () => void = show, must = false) => {
    if (!Notification.isSupported() || (quiet!.running && !must)) return
    const note = new Notification({ title: say(title), body: say(body), silent: !!quiet!.running })
    note.on('click', open)
    note.show()
  }
  /** Says something the user did not ask for just now, or keeps it until they have finished focusing. */
  const announce = (line: string) => { if (!quiet!.hold(line) && !focus.hold(line)) void assistant.say(line) }

  /** Tells the user at the computer something they must not miss. */
  const tellHere = (message: string, wait = 0) => { emit({ type: 'notice', message }); if (!inFront(win)) setTimeout(() => notify('JARVIS', message, show, true), wait) }

  // --- Watching the screen ---
  let shownAt = 0
  const eye = new Eye(new ScreenCamera(), (now) => {
    // JARVIS himself is not in his own way. The phone sees everything, because it may be steering him.
    if (!win.isDestroyed()) win.setContentProtection(now.jarvis && !now.phone)
    if (!now.until) lookout.stop()
    emit({ type: 'watching', state: now })
    refreshTray()
  }, (frame) => {
    if (win.isDestroyed() || !win.isVisible() || win.isMinimized() || frame.at - shownAt < 450) return
    shownAt = frame.at
    emit({ type: 'watched', jpeg: frame.jpeg })
  })
  const veiled = () => eye.state.jarvis && !eye.state.phone
  /** Asks the chosen AI about the screen as it is now and as it was just before. */
  const lookNow = async (question: string, signal: AbortSignal): Promise<string> => {
    const { ai, key } = aiKey()
    const earlier = eye.earlier()
    const picture = await capture(win, veiled)
    signal.throwIfAborted()
    return look(ai, key, picture, question, signal, earlier)
  }
  patience.tell = (service, seconds) => emit({ type: 'notice', message: `${service} needs a short break. I'll go on by myself in ${seconds} seconds.` })
  const lookout = new Lookout({
    seq: () => eye.latest?.seq ?? 0, ask: lookNow, every: () => ['groq', 'openrouter'].includes(settings().ai) ? LOOKOUT_SLOW_MS : LOOKOUT_MS,
    done: (line) => { eye.watch(null); emit({ type: 'alert' }); notify('JARVIS', line); announce(line) }
  })
  const watchScreen = (on: boolean, until?: string): string => {
    if (!on) return eye.unwatch() ? 'I have stopped watching.' : 'I am not watching the screen.'
    if (!settings().screen) throw new Error('Watching the screen is switched off. The user can allow it in Settings, under General: "May look at the screen".')
    if (until) aiKey()
    const first = eye.watch(until)
    if (until) lookout.start(until)
    if (first && !inFront(win)) notify('JARVIS', 'I am watching your screen live.', show, true)
    return until ? 'I am watching. I will tell you as soon as I see it.' : 'I am watching your screen live. Ask me about anything on it.'
  }

  /** Brings the window forward without taking the keyboard from another program. */
  const showMap = (story: MapStory | null) => {
    if (story) {
      if (isMini()) void mini(false)
      if (!win.isVisible() || win.isMinimized()) win.showInactive()
      win.moveTop()
    }
    emit({ type: 'map', story })
  }
  const showScale = (ids: string[]) => {
    if (isMini()) void mini(false)
    if (!win.isVisible() || win.isMinimized()) win.showInactive()
    win.moveTop()
    emit({ type: 'scale', ids })
  }
  const screenTime = new ScreenTime(dir, () => settings().screenLimits, ({ app: name, minutes }) => {
    const what = name === '*' ? 'the computer' : name
    const line = `You have used ${what} for ${spoken(minutes * 60)} today, ${settings().address}. That is the limit you set.`
    if (!quiet!.running) emit({ type: 'notice', message: line })
    notify('Screen time', line)
    announce(line)
  })
  const findPlace = async (name: string): Promise<string | null> => {
    const place = name || settings().city
    if (!place) { showMap({ title: '', stops: [], connect: false }); return null }
    const year = readYear(name)
    if (year !== null) { showMap({ title: '', stops: [], connect: false, year }); return null }
    const scale = name && scaleOf(name)
    if (scale) { showScale([scale.id]); return null }
    try {
      const { story } = await plan(name ? '' : 'Your city', [{ place }], false)
      showMap(story)
      return story.stops.length ? null : `The map does not know ${place}.`
    } catch { return 'The place search is not answering. Is this computer online?' }
  }

  // --- the open document and the interpreter ---
  const desk = new Desk()
  let interpreting: [Lang, Lang] | null = null
  const changed = () => { data.revision++; void hud.tick(false) }
  const aiKey = () => {
    const { ai } = working()
    const key = keys.get(ai)
    if (!key) throw new AppError('missing-key', SERVICE_NAMES[ai], `the ${SERVICE_NAMES[ai]} key is`)
    return { ai, key }
  }
  const setInterpreter = (pair: [Lang, Lang] | null): void => { interpreting = pair; if (pair) update({ languages: pair }); changed() }

  const folders = () => (['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music'] as const).flatMap((name) => { try { return [app.getPath(name)] } catch { return [] } })
  const finder = new Finder(() => !app.isPackaged && process.env.JARVIS_TEST_USER_DATA ? [join(dir, 'files')] : folders())
  const power = async () => { const b = await battery(); return typeof b === 'object' && b.percent > 0 ? b : null }
  const examine = async () => diagnose(await vitals(await hud.health(), powerMonitor.isOnBatteryPower() ? (await power())?.percent ?? null : null))
  /** Into the Recycle Bin, so that it can still be brought back. */
  const deleteProject = async (project: string): Promise<string | null> => {
    if (agents.list().some((a) => a.status === 'working' && a.folder === project)) return 'The agent is still working on that project.'
    const folder = workshop.place(project, false)
    if (!folder) return 'That project is no longer in its folder.'
    try { await shell.trashItem(folder) } catch { return 'Windows could not move it to the Recycle Bin. A file in it may still be open.' }
    data.revision++
    void hud.tick(false)
    return null
  }
  const undoProject = (project: string): string | null => {
    if (agents.list().some((a) => a.status === 'working' && a.folder === project)) return 'The agent is still working on that project.'
    try {
      workshop.undo(project)
      const page = workshop.place(project, true), folder = workshop.place(project, false)
      if (page && folder) void tryPage(page, folder, new AbortController().signal, true).then(({ pictures }) => { if (pictures[0]) { workshop.setCover(project, pictures[0]); data.revision++; void hud.tick(false) } })
      return null
    } catch (error) { return (error as Error).message }
  }
  const tryApp = async (id: string): Promise<string> => { const app = appOf(id)!; if (!app.actions.includes('read')) return `Try it: “${app.example}”.`; try { return (await connections.run(id, 'read', { text: '', signal: AbortSignal.timeout(20_000) })).said } catch (error) { return `${(error as Error).message}.` } }
  const toPhone = async (id: string): Promise<string> => {
    const path = finder.path(id)
    if (!path || !existsSync(path)) return 'That file is no longer there.'
    try { const [file] = await exchange.offer([path]); emit({ type: 'phone' }); return `${file!.name} will go to your iPhone as soon as JARVIS is open there.` } catch (error) { return (error as Error).message }
  }
  const openView = (view: 'files' | 'doctor' | 'report' | 'projects', detail = '') => { show(); emit({ type: 'open-view', view, detail }) }
  // The tests send every request to their own computer.
  const testing = process.env.JARVIS_TEST_API_URL
  const connections = new Connections(new JsonFile<Record<string, string>>(join(dir, 'apps.json'), {}), { openExternal: (url) => shell.openExternal(url), fetch: testing ? (url, init) => fetch(`${testing}/app/${String(url).replace(/^https?:\/\//, '')}`, init) : fetch })
  const context = {
    data, openExternal: (url: string) => shell.openExternal(url),
    host: {
      focus: setFocus,
      quiet: setQuiet,
      copy: (text: string) => { clips.own(text); void clipboard.writeText(text) },
      clips: (search: string) => {
        if (!clips.on) return null
        show()
        emit({ type: 'clips', search })
        return search ? clips.find(search).length : clips.list().length
      },
      repository: () => settings().updateRepo,
      map: showMap,
      sendFile: () => sendFile(),
      agent: (id: string, task: string): string => { const more = agents.working(id); if (more && ['coding', 'team'].includes(id)) { agents.start(id, task); return 'I have told it. It builds that in as it goes on.' } const why = agents.start(id, task); return why ?? `The ${ROLES.find((r) => r.id === id)!.name} is working on it. I will tell you when it is done.` },
      iphone: (action: 'show' | 'hide' | 'text' | 'link' | 'ask', text: string) => toIphone(action, text),
      search: (query: string, signal: AbortSignal) => { const now = aiKey(), ai = searcher(now.ai, (name) => keys.has(name)), key = keys.get(ai); if (!key) throw new AppError('missing-key', SERVICE_NAMES[ai], 'for searching the web I need a Groq, Gemini, OpenAI or Claude key. It is'); return searchWeb(ai, key, query, signal) },
      findFiles: async (query: FileQuery) => { const found = await finder.find(query); openView('files', JSON.stringify(query)); return found },
      apps: connections,
      bin: { find: (name: string) => workshop.called(name), remove: (project: string) => deleteProject(project) },
      projects: () => { openView('projects'); return workshop.gallery().length },
      rules: {
        all: () => data.rules.get(),
        add: (rule: Omit<Rule, 'id'>) => data.saveRule(rule) ?? `Understood. ${sayRule(rule)}.`,
        remove: (name: string) => {
          const words = name.toLowerCase().split(/\s+/).filter(Boolean), hits = data.rules.get().filter((r) => words.length && words.every((w) => sayRule(r).toLowerCase().includes(w)))
          if (hits.length !== 1) return hits.length ? 'Several rules fit. Delete the right one in the Shortcuts tab.' : 'I found no rule like that.'
          data.rules.update((all) => all.filter((r) => r !== hits[0]))
          return `Deleted: ${sayRule(hits[0]!)}.`
        }
      },
      ...(isWindows ? { doctor: async () => { const found = await examine(); openView('doctor', JSON.stringify(found)); return found } } : {}),
      scale: showScale,
      live: (show: LiveName[]) => { showMap({ title: '', stops: [], connect: false }); emit({ type: 'live', show }) },
      themes: {
        own: () => settings().ownThemes,
        use: (theme: string) => { update({ theme }) },
        make: (made: Omit<OwnTheme, 'id'>) => {
          // The same name again means that the user wants it changed.
          const old = settings().ownThemes.find((t) => t.name.toLowerCase() === made.name.toLowerCase())
          if (!old && settings().ownThemes.length >= MAX_THEMES) throw new Error(`There are ${MAX_THEMES} own themes already. The user can delete one in Settings, under General`)
          const theme = { ...made, id: old?.id ?? `my-${newId().replace(/[^a-z0-9]/g, '')}` }
          update({ ownThemes: [...settings().ownThemes.filter((t) => t.id !== theme.id), theme], theme: theme.id })
        }
      },
      ...(isWindows ? { screenTime: { on: () => settings().screenTime, log: () => screenTime.usage, limits: () => settings().screenLimits, setLimits: (screenLimits: Limit[]) => { update({ screenLimits }) } } } : {}),
      document: async (question: string, signal: AbortSignal) => {
        if (!desk.doc) throw new Error('No document is open. The user can open one in the Documents tab, or drop a file on the window.')
        const { ai, key } = aiKey()
        try { return { document: desk.doc.name, answer: await askDocument(ai, key, desk.doc, question, signal) } } catch (error) { throw error instanceof AppError ? new Error(spokenError(error, settings().address).message) : error }
      },
      watch: watchScreen,
      see: async (question: string, signal: AbortSignal) => {
        const { ai } = working(), { screen } = settings()
        const key = keys.get(ai)
        if (!screen || !key) throw new Error('The user has not allowed this in Settings.')
        if (eye.watch()) tellHere(`I'm watching your screen live. ${SERVICE_NAMES[ai]} sees it only when you ask about it.`, 800)
        try { return await lookNow(question, signal) } catch (error) { throw error instanceof AppError ? new Error(spokenError(error, settings().address).message) : error }
      }
    }
  }
  const tools = new ToolBox(allTools, context, (name) => toolOn(settings(), name))
  const assistant = new Assistant({ apps: () => connections.list(), data, keys, tools, settings: working, own, ukrainian, personality: readPersonality, emit, line: (what) => hud.line(what),
    paper: {
      name: () => desk.doc?.name ?? null,
      take: () => { const doc = desk.take(); return doc && ((question, signal) => { const { ai, key } = aiKey(); return askDocument(ai, key, doc, question, signal) }) }
    },
    interpreter: {
      pair: () => interpreting,
      start: (pair) => { const now = pair ?? settings().languages; setInterpreter(now); return `I am interpreting between ${langName(now[0])} and ${langName(now[1])}. Say "stop interpreting" when you are finished.` },
      stop: () => { setInterpreter(null); return `The interpreter is off, ${settings().address}.` },
      translate: (text, signal) => { const { ai, key } = aiKey(); return interpret(ai, key, text, interpreting!, signal) }
    },
    map: (open) => { if (open) void findPlace(''); else showMap(null); return open ? 'Here is the map.' : 'The map is closed.' }, names: () => toolOn(settings(), 'open_app') ? knownNames() : [],
    agentAnswer: () => { const last = data.agentRuns.get().findLast((r) => r.ok); return last ? aloud(last.result) : null } })
  void findNames()
  const alerts = new Alerts(new JsonFile<PcAlert[]>(join(dir, 'alerts.json'), [], (raw) => alertsSchema.parse(raw)))
  const workshop = new Workshop(!app.isPackaged && process.env.JARVIS_TEST_USER_DATA ? join(dir, 'projects') : join(app.getPath('documents'), 'JARVIS Projects'))
  const agents: Agents = new Agents({
    workshop, tryPage,
    look: (jpeg, question, signal) => { const { ai } = working(); return inspect(ai, keys.get(ai)!, jpeg, question, signal) },
    data, keys, settings: working, tools: allTools, context,
    finished: (agent) => { alerts.add(agent.status === 'done' ? `The ${agent.name} has finished` : `The ${agent.name} could not finish`, agent.task.slice(0, 200)); if (agent.status === 'done') { const plain = `The ${agent.name} has finished, ${settings().address}. The result is in the Agents tab.`; if (!quiet!.hold(plain) && !focus.hold(plain)) void assistant.say(`The ${agent.name} has finished, ${settings().address}. Would you like me to say what it answered?`, { plain, text: aloud(agent.result) }) } else announce(`The ${agent.name} could not finish, ${settings().address}. The reason is in the Agents tab.`) }
  })
  let readyVersion = ''
  const updates = new Updates(settings, (event) => {
    if (event.type === 'update' && event.update.state === 'ready' && event.update.next !== readyVersion) { readyVersion = event.update.next; alerts.add('An update is ready on your computer', `JARVIS ${readyVersion} installs when he is quit there.`) }
    emit(event)
  })
  startReminders(data, {
    notify, address: () => settings().address,
    announce: (line, reminder) => {
      if (quiet!.hold(line)) return
      // A timer was set to be heard, so it rings during focus too.
      if (reminder.kind === 'reminder' && focus.hold(line)) return
      emit({ type: 'alert' })
      if (reminder.kind === 'reminder') emit({ type: 'notice', message: reminder.text, snooze: reminder.text })
      void assistant.say(line)
    },
    run: (workflow) => {
      if (assistant.busy || focus.running || quiet!.running) return false
      void assistant.text(`Run ${workflow.name}`, false, workflow)
      return true
    }
  })

  const hud = new HudSource({ apps: () => connections, projects: () => workshop.gallery(), standIn: () => { const now = working().ai; return now === settings().ai ? null : SERVICE_NAMES[now] }, ownVoice: () => currentVoice().installed, data, keys, settings, tools, assistant, agents, updates, focus, quiet, document: () => desk.doc && { name: desk.doc.name, pages: desk.doc.pages.length, scanned: desk.doc.images.length }, interpreting: () => interpreting, usage: () => isWindows ? screenTime.usage : null, visible: () => !win.isDestroyed() && win.isVisible() && !win.isMinimized(), emit })

  const received = join(app.getPath('downloads'), 'JARVIS')
  const exchange = new Exchange({
    folder: received, temp: join(app.getPath('temp'), 'jarvis-files'),
    waiting: new JsonFile<Outgoing[]>(join(dir, 'outbox.json'), [], (raw) => z.array(z.object({ id: z.string(), name: z.string(), size: z.number(), path: z.string() })).parse(raw)),
    received: (name, path) => {
      emit({ type: 'notice', message: `${name} has arrived from your iPhone. It is in Downloads, in the folder JARVIS.` })
      notify('From your iPhone', name, () => shell.showItemInFolder(path))
      quiet!.hold(`${name} arrived from your iPhone.`)
    },
    taken: (name) => { emit({ type: 'notice', message: `${name} is on your iPhone.` }); emit({ type: 'phone' }) }
  })
  /** Opens the window for picking files, and goes on at once. */
  const sendFile = (): string => {
    if (!phone.status().on) return 'No iPhone is paired yet. You can do that in Settings, under iPhone.'
    show()
    void dialog.showOpenDialog(win, { title: say(`Send to your iPhone (up to ${MAX_FILE / 1024 / 1024} MB each)`), properties: ['openFile', 'multiSelections'] }).then(async ({ filePaths }) => {
      if (!filePaths.length) return
      const files = await exchange.offer(filePaths)
      emit({ type: 'notice', message: `${files.length === 1 ? files[0]!.name : `${files.length} files`} will go to your iPhone as soon as JARVIS is open there.` })
      emit({ type: 'phone' })
    }).catch((error: Error) => emit({ type: 'notice', message: error.message }))
    return 'Pick the files, and I will send them to your iPhone.'
  }

  const post = new PostBox(() => mirror.news())
  /** The iPhone's screen in its own window. It comes only after the user has started it on the iPhone. */
  const mirror: Mirror = new Mirror({ part: (part) => iphone.part(part), live: (on) => { iphone.setLive(on); if (on) { iphone.show(true); emit({ type: 'notice', message: 'Your iPhone\'s screen is here.' }) } } })
  const iphone: IphoneWindow = new IphoneWindow({
    texts: () => ({
      title: say('Your iPhone'), wait: say('Waiting for your iPhone'), over: say('Your iPhone has stopped sharing its screen.'),
      how: [say('Open JARVIS on your iPhone.'), say('In PC, tap “Show this iPhone on the PC”.'), say('Tap Start Broadcast.')],
      field: say('Text, link or command'), send: say('Send'), ask: say('Do it there'), top: say('Keep on top')
    }),
    theme: () => { const s = settings(), own = s.ownThemes.find((t) => t.id === s.theme); return { '--a': own?.a ?? ACCENTS[s.theme] ?? '#4fe3ff', ...(own ? { '--bg': own.bg } : {}) } },
    ready: () => mirror.again(), closed: () => mirror.stop(),
    post: (kind, text) => say(toIphone(kind === 'ask' ? 'ask' : webLink(text) ? 'link' : 'text', text))
  })
  const toIphone = (action: 'show' | 'hide' | 'text' | 'link' | 'ask', text: string): string => {
    if (action === 'hide') { if (!iphone.open) return 'The iPhone window is not open.'; iphone.close(); return 'The iPhone window is closed.' }
    if (!phone.status().on) return 'No iPhone is paired yet. You can do that in Settings, under iPhone.'
    if (action === 'show') { iphone.show(); if (mirror.on) return 'Here is your iPhone.'; post.add('show', ''); return 'Open JARVIS on your iPhone and tap Start Broadcast there.' }
    post.add(action, text)
    return action === 'text' ? 'The text goes to your iPhone as soon as JARVIS is open there.' : action === 'link' ? 'The page opens on your iPhone as soon as JARVIS is open there.' : 'JARVIS on your iPhone does it as soon as he is open there.'
  }

  const remote = new Remote(() => {
    const message = 'Your iPhone is steering this computer now.'
    emit({ type: 'notice', message })
    if (!win.isVisible() || win.isMinimized() || !win.isFocused()) notify('JARVIS', message, show, true)
  })
  const phoneFile = new JsonFile<{ key?: string }>(join(dir, 'phone.json'), {})
  let phoneTalk = new AbortController()
  const shelf = new Shelf({
    enabled: (tool) => toolOn(settings(), tool),
    all: () => ({ projects: workshop.gallery(), agents: agents.list(), rules: data.rules.get(), apps: connections.list(), limits: limits.rows(), focus: data.focusLog.get(), usage: settings().screenTime ? screenTime.usage : null }),
    cover: (name) => workshop.coverOf(name), folder: (name) => workshop.place(name, false), page: (name) => workshop.place(name, true), undo: (name) => undoProject(name), remove: deleteProject,
    build: (agent, task) => context.host.agent(agent, task),
    files: (query) => finder.find(query), file: (id) => toPhone(id),
    saveRule: (rule) => data.saveRule(rule), deleteRule: (id) => data.rules.update((all) => all.filter((r) => r.id !== id)), doctor: examine,
    connect: (id, fields) => connections.connect(id, fields), disconnect: (id) => connections.disconnect(id), tryApp
  })
  const phone = new Phone({
    desk: shelf, phoneHost: { ...context.host, phone: true, findFiles: (query) => finder.find(query), ...(isWindows ? { doctor: examine } : {}) },
    speak: async (line) => {
      const voice = line === null ? currentVoice() : voiceFor(line, 'en') === 'uk' ? ukrainian : own
      if (!voice.installed) throw new Error('The JARVIS voice is not on the computer yet. Download it there in Settings, under AI and voice.')
      if (line !== null) return voice.speak(line, settings().ownVoice, AbortSignal.any([phoneTalk.signal, AbortSignal.timeout(20_000)]))
      phoneTalk.abort()
      phoneTalk = new AbortController()
      voice.warm()
      return null
    },
    data, tools: allTools, context, settings, version: app.getVersion(), enabled: (name) => toolOn(settings(), name), files: exchange, alerts, remote,
    mirror, post,
    // A test version must not get in the way of the installed one.
    ...(!app.isPackaged && process.env.JARVIS_TEST_PORT ? { port: Number(process.env.JARVIS_TEST_PORT) } : {}),
    video: new ScreenVideo(ffmpegPath(), filmed),
    live: {
      alive: () => eye.alive(), open: (light, pictures) => { const first = !eye.state.phone; eye.show(light, pictures); if (first) tellHere('Your iPhone is showing this screen live now.') },
      next: (after, wait) => eye.next(after, wait), tune: (level) => eye.tune(level), close: () => eye.hide(), mouse,
      watch: () => { const earlier = eye.earlier(); if (eye.watch()) tellHere('JARVIS on your iPhone is watching this screen live.', 800); return earlier }
    },
    screen: async (quietly) => {
      if (!settings().screen) throw new Error('Looking at the screen is switched off. On the computer, open JARVIS, then Settings, General, and switch on "May look at the screen".')
      if (quietly) return capture(win, veiled)
      return captureForPhone(win, (message, outside) => { emit({ type: 'notice', message }); if (outside) notify('JARVIS', message, show, true) }, (w) => capture(w, veiled))
    },
    secret: {
      load: () => { try { const { key } = phoneFile.get(); return key ? safeStorage.decryptString(Buffer.from(key, 'base64')) : null } catch { return null } },
      save: (key) => {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Encrypted storage is not available on this computer, so a phone cannot be paired.')
        phoneFile.set({ key: safeStorage.encryptString(key).toString('base64') })
      }
    },
    changed: () => void hud.tick(false),
    connected: () => { emit({ type: 'phone' }); emit({ type: 'notice', message: 'Your iPhone is connected.' }) }
  })
  const clipsFile = new JsonFile<{ sealed?: string }>(join(dir, 'clips.json'), {})
  const clips = new Clips({
    text: () => clipboard.readText(),
    // Password managers mark what must not be kept. Windows and macOS each have their own words for it.
    hidden: async () => (await Promise.all(['ExcludeClipboardContentFromMonitorProcessing', 'Clipboard Viewer Ignore', 'org.nspasteboard.ConcealedType'].map((f) => clipboard.has(`electron application/osclipboard;format="${f}"`)))).some(Boolean)
  }, {
    load: () => { try { const { sealed } = clipsFile.get(); return sealed ? z.array(z.object({ id: z.string(), text: z.string(), at: z.number() })).parse(JSON.parse(safeStorage.decryptString(Buffer.from(sealed, 'base64')))) : [] } catch { return [] } },
    save: (all) => clipsFile.set(all.length && safeStorage.isEncryptionAvailable() ? { sealed: safeStorage.encryptString(JSON.stringify(all)).toString('base64') } : {})
  }, () => emit({ type: 'clips-changed' }), newId)
  clips.set(settings().clips)
  const guard = new Guard()
  setInterval(() => void (async () => {
    if (!settings().guard || !isWindows) return
    const ram = Math.round(100 * (1 - freemem() / totalmem()))
    if (!guard.look(ram) || quiet!.running) return
    const line = guardLine(ram, await programs())
    emit({ type: 'notice', message: line, action: 'programs' })
    if (!win.isVisible() || win.isMinimized() || !win.isFocused()) notify('Your computer is short of memory', line, () => { show(); emit({ type: 'notice', message: line, action: 'programs' }) })
  })().catch((error: Error) => console.error('[guard]', error.message)), 60_000)
  // Once a minute, and only while a phone may ask for it.
  setInterval(() => void (async () => {
    if (!phone.status().on) return
    let power: number | null = null
    if (powerMonitor.isOnBatteryPower()) { const b = await battery(); if (typeof b === 'object' && !b.plugged_in && b.percent > 0) power = b.percent }
    alerts.look({ ...(await hud.health()), battery: power })
  })().catch((error: Error) => console.error('[alerts]', error.message)), 60_000)
  const rules = new Rules({
    rules: () => data.rules.get(), running, battery: power,
    act: (rule) => {
      console.log('[rule]', rule.when.kind, rule.then.kind)
      if (rule.then.kind === 'phone') { alerts.add(rule.then.text, sayRule(rule)); if (!phone.status().on) announce(rule.then.text) }
      else if (rule.then.kind === 'say') { notify('JARVIS', rule.then.text); announce(rule.then.text) }
      // Like a shortcut that runs at its time: whatever needs a yes still asks for it.
      else void assistant.text(rule.then.text, false, { id: rule.id, name: sayRule(rule), steps: [rule.then.text] })
    }
  })
  setInterval(() => void rules.look().catch((error: Error) => console.error('[rules]', error.message)), 15_000)
  /** Once a week, on Sunday evening. */
  setInterval(() => {
    const now = new Date(), key = now.toDateString()
    if (now.getDay() !== 0 || now.getHours() < 18 || state.get().weekly === key || quiet!.running || focus.running) return
    state.set({ ...state.get(), weekly: key })
    emit({ type: 'notice', message: 'Your weekly report is ready.', action: 'report' })
    if (!inFront(win)) notify('Your weekly report is ready', 'Screen time, tasks, habits and focus.', () => openView('report'))
  }, 60_000)
  if (settings().phone) void phone.start().then(({ error }) => { if (error) console.error('[phone]', error) })

  screenTime.set(settings().screenTime)

  // --- shortcut, login item, tray ---
  const bindShortcut = (accelerator: string): boolean => {
    try { return globalShortcut.register(accelerator, () => emit({ type: 'push-to-talk' })) } catch { return false }
  }
  if (!bindShortcut(settings().shortcut)) shortcutError = `The shortcut ${settings().shortcut} is already used by another program.`

  const update = (patch: Partial<Settings>): string | null => {
    const before = settingsFile.get()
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
    if (!next.remote) remote.stop()
    if (!next.screen) eye.stop()
    screenTime.set(next.screenTime)
    if (before.clips && !next.clips) clips.clear()
    clips.set(next.clips)
    settingsFile.set(next)
    refreshTray()
    if (next.updateRepo !== before.updateRepo) { updates.applySource(); if (next.updateRepo) void updates.check('user') }
    emit({ type: 'settings', settings: settings() })
    void hud.tick(false)
    return error
  }

  const tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: process.platform === 'darwin' ? 18 : 32 }))
  tray.setToolTip('JARVIS')
  tray.on('click', show)
  const announceFocus = () => { const line = setFocus(focus.running ? null : 0); emit({ type: 'notice', message: line }); void hud.tick(false) }
  const refreshTray = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: say('Show'), click: show },
    { label: say('Small orb'), click: () => { win.show(); void mini(!isMini()) } },
    { label: say('Focus session'), click: () => { announceFocus() } },
    quiet!.running ? { label: say(`End quiet mode (until ${quietUntil()})`), click: () => { setQuiet(null) } } : { label: say('Quiet mode'), submenu: QUIET_CHOICES.map((m) => ({ label: say(lengthText(m)), click: () => { setQuiet(m) } })) },
    { label: say('Mute'), type: 'checkbox', checked: settingsFile.get().muted, enabled: !quiet!.running, click: (item) => { update({ muted: item.checked }) } },
    ...(eye.state.jarvis || eye.state.phone ? [{ label: say('Stop the live screen'), click: () => eye.stop() }] : []),
    { label: say('Show my iPhone'), enabled: settings().phone, click: () => { emit({ type: 'notice', message: toIphone('show', '') }) } },
    { label: say('Pair iPhone'), click: () => { show(); emit({ type: 'open-settings', section: 'phone' }) } },
    { label: say('Settings'), click: () => { show(); emit({ type: 'open-settings' }) } },
    { type: 'separator' },
    { label: say('Quit'), click: () => app.quit() }
  ]))
  refreshTray()
  const before = state.get().quiet
  if (before && before.until > Date.now()) { quiet.resume(before.from, before.until); quietChanged() } else if (before) state.set({ ...state.get(), quiet: undefined })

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
  app.on('before-quit', () => { quitting = true; own.stop(); ukrainian.stop(); remote.stop(); eye.stop(); screenTime.stop(); JsonFile.flush() })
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

  handle('init', nothing, (): InitData => ({ settings: settings(), keys: keys.status(), platform: process.platform, packaged: app.isPackaged, shortcutError, update: updates.status, listener: listener(), own: own.status(), ukrainian: ukrainian.status(), tour }))
  /** Once a day, when the user is first here. Never at night. */
  const dailyBriefing = async (opening = ''): Promise<boolean> => {
    const today = new Date().toDateString()
    if (!settings().dailyBriefing || settings().muted || focus.running || new Date().getHours() < 5 || state.get().briefed === today) return false
    state.set({ ...state.get(), briefed: today })
    await assistant.say(await hud.line('briefing', opening))
    return true
  }
  powerMonitor.on('lock-screen', () => eye.stop())
  powerMonitor.on('unlock-screen', () => { if (greeted) setTimeout(() => void dailyBriefing(), 2500) })
  on('ready', nothing, async () => {
    if (greeted) { emit({ type: 'mini', on: isMini() }); emit({ type: 'watching', state: eye.state }); return }
    greeted = true
    void hud.tick()
    if (tour) return
    const first = !data.conversation.get().length
    if (first) state.set({ ...state.get(), briefed: new Date().toDateString() })
    const hello = greeting(settings().address)
    void dailyBriefing(`${hello.split('. ')[0]!.replace(/\.$/, '')}. `).then((said) => { if (!said) void assistant.say(hello) })
    if (updatedFrom !== null) emit({ type: 'notice', message: `JARVIS is now version ${app.getVersion()}. Your keys, settings and memory are as you left them.` })
    if (fromInstaller(process.argv)) void updates.check('installer')
  })
  handle('settings:update', settingsSchema.partial().strict(), (patch) => {
    // Unmuting him by hand means that the quiet time is over too.
    if (patch.muted === false) quiet!.stop()
    const error = update(patch)
    return { settings: settings(), error }
  })
  const keysChanged = () => { health.clear(); const status = keys.status(); void hud.tick(false); emit({ type: 'keys', keys: status }); return status }
  handle('keys:save', keysSchema, (input) => { keys.save(input); return keysChanged() })
  handle('keys:remove', z.array(keyNameSchema).max(KEY_NAMES.length), (names) => { keys.remove(names); return keysChanged() })
  handle('listener', nothing, listener)
  on('voice:download', z.boolean(), (uk) => (uk ? ukrainian : own).download())
  on('voice:try', nothing, () => assistant.say(settings().language === 'uk' ? 'Ось так я звучу. Сподіваюся, вам подобається.' : `This is how I sound, ${settings().address}. I hope it suits you.`))
  handle('keys:test', z.array(keyNameSchema).max(KEY_NAMES.length), (names): Promise<KeyTest[]> => Promise.all(names.map(async (name): Promise<KeyTest> => {
    const key = keys.get(name)
    if (!key) return { name, ok: false, message: 'Not set' }
    try { return { name, ok: true, message: await testKey(name, key) } } catch (error) { return { name, ok: false, message: spokenError(error, settings().address).message } }
  })))
  const testKey = async (name: KeyName, key: string): Promise<string> => {
    if (name === 'elevenlabsVoice' || name === 'fishModel') {
      const service: OnlineVoice = name === 'fishModel' ? 'fish' : 'elevenlabs'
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
  handle('hear', z.instanceof(ArrayBuffer).refine((b) => b.byteLength > 44 && b.byteLength < 2_000_000), async (wav) => {
    const { ai, voice, address } = settings()
    try { return { text: await transcribe(ai, voice, keys, new Uint8Array(wav), AbortSignal.timeout(40_000), speechHints(settings(), knownNames())) } } catch (error) { return { error: spokenError(error, address).message } }
  })
  on('chat:played', z.number().int().min(1), (turn) => assistant.played(turn))
  on('chat:cancel', z.number().int().min(0).max(1000), (spoken) => assistant.cancel(spoken))
  handle('microphone:request', nothing, async () => {
    if (process.platform === 'darwin') return systemPreferences.askForMediaAccess('microphone')
    return process.platform !== 'win32' || systemPreferences.getMediaAccessStatus('microphone') !== 'denied'
  })
  handle('snapshot', nothing, () => hud.snapshot())
  handle('change', changeSchema, async (change) => {
    const error = change.do === 'project.delete' ? await deleteProject(change.id) : applyChange(change, data, agents, (name, on) => {
      // Confirming is part of the safety of the other tools, so it stays.
      if (name === 'see_screen' || name === 'watch_screen') update({ screen: on })
      else if (CONTROL_TOOLS.includes(name)) update({ control: on })
      else if (name !== 'confirm_action' && allTools.some((t) => t.name === name)) update({ disabledTools: [...settings().disabledTools.filter((n) => n !== name), ...(on ? [] : [name])] })
    }, () => screenTime.clear(), undoProject)
    void hud.tick(false)
    return { snapshot: hud.snapshot(), error }
  })
  handle('document', z.object({
    name: z.string().trim().min(1).max(300), pages: z.array(z.string().max(MAX_CHARS)).min(1).max(MAX_PAGES),
    images: z.array(z.object({ page: z.number().int().min(0).max(MAX_PAGES), data: z.string().max(3_000_000).regex(/^[A-Za-z0-9+/=]+$/) })).max(MAX_IMAGES)
  }).refine((d) => d.pages.reduce((n, p) => n + p.length, 0) <= MAX_CHARS).nullable(), (doc) => { if (doc) desk.open(doc); else desk.close(); changed() })
  on('document:ask', z.string().trim().min(1).max(1000), (text) => { desk.expect(); void assistant.text(text) })
  on('interpret', z.tuple([z.enum(LANG_CODES), z.enum(LANG_CODES)]).refine(([a, b]) => a !== b).nullable(), (pair) => {
    if (pair && !keys.has(settings().ai)) { emit({ type: 'notice', message: `The interpreter needs a ${SERVICE_NAMES[settings().ai]} key.`, action: 'settings' }); return }
    setInterpreter(pair)
  })
  /** Projects without a picture get one, one after the other. */
  let painting = false
  handle('project:cover', z.string().min(1).max(60), (name) => {
    const cover = workshop.coverOf(name), page = workshop.place(name, true), folder = workshop.place(name, false)
    if (cover || !page || !folder || painting) return cover
    painting = true
    return tryPage(page, folder, new AbortController().signal, true).then(({ pictures }) => { if (pictures[0]) workshop.setCover(name, pictures[0]); return pictures[0] ?? null }).catch(() => null).finally(() => { painting = false; data.revision++ })
  })
  on('project:folder', z.object({ project: z.string().min(1).max(60), page: z.boolean() }), async ({ project, page }) => {
    const path = workshop.place(project, page)
    if (!path || await shell.openPath(path)) emit({ type: 'notice', message: 'That project is no longer in its folder.' })
  })
  handle('files:find', z.object({ words: z.string().max(100), kind: z.enum(FILE_KINDS).optional(), days: z.number().int().min(1).max(3650).optional() }), (query) => finder.find(query))
  handle('file', z.object({ action: z.enum(['open', 'show', 'phone']), id: z.string().max(60) }), async ({ action, id }): Promise<string> => {
    const path = finder.path(id)
    if (!path || !existsSync(path)) return 'That file is no longer there.'
    if (action === 'phone') {
      if (!phone.status().on) return 'No iPhone is paired yet. You can do that in Settings, under iPhone.'
      return toPhone(id)
    }
    // A program is never started from a list of search results.
    if (action === 'show' || RUNS.test(path)) { shell.showItemInFolder(path); return '' }
    return await shell.openPath(path) ? 'Windows could not open that file.' : ''
  })
  handle('doctor', nothing, () => isWindows ? examine().catch(() => []) : [])
  on('windows-settings', z.enum(['startup', 'storage', 'power', 'update']), (page) => { void shell.openExternal({ startup: 'ms-settings:startupapps', storage: 'ms-settings:storagesense', power: 'ms-settings:powersleep', update: 'ms-settings:windowsupdate' }[page]) })
  on('tell', z.enum(['briefing', 'weather', 'review', 'week']), async (what) => { assistant.cancel(0); void assistant.say(await hud.line(what)) })
  handle('map:find', z.string().trim().max(120), findPlace)
  on('focus', nothing, announceFocus)
  on('project:open', z.object({ agent: z.string().max(40), page: z.boolean() }), async ({ agent, page }) => {
    const path = workshop.place(agents.list().find((a) => a.id === agent)?.folder ?? '', page)
    if (!path || await shell.openPath(path)) emit({ type: 'notice', message: 'That project is no longer in its folder.' })
  })
  handle('programs', nothing, () => programs().catch(() => []))
  handle('program:close', z.string().min(1).max(200), (process) => closeProcess(process).catch((error: Error) => `${error.message.replace(/[.!?]*$/, '')}.`))
  handle('clips', nothing, () => clips.on ? clips.list() : null)
  handle('clip', z.object({ action: z.enum(['copy', 'delete', 'clear']), id: z.string().max(60) }), async ({ action, id }) => {
    if (action === 'clear') clips.clear()
    else if (action === 'delete') clips.remove(id)
    else { const clip = clips.list().find((c) => c.id === id); if (clip) { clips.own(clip.text); await clipboard.writeText(clip.text) } }
  })
  on('toured', z.boolean(), (done) => {
    const first = tour
    tour = false
    state.set({ ...state.get(), toured: true, briefed: state.get().briefed ?? new Date().toDateString() })
    if (done || first) void assistant.say(done ? `Everything is set, ${settings().address}. I am JARVIS, and I am at your service. Tap me and ask me anything.` : greeting(settings().address))
  })
  on('quiet', z.number().int().min(1).max(MAX_QUIET).nullable(), (minutes) => { emit({ type: 'notice', message: setQuiet(minutes) }) })
  handle('backup', z.enum(['save', 'restore', 'clear']), async (action): Promise<string> => {
    const filters = [{ name: 'JARVIS backup', extensions: ['json'] }]
    try {
      if (action === 'clear') {
        const { response, checkboxChecked } = await dialog.showMessageBox(win, {
          type: 'warning', buttons: [say('Clear data'), say('Cancel')], defaultId: 1, cancelId: 1, message: say('Clear everything JARVIS knows about you?'),
          detail: say('This deletes the conversation, memories, notes, tasks, reminders, habits, memory suggestions, screen time, the texts you copied, your workflows and the results of agents. It also deletes the alerts for your iPhone and the list of files waiting for it, and closes the open document. The files themselves are not deleted. It cannot be undone. Your settings stay, and so do backups you saved yourself.'),
          checkboxLabel: say('Also remove my saved keys')
        })
        if (response !== 0) return ''
        assistant.forget()
        agents.forget()
        clearData(data, dir, { alerts, files: exchange, desk, screenTime, clips })
        changed()
        emit({ type: 'phone' })
        if (checkboxChecked) { keys.remove([...KEY_NAMES]); keysChanged() }
        return checkboxChecked ? 'Your data and keys are cleared.' : 'Your data is cleared. Your settings and keys are still here.'
      }
      if (action === 'save') {
        const day = new Date().toLocaleDateString('sv-SE')
        const { filePath } = await dialog.showSaveDialog(win, { title: say('Save a backup'), defaultPath: join(app.getPath('documents'), `JARVIS backup ${day}.json`), filters })
        if (!filePath) return ''
        await writeFile(filePath, makeBackup(data), { mode: 0o600 })
        return 'The backup is saved. It holds everything except your keys, and it is not encrypted, so keep it somewhere private.'
      }
      const { filePaths: [path] } = await dialog.showOpenDialog(win, { title: say('Restore a backup'), filters, properties: ['openFile'] })
      if (!path) return ''
      const backup = (await stat(path)).size < 50_000_000 ? readBackup(await readFile(path, 'utf8')) : null
      if (!backup) return 'That is not a JARVIS backup, so nothing was changed.'
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', buttons: [say('Restore'), say('Cancel')], defaultId: 1, cancelId: 1, message: say('Replace what JARVIS knows now with this backup?'),
        detail: say(`It holds ${backup.memories.length} memories, ${backup.notes.length} notes, ${backup.todos.length} tasks, ${backup.reminders.length} reminders, ${backup.workflows.length} workflows and ${backup.conversation.length} lines of conversation. A copy of the current data is kept.`)
      })
      if (response !== 0) return ''
      restoreBackup(backup, data, dir)
      void hud.tick(false)
      return 'The backup is restored. What was there before is kept in the backups folder beside your data.'
    } catch { return 'That did not work. The file or the folder may be locked, or the disk full.' }
  })
  handle('phone', z.enum(['status', 'pair', 'renew', 'off', 'copy', 'tailscale', 'send', 'folder', 'unsend', 'show']), async (action): Promise<PhoneAnswer> => {
    if (action === 'copy') { const code = phone.code(); if (code) { clips.own(code.value); await clipboard.writeText(code.value) } }
    if (action === 'tailscale') { const app = tailscaleApp(); if (app) await shell.openPath(app); else await shell.openExternal('https://tailscale.com/download') }
    if (action === 'show') emit({ type: 'notice', message: toIphone('show', '') })
    if (action === 'send') { const said = sendFile(); if (!phone.status().on) emit({ type: 'notice', message: said }) }
    if (action === 'folder') { await mkdir(received, { recursive: true }); await shell.openPath(received) }
    if (action === 'unsend') for (const file of exchange.list()) exchange.cancel(file.id)
    if (action === 'off') { phone.stop(); update({ phone: false }) }
    if (action === 'pair' || action === 'renew') {
      const { on } = await phone.start()
      if (on) { if (action === 'renew') phone.renew(); if (!settings().phone) update({ phone: true }) }
      return { status: phone.status(), code: phone.code(), away: await away(), waiting: exchange.list().map((f) => f.name) }
    }
    return { status: phone.status(), code: null, away: await away(), waiting: exchange.list().map((f) => f.name) }
  })
  on('update:check', nothing, () => updates.check('user'))
  on('update:install', nothing, () => updates.install())
  on('personality:edit', nothing, () => shell.openPath(personalityPath()))
  const appId = z.enum(APP_IDS as [string, ...string[]])
  handle('app:connect', z.object({ id: appId, fields: z.record(z.string().max(30), z.string().max(2000)) }), async ({ id, fields }) => { const wrong = await connections.connect(id, fields); void hud.tick(false); return wrong })
  handle('app:disconnect', appId, (id) => { connections.disconnect(id); void hud.tick(false) })
  on('app:help', appId, (id) => shell.openExternal(appOf(id)!.help))
  handle('app:try', appId, tryApp)
  on('link:open', z.enum(Object.keys(LINKS) as [keyof typeof LINKS]), (link) => shell.openExternal(LINKS[link]))
  on('watch:stop', nothing, () => eye.stop())
  on('window:action', z.enum(['minimize', 'close', 'fullscreen', 'mini']), (action) => {
    if (action === 'mini') void mini(!isMini())
    else if (action === 'minimize') win.minimize()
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
