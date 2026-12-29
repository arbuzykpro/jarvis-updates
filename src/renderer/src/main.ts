import './style.css'
import './hud.css'
import { SERVICE_NAMES, type AiName, type AppEvent, type InitData, type JarvisApi, type Todo, type VoiceName } from '../../shared/types'
import { el } from './dom'
import { Hud } from './hud'
import type { FromWorker, MicMode } from './listen.worker'
import { Microphone } from './mic'
import { icon } from './icons'
import { setLanguage } from './lang'
import { Player } from './player'
import { askQuiet } from './quiet'
import { SettingsPanel } from './settings-panel'
import { Sounds } from './sounds'
import { Stage, type Mood } from './stage'
import { applyTheme } from './theme'
import { PAUSES } from '../../shared/accent'
import { WatchPanel } from './watch'
import { Views, VIEWS, type ViewName } from './views'

declare global { interface Window { jarvis: JarvisApi } }

const api = window.jarvis
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const talkButton = $('talk')
let data: InitData
let mood: Mood = 'boot'
let voiceFailed = false
let micLevel = 0
let voiceTurn = false
/** A reminder that arrives while the user is talking is shown instead of spoken. */
let shownOnlyTurn = 0
let preview: Mood | null = null
let revision = -1

const hud = new Hud($('hud'), onHud)
const stage = new Stage(hud)
stage.onFrame = light
const views = new Views($('view'), { api, act: onHud, ask: send, notice: (text) => notice(text), update: () => data.update, services: () => hud.services, settings: () => data.settings, set: async (patch) => { data.settings = (await api.updateSettings(patch)).settings } })
const sounds = new Sounds()
const chime = (name: Parameters<Sounds['play']>[0]) => { if (!data.settings.muted) sounds.play(name) }
const player = new Player({
  onSentence: (text) => {
    setMood('speaking')
    subtitle('jarvis', text)
    views.heard(text)
    if (data.settings.bargeIn && !data.settings.muted && (voiceTurn || data.settings.wakeWord) && mic.mode !== 'barge') void setMic('barge', true)
  },
  onDone: (turn, expectsReply) => {
    hideSubtitles(2200)
    if (expectsReply && data.settings.followUp && !data.settings.muted) listen(true)
    else rest()
    api.played(turn)
  }
})
const mic = new Microphone(onMic, () => api.requestMicrophone(), () => { if (mood === 'listening') rest(); notice(micMessage(), true) })
const watch = new WatchPanel(() => api.stopWatching())
const panel = new SettingsPanel($<HTMLDialogElement>('settings'), api, () => data, learnWord, recordSentence)

stage.readLevel = () => {
  if (preview) return 0.35 + 0.35 * Math.sin(performance.now() / 90) * Math.sin(performance.now() / 370)
  return mood === 'speaking' ? player.level() : micLevel
}

const WORDS: Record<Mood, string> = { boot: 'Starting', idle: 'Tap me to talk', listening: 'Listening', thinking: 'Thinking', speaking: 'Tap me to stop', error: 'Something needs attention' }

function setMood(next: Mood): void {
  mood = next
  if (next !== 'listening') micLevel = 0
  if (!preview) stage.setMood(next)
  document.body.dataset.mood = next
  hud.say(data?.settings.muted && next === 'idle' ? 'Muted' : WORDS[next])
  talkButton.ariaLabel = next === 'speaking' || next === 'thinking' ? 'Stop' : 'Talk to JARVIS'
}

const micMessage = () => `I can't hear the microphone, ${data.settings.address}. Please check that it is connected and that access is allowed.`

async function setMic(mode: MicMode, quiet = false): Promise<boolean> {
  try {
    await mic.setMode(mode, data.settings.microphoneId, { sensitivity: data.settings.wakeSensitivity, heyJarvis: data.settings.heyJarvis, words: data.settings.wakeWords, pause: PAUSES[data.settings.pause] })
    return true
  } catch (error) {
    console.warn('microphone:', (error as Error).message)
    if (!quiet) fail(micMessage())
    return false
  }
}

let recorded: ((wav: ArrayBuffer | null) => void) | null = null
/** Records one sentence for the settings, without answering it. Gives null when nothing was said. */
async function recordSentence(): Promise<ArrayBuffer | null> {
  recorded?.(null)
  if (mood === 'speaking' || mood === 'thinking') interrupt()
  const answer = new Promise<ArrayBuffer | null>((done) => { recorded = done })
  voiceTurn = false
  setMood('listening')
  if (!(await setMic('listen', true))) recorded?.(null)
  const wav = await answer
  recorded = null
  rest()
  return wav
}

let learned: ((sample: string | null) => void) | null = null
/** Records one word for the settings. Gives null when the microphone is not available. */
async function learnWord(): Promise<string | null> {
  learned?.(null)
  if (mood === 'speaking' || mood === 'thinking') interrupt()
  setMood('idle')
  const answer = new Promise<string | null>((done) => { learned = done })
  if (!(await setMic('learn', true))) learned?.(null)
  const sample = await answer
  learned = null
  rest()
  return sample
}

function rest(): void {
  learned?.(null)
  recorded?.(null)
  setMood('idle')
  void setMic(data.settings.wakeWord && !data.settings.muted ? 'wake' : 'off', true)
}

function listen(quietly = false): void {
  if (data.settings.muted) { muted(); return }
  quiet = quietly
  voiceTurn = true
  setMood('listening')
  chime('listen')
  void setMic('listen')
}
function muted(): void {
  if (hud.quiet) { notice(`Quiet mode is on, ${data.settings.address}. You can still type to me.`, { label: 'End quiet mode', run: () => api.quiet(null) }); return }
  notice(`I'm muted at the moment, ${data.settings.address}.`, { label: 'Unmute', run: () => void api.updateSettings({ muted: false }) })
}
/** Whether running out of time without speech deserves a remark. */
let quiet = false

function interrupt(): void { api.cancel(player.stop()) }

function pushToTalk(): void {
  if (mood === 'boot') return
  if (mood === 'listening') { mic.finish(); return }
  if (mood === 'speaking' || mood === 'thinking') interrupt()
  listen()
}

function onMic(message: FromWorker): void {
  switch (message.type) {
    case 'level': micLevel = Math.min(1, message.level * 9); break
    case 'learned': learned?.(message.sample); break
    case 'wake': if (mood === 'idle') listen(); break
    case 'barge':
      if (mood !== 'speaking') break
      interrupt()
      voiceTurn = true
      setMood('listening')
      break
    case 'utterance':
      if (recorded) { recorded(message.wav); break }
      if (mood !== 'listening') break
      setMood('thinking')
      chime('heard')
      api.sendVoice(message.wav)
      break
    case 'timeout':
      if (recorded) { recorded(null); break }
      if (mood !== 'listening') break
      if (!quiet) notice(`I didn't catch anything, ${data.settings.address}.`)
      rest()
      break
    case 'failed':
      console.error('listening:', message.message)
      fail(`Speech detection could not start, ${data.settings.address}. You can still type to me.`)
      break
  }
}

function onEvent(event: AppEvent): void {
  switch (event.type) {
    case 'hud':
      hud.update(event.data)
      views.measured(event.data.cpu, event.data.ram)
      if (event.data.revision !== revision) { revision = event.data.revision; void views.refresh(); void refreshTodos() }
      break
    case 'notice': {
      const text = event.snooze
      notice(event.message, text ? { label: 'Snooze 10 min', run: () => void api.change({ do: 'reminder.add', text, dueAt: Date.now() + 600_000 }).then(() => notice('I will bring it back in 10 minutes.')) } : event.action ?? false, event.action === 'restart' || event.action === 'programs' || !!text)
      break
    }
    case 'scale':
      views.story = { ids: event.ids }
      if (views.current === 'map') views.showStory(); else show('map')
      break
    case 'live':
      views.story = { live: event.show }
      if (views.current === 'map') views.showStory(); else show('map')
      break
    case 'map':
      if (event.story) { views.story = event.story; if (views.current === 'map') views.showStory(); else show('map') }
      else if (views.current === 'map') show('home')
      break
    case 'alert': chime('alert'); break
    case 'clips': show('clips', event.search); break
    case 'open-view': show(event.view === 'doctor' ? 'system' : event.view, event.detail); break
    case 'clips-changed': if (views.current === 'clips') void views.refresh(); break
    case 'watching': watch.update(event.state); break
    case 'watched': void watch.draw(event.jpeg); break
    case 'ask-quiet': askQuiet((minutes) => api.quiet(minutes)); break
    case 'mini': setMini(event.on); break
    case 'update': data.update = event.update; views.updated(); panel.updated(); break
    case 'turn-start':
      if (mood === 'listening') { shownOnlyTurn = event.source === 'system' ? event.turn : 0; break }
      player.begin(event.turn)
      voiceFailed = false
      voiceTurn = event.source === 'voice'
      subtitle('you', event.userText)
      subtitle('jarvis', '')
      if (event.source !== 'system') setMood('thinking')
      break
    case 'sentence':
      if (event.turn === shownOnlyTurn) notice(event.text)
      else player.add(event.turn, event.index, event.text, event.audio)
      break
    case 'turn-end':
      // Shown as a notice instead, which needs a moment to be read before the next one.
      if (!player.finish(event.turn, event.count, event.expectsReply)) setTimeout(() => api.played(event.turn), 4000)
      void views.refresh()
      break
    case 'ignored': if (mood === 'thinking') rest(); break
    case 'error':
      // When only the voice failed, the reply carries on as text.
      if (event.voiceOnly) { voiceFailed = true; notice(event.message, true) }
      else fail(event.message)
      break
    case 'settings': {
      const before = data.settings
      data.settings = event.settings
      applySettings()
      const micChanged = before.wakeWord !== event.settings.wakeWord || before.microphoneId !== event.settings.microphoneId || before.wakeSensitivity !== event.settings.wakeSensitivity || before.heyJarvis !== event.settings.heyJarvis || before.pause !== event.settings.pause || JSON.stringify(before.wakeWords) !== JSON.stringify(event.settings.wakeWords)
      if (event.settings.muted && !before.muted) {
        if (mood === 'speaking' || mood === 'thinking') interrupt()
        if (mood !== 'boot') rest()
      } else if (mood === 'idle' && (micChanged || before.muted !== event.settings.muted)) rest()
      break
    }
    case 'own-voice': {
      const which = event.ukrainian ? 'ukrainian' : 'own', before = data[which].state
      data[which] = event.status
      panel.ownChanged()
      if (event.status.state === 'ready' && before === 'loading') { notice('The JARVIS voice is ready.'); if (data.settings.voice === 'jarvis' && event.status === spoken()) api.tryVoice() }
      if (!missingKeys().length) $('notice').hidden = event.status.state !== 'ready'
      break
    }
    case 'keys': data.keys = event.keys; if (!missingKeys().length) $('notice').hidden = true; break
    case 'push-to-talk': pushToTalk(); break
    case 'open-settings': void (event.section ? openSettings(event.section) : openSettings()); break
    case 'phone': panel.phoneSeen(); break
    case 'visible': stage.setVisible(event.visible); break
  }
}

async function refreshTodos(): Promise<void> {
  const show = (all: Todo[]) => hud.todos(all, (todo) => void api.change({ do: 'todo.set', id: todo.id, done: true }).then(({ snapshot, error }) => { show(snapshot.todos); if (error) notice(error) }))
  show((await api.snapshot()).todos)
}

function applySettings(): void {
  hud.muted(data.settings.muted)
  player.volume = data.settings.voiceVolume
  void player.setSpeaker(data.settings.speakerId)
  stage.intensity = data.settings.animationIntensity
  sounds.volume = data.settings.sounds
  void sounds.setSpeaker(data.settings.speakerId)
  setLanguage(data.settings.language)
  if (applyTheme(data.settings.theme, data.settings.ownThemes)) stage.recolour()
  if (!data.settings.subtitles) hideSubtitles(0)
}

// --- subtitles and notices ---
let subtitleTimer = 0
function subtitle(who: 'you' | 'jarvis', text: string): void {
  // Without sound, the text is the only way to follow the reply, so it always shows.
  const silent = data.settings.muted || missingKeys('voice').length > 0 || voiceFailed
  clearTimeout(subtitleTimer)
  if (who === 'you') $('you').textContent = text
  else {
    // Each word lights up at about the moment he says it.
    words = text.split(/\s+/).filter(Boolean).map((word) => el('s', {}, word))
    $('jarvis').replaceChildren(...words.flatMap((word) => [word, ' ']))
    $('jarvis').classList.toggle('long', text.length > 95)
    began = performance.now()
    lit = 0
    due = 0
  }
  showSubtitles((data.settings.subtitles || silent) && !!($('you').textContent || words.length))
}
let words: HTMLElement[] = []
let began = 0
let lit = 0
let due = 0
function light(): void {
  while (lit < words.length && (mood !== 'speaking' || performance.now() - began >= due)) {
    const word = words[lit++]!
    word.classList.add('lit')
    due += 95 + word.textContent!.length * 52
  }
}
function showSubtitles(on: boolean): void {
  $('subtitles').hidden = !on
  document.body.classList.toggle('said', on)
}
function hideSubtitles(delay: number): void {
  clearTimeout(subtitleTimer)
  subtitleTimer = window.setTimeout(() => { showSubtitles(false); words = []; $('you').textContent = $('jarvis').textContent = '' }, delay)
}
let noticeTimer = 0
interface Action { label: string; run: () => void }
/** The voice for the chosen language. */
const spoken = () => (data.settings.language === 'uk' ? data.ukrainian : data.own)
const ACTIONS = { settings: { label: 'Settings', run: () => void openSettings('keys') }, restart: { label: 'Restart now', run: () => api.installUpdate() }, programs: { label: 'Show', run: () => show('system') }, report: { label: 'Show', run: () => show('report') } } satisfies Record<string, Action>
let noticeAction: Action = ACTIONS.settings
function notice(text: string, action: boolean | keyof typeof ACTIONS | Action = false, sticky = false): void {
  const box = $('notice')
  box.querySelector('p')!.textContent = text
  const button = box.querySelector('button')!
  button.hidden = !action
  noticeAction = typeof action === 'object' ? action : ACTIONS[typeof action === 'string' ? action : 'settings']
  button.textContent = noticeAction.label
  box.hidden = false
  clearTimeout(noticeTimer)
  if (!sticky) noticeTimer = window.setTimeout(() => { box.hidden = true }, Math.max(5000, text.length * 75))
}
let errorCount = 0
function fail(message: string): void {
  const id = ++errorCount
  player.stop()
  hideSubtitles(0)
  setMood('error')
  chime('error')
  notice(message, true)
  void setMic('off', true)
  setTimeout(() => { if (mood === 'error' && id === errorCount) rest() }, 1700)
}

// --- controls ---
let awakeTimer = 0
addEventListener('mousemove', () => {
  document.body.classList.add('awake')
  clearTimeout(awakeTimer)
  awakeTimer = window.setTimeout(() => { if (!document.querySelector('#tools:hover, #menu:hover, #chips:hover')) document.body.classList.remove('awake') }, 2500)
})
document.addEventListener('mouseleave', () => document.body.classList.remove('awake'))
$('notice').querySelector('button')!.onclick = () => {
  $('notice').hidden = true
  noticeAction.run()
}

// --- the small orb ---
$('orb-back').innerHTML = icon('maximize-2')
$('orb-back').onclick = () => api.windowAction('mini')
talkButton.onclick = () => { if (['speaking', 'thinking'].includes(mood)) { interrupt(); hideSubtitles(0); rest() } else pushToTalk() }
talkButton.ondblclick = () => { if (isMini()) api.windowAction('mini') }
function setMini(on: boolean): void {
  document.body.classList.toggle('mini', on)
  if (on) { $<HTMLDialogElement>('settings').close(); toggleTyping(false) }
  hud.layout()
}
const isMini = () => document.body.classList.contains('mini')

/** Every tab, row and button of the interface ends up here with its data-act. */
function onHud(act: string): void {
  if (mood === 'boot' && !act.startsWith('window:')) return
  const [kind, name = '', detail = ''] = act.split(':')
  if (kind === 'view' && (VIEWS as readonly string[]).includes(name)) show(name as ViewName, detail)
  else if (kind === 'agent') show('agents', name)
  else if (kind === 'settings') void openSettings(name === 'keys' || name === 'voice' || name === 'general' || name === 'data' || name === 'updates' ? name : 'top')
  else if (kind === 'service') void useService(name as AiName | VoiceName)
  else if (kind === 'talk') pushToTalk()
  else if (kind === 'document') { api.cancel(player.stop()); void setMic('off', true); setMood('thinking'); api.askDocument(act.slice(9)) }
  else if (kind === 'type') toggleTyping(true)
  else if (act === 'window:minimize') api.windowAction('minimize')
  else if (act === 'window:close') api.windowAction('close')
  else if (kind === 'fullscreen') api.windowAction('fullscreen')
  else if (act === 'window:mini') api.windowAction('mini')
  else if (kind === 'focus') api.focus()
  else if (kind === 'quiet') { if (hud.quiet) api.quiet(null); else askQuiet((minutes) => api.quiet(minutes)) }
  else if (kind === 'mute') void api.updateSettings({ muted: !data.settings.muted }).then(({ settings }) => notice(settings.muted ? `I'm muted, ${settings.address}. Reminders still appear on the screen.` : `I'm listening again, ${settings.address}.`))
  else if (kind === 'briefing' || kind === 'weather' || kind === 'review' || kind === 'week') { player.stop(); void setMic('off', true); setMood('thinking'); api.tell(kind) }
}

/** Settings need the full window. */
async function openSettings(...where: Parameters<SettingsPanel['open']>): Promise<void> {
  if (isMini()) { api.windowAction('mini'); await wait(250) }
  await panel.open(...where)
}

function show(view: ViewName, detail = ''): void {
  hud.show(view)
  if (view !== 'search') $<HTMLInputElement>('query').value = ''
  if (view === 'home') views.close()
  else void views.open(view, detail)
}

/** Switches to a service whose key is saved, otherwise opens the place to add it. */
async function useService(name: AiName | VoiceName): Promise<void> {
  const patch = name === 'jarvis' || name === 'elevenlabs' || name === 'fish' ? { voice: name } : { ai: name }
  const ready = name === 'jarvis' ? spoken().state === 'ready' : data.keys[name] !== 'missing' && (name !== 'elevenlabs' || data.keys.elevenlabsVoice !== 'missing') && (name !== 'fish' || data.keys.fishModel !== 'missing')
  if (!ready) { void openSettings('keys', name); return }
  await api.updateSettings(patch)
  notice(`${SERVICE_NAMES[name]} is now ${'ai' in patch ? 'the AI' : 'the voice'}.`)
}

const query = $<HTMLInputElement>('query')
query.oninput = () => {
  if (mood === 'boot') return
  if (query.value.trim()) { hud.show('search'); views.search(query.value) }
  else if (views.current === 'search') show('home')
}
query.onkeydown = (event) => {
  if (event.key === 'Enter') views.searchEnter()
  else if (event.key === 'Escape') { event.stopPropagation(); query.blur(); if (views.current === 'search') show('home') }
}

// A document can be dropped anywhere.
addEventListener('dragover', (event) => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); document.body.classList.add('dropping') } })
addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('dropping') })
addEventListener('drop', (event) => {
  event.preventDefault()
  document.body.classList.remove('dropping')
  const file = event.dataTransfer?.files[0]
  if (file && mood !== 'boot' && !isMini()) void views.openFile(file)
})

const HINTS = ['evening review', 'track a habit called drink water', 'interpret between English and Spanish', 'remind me every weekday at 8 am to take my bag', 'start focus for 45 minutes', 'what is 15 percent of 240?', 'set a timer for 10 minutes', 'what\'s the news?', 'add call the dentist to my tasks', 'will it rain tomorrow?', 'open YouTube', 'brief me', 'show me Mount Everest on the map', 'what is on my screen?']
let hint = Math.floor(Math.random() * HINTS.length)
function toggleTyping(open = !!$('typing').hidden): void {
  $('typing').hidden = !open
  document.body.classList.toggle('typing', open)
  if (!open) return
  $<HTMLInputElement>('message').placeholder = isMini() ? 'Type to JARVIS' : `Type to JARVIS, for example: ${HINTS[hint = (hint + 1) % HINTS.length]}`
  $('message').focus()
}
$('typing').onsubmit = (event) => {
  event.preventDefault()
  const input = $<HTMLInputElement>('message')
  const text = input.value.trim()
  if (!text) return
  input.value = ''
  toggleTyping(false)
  send(text)
}

function send(text: string): void {
  api.cancel(player.stop())
  void setMic('off', true)
  setMood('thinking')
  api.sendText(text)
}

const MOODS: Mood[] = ['boot', 'idle', 'listening', 'thinking', 'speaking', 'error']
addEventListener('keydown', (event) => {
  const command = event.ctrlKey || event.metaKey
  if (event.key === 'F11') { event.preventDefault(); api.windowAction('fullscreen') }
  else if ($<HTMLDialogElement>('settings').open) return
  else if (command && !event.shiftKey && event.code === 'KeyK') { event.preventDefault(); toggleTyping() }
  else if (command && !event.shiftKey && event.code === 'KeyF') { event.preventDefault(); query.focus(); query.select() }
  else if (command && !event.shiftKey && event.code === 'KeyM') { event.preventDefault(); onHud('mute') }
  else if (event.key === 'Escape') {
    if (!$('typing').hidden) toggleTyping(false)
    else if (['speaking', 'thinking', 'listening'].includes(mood)) { interrupt(); hideSubtitles(0); rest() }
    else if (views.current !== 'home') show('home')
  } else if (!data?.packaged && command && /^Digit[0-6]$/.test(event.code)) {
    // Developer preview: Ctrl/Cmd+1 to 6 hold one state, Ctrl/Cmd+0 returns to normal.
    event.preventDefault()
    preview = MOODS[Number(event.code.slice(5)) - 1] ?? null
    stage.setMood(preview ?? mood)
  }
})

function missingKeys(only?: 'voice'): string[] {
  const { ai, voice } = data.settings
  const names: string[] = []
  if (only !== 'voice' && data.keys[ai] === 'missing') names.push(`${SERVICE_NAMES[ai]} key`)
  if (voice === 'jarvis') return spoken().state === 'ready' ? names : [...names, 'JARVIS voice download']
  const id = voice === 'fish' ? 'fishModel' : 'elevenlabsVoice'
  if (data.keys[voice] === 'missing') names.push(`${SERVICE_NAMES[voice]} key`)
  if (data.keys[id] === 'missing') names.push(`${SERVICE_NAMES[voice]} voice ID`)
  return names
}

async function start(): Promise<void> {
  data = await api.init()
  api.onEvent(onEvent)
  applySettings()
  await document.fonts.ready
  stage.setMood('boot')
  await wait(2600)
  rest()
  api.ready()
  const missing = missingKeys()
  if (data.tour) void panel.tour((done) => api.toured(done))
  else if (missing.length) notice(`Still needed: ${missing.join(', ')}.`, true, true)
  else if (data.settings.muted) muted()
  else if (data.shortcutError) notice(data.shortcutError, true)
}
void start()
