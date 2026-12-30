import { AI_NAMES, SERVICE_NAMES, SPEECH_LANGUAGES, VOICE_NAMES, type AiName, type JarvisApi, type KeyInput, type KeyName, type KeyStatus, type LinkName, type PhoneAnswer, type Settings, type SpeechLanguage, type OnlineVoice, type UpdateStatus, type VoiceName } from '../../shared/types'
import { OWN_VOICES, OWN_VOICE_NAMES, type OwnVoiceName, type OwnVoiceStatus } from '../../shared/ownvoice'
import { UI_LANGUAGES, UI_NAMES, type UiLanguage } from '../../shared/language'
import { locale } from './lang'
import { el, twice } from './dom'
import { ALIKE, difference } from './words'
import { RELEASES } from '../../shared/about'
import { MAX_THEMES, surprise, THEMES, type OwnTheme } from '../../shared/theme'
import { accentSection } from './accent-panel'
import { paint } from './theme'
import { updateText } from './views'

const VOICE_KEYS: Record<OnlineVoice, KeyName> = { elevenlabs: 'elevenlabsVoice', fish: 'fishModel' }
const AI_HINTS: Record<AiName, string> = { claude: 'Anthropic. Paid by use. It cannot hear, so another key does the listening.', groq: 'Very fast, with a free tier.', gemini: 'Google. Has a free tier.', openai: 'Paid by use.', nvidia: 'Free, with the biggest limit. It cannot hear or search the web, so another key does that. It may learn from what you say.', openrouter: 'Free models, 50 questions a day. It cannot hear or search the web, so another key does that.' }
const getKey = (name: AiName | OnlineVoice) => `Get ${/^([AEIOU]|NV)/.test(SERVICE_NAMES[name]) ? 'an' : 'a'} ${SERVICE_NAMES[name]} key`
const STATUS = { missing: 'Not set', env: 'Set in .env', saved: 'Saved, encrypted' }

let counter = 0
function row(label: string, control: HTMLElement, hint = ''): HTMLElement {
  control.id = `field-${++counter}`
  return el('div', { className: 'row' }, el('label', { htmlFor: control.id }, label), control, ...(hint ? [el('small', {}, hint)] : []))
}

export class SettingsPanel {
  constructor(private readonly dialog: HTMLDialogElement, private readonly api: JarvisApi, private readonly state: () => { settings: Settings; keys: KeyStatus; platform: string; packaged: boolean; update: UpdateStatus; own: OwnVoiceStatus; ukrainian: OwnVoiceStatus }, private readonly learn: () => Promise<string | null>, private readonly record: () => Promise<ArrayBuffer | null>) {}

  private updateLine = el('p')

  async open(section: 'top' | 'keys' | 'voice' | 'accent' | 'general' | 'data' | 'updates' | 'phone' = 'top', focus?: AiName | VoiceName): Promise<void> {
    if (!this.dialog.open) this.dialog.showModal()
    const [devices, listener] = await Promise.all([navigator.mediaDevices.enumerateDevices().catch(() => []), this.api.listener()])
    const close = el('button', { type: 'button', onclick: () => this.dialog.close() }, 'Done')
    const ai = el('section', { id: 'set-keys' })
    this.services(ai, listener, focus)
    this.dialog.replaceChildren(el('header', {}, el('h1', {}, 'Settings'), close), ai, this.phone(), this.voice(devices), this.accent(), this.look(), this.data(), this.updates())
    if (section === 'top') { this.dialog.scrollTop = 0; close.focus() }
    else this.dialog.querySelector(`#set-${section}`)?.scrollIntoView()
    if (focus) this.dialog.querySelector<HTMLElement>(`[data-key="${focus}"]`)?.focus()
  }
  /** The first start: he introduces himself and helps with the setup, one page at a time. */
  async tour(finished: (done: boolean) => void): Promise<void> {
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
    const listener = await this.api.listener()
    let page = 0
    let done = false
    const address = el('input', { type: 'text', maxLength: 40, value: this.state().settings.address, onchange: () => { if (address.value.trim()) void this.change({ address: address.value.trim() }) } })
    const keys = el('section')
    this.services(keys, listener)
    const pages: [title: string, body: () => HTMLElement[]][] = [
      ['Hello, I am JARVIS', () => [el('section', {}, el('p', {}, 'I am your assistant on this computer. I set reminders, keep your tasks and notes, open and control programs, answer questions and much more.'), el('p', {}, 'Setting me up takes about five minutes. You can skip any page and come back later in Settings.'), this.language(), row('How to address you', address, 'For example sir, boss or your name.'))]],
      ['My mind and my voice', () => [el('section', {}, el('p', {}, 'To think I use an online service, and it needs a key from you. A key is a long password for one service. Groq and Gemini have free tiers. My own voice, the JARVIS voice, is free and needs no key.'), el('p', {}, 'Choose a service, press “Get a key”, copy the key there and paste it here. Without keys I still do timers, reminders, tasks and other clear commands.')), keys]],
      ['Talking to me', () => [el('section', {}, this.check('wakeWord', 'Wake words', 'Say “Hey Jarvis” and I start listening. Until then, nothing leaves this computer.'), this.device('microphoneId', 'Microphone', devices.filter((d) => d.kind === 'audioinput')), this.device('speakerId', 'Speaker', devices.filter((d) => d.kind === 'audiooutput')), row('Talk shortcut', el('input', { type: 'text', readOnly: true, value: this.state().settings.shortcut }), 'Works in every program. You can change it in Settings.'))]],
      ['Your iPhone', () => [this.phone()]],
      ['Ready', () => [el('section', {}, el('p', {}, 'Try one of these:'), el('ul', {}, ...['Set a timer for 10 minutes', 'Remind me tomorrow at 8 am to take my bag', 'Open YouTube', 'Quiet mode for an hour', 'When I say game time, open Prism Launcher and set the volume to 40', 'What can you do?'].map((t) => el('li', {}, t))), el('p', {}, 'You find this tour again in Settings, under General.'))]]
    ]
    const draw = () => {
      const [title, body] = pages[page]!
      const next = el('button', { type: 'button', className: 'main', onclick: () => { if (page === pages.length - 1) { done = true; this.dialog.close(); return } page++; draw() } }, page === pages.length - 1 ? 'Start' : 'Next')
      const back = el('button', { type: 'button', onclick: () => { page--; draw() } }, 'Back')
      back.hidden = !page
      this.dialog.replaceChildren(el('header', {}, el('h1', {}, title), el('button', { type: 'button', onclick: () => this.dialog.close() }, 'Skip the tour')), ...body(), el('footer', {}, el('span', {}, `${page + 1} / ${pages.length}`), back, next))
      this.dialog.scrollTop = 0
      next.focus()
    }
    draw()
    this.dialog.classList.add('tour')
    this.dialog.addEventListener('close', () => { this.dialog.classList.remove('tour'); finished(done) }, { once: true })
    if (!this.dialog.open) this.dialog.showModal()
  }
  updated(): void { this.updateLine.textContent = updateText(this.state().update) }

  private async change(patch: Partial<Settings>): Promise<string | null> {
    return (await this.api.updateSettings(patch)).error
  }
  private check(key: 'wakeWord' | 'heyJarvis' | 'bargeIn' | 'followUp' | 'subtitles' | 'openAtLogin' | 'muted' | 'dailyBriefing' | 'screen' | 'guard' | 'clips' | 'control' | 'remote', label: string, hint = ''): HTMLElement {
    const input = el('input', { type: 'checkbox', checked: this.state().settings[key], onchange: () => void this.change({ [key]: input.checked }) })
    input.dataset.check = key
    return row(label, input, hint)
  }
  /** Who answers while the chosen AI has reached its limit. */
  private spare(): HTMLElement {
    const select = el('select', { onchange: () => void this.change({ spare: select.value as 'off' | 'free' | 'all' }) }, el('option', { value: 'free' }, 'A free one'), el('option', { value: 'all' }, 'Any AI with a key'), el('option', { value: 'off' }, 'Nobody, just wait'))
    select.value = this.state().settings.spare
    return row('When the AI reaches its limit, who helps out?', select, 'Your question then goes to that service instead. Claude and OpenAI may cost money.')
  }
  private language(): HTMLElement {
    const select = el('select', { translate: false, onchange: () => void this.change({ language: select.value as UiLanguage }) }, ...UI_LANGUAGES.map((l) => el('option', { value: l }, UI_NAMES[l])))
    select.dataset.pick = 'language'
    select.value = this.state().settings.language
    return row('Language', select, 'The language of the buttons and of his fixed lines. Clear commands work in it too. English always works.')
  }
  private slide(key: 'voiceVolume' | 'animationIntensity' | 'wakeSensitivity' | 'sounds', label: string, max: number): HTMLElement {
    const input = el('input', { type: 'range', min: '0', max: String(max), step: '0.05', oninput: () => void this.change({ [key]: Number(input.value) }) })
    input.value = String(this.state().settings[key])
    return row(label, input)
  }
  private device(key: 'microphoneId' | 'speakerId', label: string, devices: MediaDeviceInfo[]): HTMLElement {
    const current = this.state().settings[key]
    const select = el('select', { onchange: () => void this.change({ [key]: select.value }) }, el('option', { value: 'default' }, 'System default'))
    devices.filter((d) => d.deviceId && !['default', 'communications'].includes(d.deviceId)).forEach((d, i) => select.append(el('option', { value: d.deviceId }, d.label || `${label} ${i + 1}`)))
    if (current !== 'default' && ![...select.options].some((o) => o.value === current)) select.append(el('option', { value: current }, 'Not connected'))
    select.value = current
    return row(label, select)
  }

  /** Choice of AI and voice, with only the keys that this choice needs. */
  private services(section: HTMLElement, listener: string | null, show?: AiName | VoiceName): void {
    const { settings, keys } = this.state()
    const isVoice = (n: string): n is VoiceName => (VOICE_NAMES as readonly string[]).includes(n)
    const ai: AiName = show && !isVoice(show) ? show : settings.ai
    const voice: VoiceName = show && isVoice(show) ? show : settings.voice
    const inputs = new Map<KeyName, HTMLInputElement>()
    const notes = new Map<KeyName, HTMLElement>()
    const message = el('p', { role: 'status' })

    const choose = (label: string, names: readonly (AiName | VoiceName)[], current: string, hint: string, pick: (name: string) => Partial<Settings>) => {
      const select = el('select', { onchange: () => void this.change(pick(select.value)).then(async () => this.services(section, await this.api.listener())) }, ...names.map((n) => el('option', { value: n }, `${SERVICE_NAMES[n]}${n === 'jarvis' ? ' (free)' : keys[n] === 'missing' ? '' : ' (key saved)'}`)))
      select.value = current
      return row(label, select, hint)
    }
    const field = (name: KeyName, label: string, get: string) => {
      const input = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: keys[name] === 'missing' ? 'Paste here' : 'Paste a new one to replace it' })
      input.dataset.key = name
      inputs.set(name, input)
      const line = row(label, input, STATUS[keys[name]])
      const note = line.querySelector('small')!
      note.className = keys[name] === 'missing' ? 'bad' : 'good'
      notes.set(name, note)
      line.append(el('span'), el('div', {}, el('button', { type: 'button', onclick: () => this.api.openLink(name satisfies LinkName) }, get)))
      return line
    }
    const names = (): KeyName[] => voice === 'jarvis' ? [ai] : [ai, voice, VOICE_KEYS[voice]]
    const save = async () => {
      const values: KeyInput = {}
      for (const [name, input] of inputs) if (input.value.trim()) values[name] = input.value.trim()
      message.textContent = 'Checking…'
      if (Object.keys(values).length) {
        try { await this.api.saveKeys(values) } catch {
          message.textContent = 'Those were not saved. Check that each one was copied completely, without spaces.'
          return
        }
      }
      // A key that was opened from its card becomes the choice once it is saved.
      await this.change({ ai, voice })
      const results = await this.api.testKeys(names())
      if (!section.isConnected) return
      this.services(section, await this.api.listener())
      for (const result of results) {
        const note = section.querySelector(`[data-key="${result.name}"]`)?.closest('.row')?.querySelector('small')
        if (note) { note.textContent = result.message; note.className = result.ok ? 'good' : 'bad' }
      }
    }
    const remove = twice('Remove these keys', () => void this.api.removeKeys(names()).then(async () => this.services(section, await this.api.listener())))
    remove.className = ''
    section.replaceChildren(el('h2', {}, 'AI and voice'),
      choose('AI', AI_NAMES, ai, AI_HINTS[ai], (v) => ({ ai: v as AiName })), field(ai, `${SERVICE_NAMES[ai]} API key`, getKey(ai)),
      choose('Voice', VOICE_NAMES, voice, '', (v) => ({ voice: v as VoiceName })), ...(voice === 'jarvis' ? this.ownVoice() : [field(voice, `${SERVICE_NAMES[voice]} API key`, getKey(voice)), field(VOICE_KEYS[voice], `${SERVICE_NAMES[voice]} voice ID`, 'Find a voice ID')]),
      el('div', { className: 'row' }, el('label', {}, 'Hearing'), el('span', { className: listener ? 'good' : 'bad' }, listener ? `${listener} turns your speech into text` : 'Add one of these keys and listening works'), el('small', {}, 'Chosen by itself from the keys you have saved, whichever AI you pick.')),
      el('div', { className: 'buttons' }, el('button', { type: 'button', onclick: () => void save() }, 'Save and test'), remove), message)
  }

  private ownBox: HTMLElement | null = null
  private ukBox: HTMLElement | null = null
  /** The voice that is made on this computer: which one, and its download. */
  private ownVoice(): HTMLElement[] {
    const select = el('select', { onchange: () => void this.change({ ownVoice: select.value as OwnVoiceName }).then(() => { if (this.state().own.state === 'ready') this.api.tryVoice() }) }, ...OWN_VOICE_NAMES.map((n) => el('option', { value: n }, OWN_VOICES[n].name)))
    select.value = this.state().settings.ownVoice
    this.ownBox = el('div', { className: 'row' })
    this.ukBox = el('div', { className: 'row' })
    this.ownChanged()
    return [row('How he sounds', select, 'Made on this computer: free, without limit and without a key. He speaks English and Ukrainian.'), this.ownBox, this.ukBox]
  }
  /** Shows how far the download is, while Settings are open. */
  ownChanged(): void { if (this.ownBox) this.voiceRow(this.ownBox, false); if (this.ukBox) this.voiceRow(this.ukBox, true) }
  private voiceRow(box: HTMLElement, ukrainian: boolean): void {
    const { state, percent, error } = ukrainian ? this.state().ukrainian : this.state().own
    const get = () => { void this.change({ voice: 'jarvis' }); this.api.downloadVoice(ukrainian) }
    // He is heard in the language of the app.
    const now = ukrainian === (this.state().settings.language === 'uk')
    box.replaceChildren(el('label', {}, ukrainian ? 'Ukrainian voice' : 'English voice'),
      state === 'ready' && !now ? el('span') : state === 'ready' ? el('div', {}, el('button', { type: 'button', onclick: () => void this.change({ voice: 'jarvis' }).then(() => this.api.tryVoice()) }, 'Hear him'))
        : state === 'loading' ? el('span', { role: 'status' }, `Downloading ${percent}%`)
          : el('div', {}, el('button', { type: 'button', onclick: get }, ukrainian ? 'Download the voice (77 MB)' : 'Download the voice (94 MB)')),
      el('small', { className: error ? 'bad' : state === 'ready' ? 'good' : '' }, error ?? (state === 'ready' ? 'Ready. It works without internet.' : 'Once, from huggingface.co. After that he speaks without internet.')))
  }

  private updates(): HTMLElement {
    const repo = el('input', { type: 'text', maxLength: 140, placeholder: 'yourname/jarvis-updates', value: this.state().settings.updateRepo, spellcheck: false })
    const line = row('GitHub repository', repo, 'The public repository that holds the installers. New versions are installed from there, so use only your own.')
    const hint = line.querySelector('small')!
    repo.onchange = async () => {
      const value = repo.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '')
      repo.value = value
      try { await this.change({ updateRepo: value }); hint.textContent = value ? 'Saved.' : 'Updates are off.'; hint.className = 'good' } catch { hint.textContent = 'Write it as name/repository.'; hint.className = 'bad' }
    }
    this.updated()
    return el('section', { id: 'set-updates' }, el('h2', {}, 'Updates'), this.updateLine, line,
      el('div', { className: 'buttons' }, el('button', { type: 'button', onclick: () => this.api.checkForUpdates() }, 'Check for updates'), el('button', { type: 'button', onclick: () => this.api.openLink('github') }, 'Create a repository')),
      el('details', { className: 'changelog' }, el('summary', {}, "What's new"), ...RELEASES.flatMap((r) => [el('h3', {}, `${r.version} · ${new Date(`${r.date}T12:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })}`), el('ul', {}, ...r.changes.map((c) => el('li', {}, c)))])))
  }

  private accent(): HTMLElement {
    return accentSection({ settings: () => this.state().settings, change: (patch) => this.change(patch), record: this.record, hear: (wav) => this.api.hear(wav), open: () => this.dialog.open })
  }

  private voice(devices: MediaDeviceInfo[]): HTMLElement {
    const { settings, platform } = this.state()
    const shortcut = el('input', { type: 'text', readOnly: true, value: settings.shortcut })
    const line = row('Talk shortcut', shortcut, 'Click, then press the keys you want.')
    const hint = line.querySelector('small')!
    shortcut.onkeydown = async (event) => {
      if (event.key === 'Tab') return
      event.preventDefault()
      const accelerator = toAccelerator(event, platform)
      if (!accelerator) return
      const error = await this.change({ shortcut: accelerator })
      shortcut.value = this.state().settings.shortcut
      hint.textContent = error ?? 'Saved.'
      hint.className = error ? 'bad' : 'good'
    }
    const names = new Intl.DisplayNames(['en'], { type: 'language' })
    const language = el('select', { onchange: () => void this.change({ speechLanguage: language.value as SpeechLanguage }).then(() => this.dialog.dispatchEvent(new Event('language'))) }, ...SPEECH_LANGUAGES.map((l) => el('option', { value: l }, l === 'auto' ? 'Automatic' : names.of(l) ?? l)))
    language.value = settings.speechLanguage
    this.dialog.addEventListener('language', () => { language.value = this.state().settings.speechLanguage })
    return el('section', { id: 'set-voice' }, el('h2', {}, 'Talking'), line,
      row('Speech language', language, 'The language you speak to him in. Choosing it helps him understand you. Keep Automatic if you switch between languages.'),
      this.check('wakeWord', 'Wake words', 'He starts listening when he hears one of them. They are recognised on this computer; nothing is sent until then.'),
      this.check('heyJarvis', '“Hey Jarvis”'),
      this.words(),
      this.slide('wakeSensitivity', 'Wake word sensitivity', 1),
      this.check('bargeIn', 'Interrupt by speaking', 'Turn this off if he ever interrupts himself through your speakers.'),
      this.check('followUp', 'Listen after a question'),
      this.device('microphoneId', 'Microphone', devices.filter((d) => d.kind === 'audioinput')),
      this.device('speakerId', 'Speaker', devices.filter((d) => d.kind === 'audiooutput')),
      this.slide('voiceVolume', 'Voice volume', 1), this.slide('sounds', 'Interface sounds', 1),
      this.check('muted', 'Mute JARVIS', 'He neither listens nor speaks. Ctrl+M does the same.'))
  }

  /** The user's own wake words. He learns each from three recordings. */
  private words(): HTMLElement {
    const box = el('div', { className: 'words' })
    const list = el('ul')
    const status = el('p', { role: 'status' })
    const name = el('input', { type: 'text', maxLength: 40, placeholder: 'Your own word, for example “Wake up”', ariaLabel: 'New wake word' })
    const teach = el('button', { type: 'submit' }, 'Teach him')
    const show = () => {
      const { wakeWords } = this.state().settings
      list.replaceChildren(...wakeWords.map((w) => el('li', {}, el('span', {}, `“${w.name}”`), el('button', { type: 'button', onclick: () => void this.change({ wakeWords: this.state().settings.wakeWords.filter((x) => x.name !== w.name) }).then(show) }, 'Remove'))))
      form.hidden = wakeWords.length >= 5
    }
    const tell = (text: string, good = false) => { status.textContent = text; status.className = good ? 'good' : '' }
    const form = el('form', { onsubmit: (event) => { event.preventDefault(); void record() } }, name, teach)
    const record = async () => {
      const word = name.value.trim()
      const { settings } = this.state()
      if (!word) { name.focus(); return }
      if (settings.muted) { tell('JARVIS is muted. Unmute him first, below.'); return }
      if (settings.wakeWords.some((w) => w.name.toLowerCase() === word.toLowerCase())) { tell('He already knows that word. Remove it first to teach it again.'); return }
      name.disabled = teach.disabled = true
      const samples: string[] = []
      let remark = ''
      for (let tries = 0; samples.length < 3 && tries < 9; tries++) {
        tell(`${remark}Say “${word}” now, the way you will call him (${samples.length + 1} of 3).`)
        const sample = await this.learn()
        remark = ''
        if (!box.isConnected || !this.dialog.open) { name.disabled = teach.disabled = false; return }
        if (sample === null) { remark = 'stop'; break }
        if (sample === 'timeout') remark = 'I heard nothing. '
        else if (sample === 'short') remark = 'That was too short or too long. Two or three syllables work best. '
        else if (samples.length && Math.min(...samples.map((s) => difference(s, sample))) > ALIKE) remark = 'That sounded different from before. '
        else { samples.push(sample); if (samples.length < 3) { tell('Good.'); await new Promise((r) => setTimeout(r, 500)) } }
      }
      name.disabled = teach.disabled = false
      if (samples.length < 3) { tell(remark === 'stop' ? 'The microphone is not available. Check that it is connected and allowed.' : 'He could not learn it. Try a longer word in a quiet room.'); return }
      const error = await this.change({ wakeWords: [...this.state().settings.wakeWords, { name: word, samples }], wakeWord: true })
      if (error) { tell(error); return }
      name.value = ''
      show()
      const on = this.dialog.querySelector<HTMLInputElement>('[data-check="wakeWord"]')
      if (on) on.checked = true
      tell(`Done. Close the settings and say “${word}”.`, true)
    }
    show()
    box.append(list, form, status, el('small', {}, 'He learns your voice, so others may need to teach him too. If he reacts too often, lower the sensitivity.'))
    return el('div', { className: 'row' }, el('span', {}, 'Your own words'), box)
  }

  private data(): HTMLElement {
    const message = el('p', { role: 'status' })
    const run = (action: 'save' | 'restore' | 'clear') => () => void this.api.backup(action).then((text) => { message.textContent = text })
    return el('section', { id: 'set-data' }, el('h2', {}, 'Your data'), el('p', {}, 'Memories, notes, tasks, reminders, workflows and conversation, in one file. Keys are never included.'),
      el('div', { className: 'buttons' }, el('button', { type: 'button', onclick: run('save') }, 'Save a backup'), el('button', { type: 'button', onclick: run('restore') }, 'Restore a backup'), el('button', { type: 'button', onclick: run('clear') }, 'Clear data')), message)
  }

  /** Refreshes the phone section when a phone was heard. */
  phoneSeen: () => void = () => {}

  private phone(): HTMLElement {
    const line = el('p', { role: 'status' })
    const picture = el('div')
    const pair = el('button', { type: 'button', onclick: () => void ask('pair') }, 'Pair iPhone')
    const off = el('button', { type: 'button', onclick: () => void ask('off') }, 'Switch off')
    const renew = twice('Lock out paired phones', () => void ask('renew'))
    renew.className = ''
    const far = el('p', { role: 'status' })
    const steps = el('p', {})
    const tail = el('button', { type: 'button', onclick: () => void ask('tailscale') }, 'Get Tailscale')
    const again = el('button', { type: 'button', onclick: () => void ask('status') }, 'Check again')
    const files = el('p', { role: 'status' })
    const send = el('button', { type: 'button', onclick: () => void ask('send') }, 'Send a file')
    const folder = el('button', { type: 'button', onclick: () => void ask('folder') }, 'Open received files')
    const unsend = el('button', { type: 'button', onclick: () => void ask('unsend') }, 'Do not send')
    const show = ({ status, code, away, waiting }: PhoneAnswer) => {
      files.textContent = waiting.length ? `Waiting for your iPhone: ${waiting.join(', ')}. Open JARVIS there.` : 'Up to 200 MB each. Files from your iPhone land in Downloads, in the folder JARVIS. Nothing is opened by itself.'
      unsend.hidden = !waiting.length
      send.disabled = !status.on
      far.textContent = { missing: 'Not set up. The phone only works on the same Wi-Fi.', 'signed-out': 'Tailscale is installed, but nobody is signed in on this computer.', off: 'Tailscale is installed, but not connected on this computer.', 'no-phone': 'This computer is ready. Your iPhone is not in your Tailscale network yet.', ready: away.phoneOnline ? 'Ready. Your iPhone can reach this computer from any network.' : 'Ready on this computer. Tailscale is not connected on your iPhone right now.' }[away.state]
      steps.textContent = { missing: 'Install Tailscale, which is free, here and on your iPhone. Then sign in to the same account on both.', 'signed-out': 'Open Tailscale and sign in. Use the same account on your iPhone.', off: 'Open Tailscale and connect it.', 'no-phone': 'Install Tailscale from the App Store on your iPhone and sign in to the same account.', ready: 'The phone learns the way by itself the next time it is connected at home. This computer must be on and awake, with JARVIS running.' }[away.state]
      tail.textContent = away.state === 'missing' ? 'Get Tailscale' : 'Open Tailscale'
      tail.hidden = away.state === 'ready' || away.state === 'no-phone'
      line.textContent = status.error ?? (!status.on ? 'Off. No phone can connect.' : status.lastSeen ? `On. Your iPhone was last heard at ${new Date(status.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'On. Waiting for your iPhone.')
      off.hidden = renew.hidden = !status.on
      pair.textContent = status.on ? 'Show the code' : 'Pair iPhone'
      if (!code) { picture.replaceChildren(); return }
      const ns = 'http://www.w3.org/2000/svg'
      const qr = document.createElementNS(ns, 'svg')
      qr.setAttribute('viewBox', `-4 -4 ${code.size + 8} ${code.size + 8}`)
      qr.setAttribute('class', 'qr')
      qr.setAttribute('role', 'img')
      qr.setAttribute('aria-label', 'Pairing code')
      const squares = document.createElementNS(ns, 'path')
      squares.setAttribute('d', code.path)
      qr.append(squares)
      const copy = el('button', { type: 'button', onclick: () => void this.api.phone('copy').then(() => { copy.textContent = 'Copied' }, () => { copy.textContent = 'Copying did not work' }) }, 'Copy the code as text')
      picture.replaceChildren(el('p', {}, 'On your iPhone, open JARVIS, then PC, and tap “Scan code”. Both must be on the same Wi-Fi, or connected with Tailscale. If Windows asks about the firewall, allow private networks.'), qr, el('div', { className: 'buttons' }, copy), el('p', {}, 'Whoever has this code can control this computer, so show it to nobody.'))
    }
    const ask = async (action: 'status' | 'pair' | 'renew' | 'off' | 'tailscale' | 'send' | 'folder' | 'unsend' | 'show') => { try { show(await this.api.phone(action)) } catch { line.textContent = 'That did not work. Please try again.' } }
    this.phoneSeen = () => { if (line.isConnected) void ask('status') }
    void ask('status')
    return el('section', { id: 'set-phone' }, el('h2', {}, 'iPhone'), el('p', {}, 'Your iPhone can control this computer and share memories, notes, tasks and reminders with it, while JARVIS is running here.'), line, picture, this.check('remote', 'Use my iPhone as a remote', 'Off until you allow it. The paired iPhone can then move the mouse, click and type here, like a touchpad and keyboard. Whoever holds your unlocked iPhone can do that too.'), el('div', { className: 'buttons' }, pair, off, renew), el('h3', {}, "The iPhone's screen"), el('p', {}, 'See it live in a window here, and send texts, links and commands to it. You start it on the iPhone yourself, and iOS shows a red sign meanwhile.'), el('div', { className: 'buttons' }, el('button', { type: 'button', onclick: () => void ask('show') }, 'Show my iPhone')), el('h3', {}, 'Files'), files, el('div', { className: 'buttons' }, send, folder, unsend), el('h3', {}, 'Away from home'), far, steps, el('div', { className: 'buttons' }, tail, again))
  }

  /** The user's own colours, with a preview on everything while they are chosen. */
  private themes(builtIn: HTMLElement[]): HTMLElement {
    const list = el('div', { className: 'swatches own' })
    const status = el('p', { role: 'status' })
    const name = el('input', { type: 'text', maxLength: 30, placeholder: 'Name of your theme', ariaLabel: 'Name of your theme' })
    const PARTS = { a: 'Main', b: 'Second', h: 'Highlight', bg: 'Background' } as const
    type Part = keyof typeof PARTS
    const inputs = Object.fromEntries(Object.keys(PARTS).map((p) => [p, el('input', { type: 'color', ariaLabel: `${PARTS[p as Part]} colour`, oninput: () => preview() })])) as Record<Part, HTMLInputElement>
    const sample = el('i', { className: 'sample' })
    const values = () => ({ a: inputs.a.value, b: inputs.b.value, h: inputs.h.value, bg: inputs.bg.value })
    const preview = () => paint(sample, 'arc', { id: 'my-preview', name: '', ...values() })
    const fill = (t: Pick<OwnTheme, Part>) => { for (const p of Object.keys(PARTS) as Part[]) inputs[p].value = t[p]; preview() }
    const show = () => {
      const { ownThemes, theme } = this.state().settings
      for (const b of builtIn) b.setAttribute('aria-pressed', String((b.firstElementChild as HTMLElement).dataset.t === theme))
      list.hidden = !ownThemes.length
      list.replaceChildren(...ownThemes.map((t) => {
        const colour = el('i')
        paint(colour, 'arc', t)
        const use = el('button', { type: 'button', onclick: () => void this.change({ theme: t.id }).then(() => { name.value = t.name; fill(t); show() }) }, colour, t.name)
        use.setAttribute('aria-pressed', String(theme === t.id))
        const drop = twice('Delete', () => void this.change({ ownThemes: this.state().settings.ownThemes.filter((x) => x.id !== t.id), ...(theme === t.id ? { theme: 'arc' } : {}) }).then(show))
        return el('div', {}, use, drop)
      }))
    }
    const save = async () => {
      const { ownThemes } = this.state().settings
      const called = name.value.trim() || `My theme ${ownThemes.length + 1}`
      const old = ownThemes.find((t) => t.name.toLowerCase() === called.toLowerCase())
      if (!old && ownThemes.length >= MAX_THEMES) { status.textContent = `You have ${MAX_THEMES} themes. Delete one first.`; return }
      const theme: OwnTheme = { id: old?.id ?? `my-${Math.random().toString(36).slice(2, 10).padEnd(6, '0')}`, name: called, ...values() }
      await this.change({ ownThemes: [...ownThemes.filter((t) => t.id !== theme.id), theme], theme: theme.id })
      status.textContent = `${called} is saved and in use.`
      show()
    }
    for (const b of builtIn) b.addEventListener('click', () => setTimeout(show, 150))
    fill(surprise())
    show()
    return el('div', { className: 'maker' }, el('h3', {}, 'Make your own'), list,
      el('div', { className: 'colours' }, sample, ...(Object.keys(PARTS) as Part[]).map((p) => el('label', {}, inputs[p], PARTS[p]))),
      el('div', { className: 'buttons' }, name, el('button', { type: 'button', onclick: () => fill(surprise()) }, 'Surprise me'), el('button', { type: 'button', onclick: () => void save() }, 'Save and use')),
      status, el('small', {}, 'Or describe it to JARVIS: “Make a theme like a sunset over Tokyo”. Colours that would be hard to read are adjusted.'))
  }

  private look(): HTMLElement {
    const swatches = Object.entries(THEMES).map(([value, name]) => {
      const colour = el('i', {})
      colour.dataset.t = value
      const button = el('button', { type: 'button', onclick: () => { void this.change({ theme: value }); for (const b of swatches) b.setAttribute('aria-pressed', String(b === button)) } }, colour, name)
      button.setAttribute('aria-pressed', String(this.state().settings.theme === value))
      return button
    })
    const minutes = el('input', { type: 'number', min: '1', max: '240', value: String(this.state().settings.focusMinutes), onchange: () => { const n = Math.round(Number(minutes.value)); if (n >= 1 && n <= 240) void this.change({ focusMinutes: n }); else minutes.value = String(this.state().settings.focusMinutes) } })
    const address = el('input', { type: 'text', maxLength: 40, value: this.state().settings.address, onchange: () => { if (address.value.trim()) void this.change({ address: address.value.trim() }) } })
    const city = el('input', { type: 'text', maxLength: 80, value: this.state().settings.city, onchange: () => void this.change({ city: city.value.trim() }) })
    return el('section', { id: 'set-general' }, el('h2', {}, 'General'),
      this.language(), row('How to address you', address), row('City for the weather', city), row('Focus session, minutes', minutes),
      el('h3', {}, 'Colours'), el('div', { className: 'swatches' }, ...swatches), this.themes(swatches),
      this.check('dailyBriefing', 'Daily briefing', 'Spoken once a day, when you first start JARVIS or unlock the computer. It needs no AI key.'),
      this.check('screen', 'May look at the screen', 'When you ask about your screen, he watches it live for a few minutes. Your chosen AI gets pictures only when you ask, or while he waits for something you named. Nothing is stored. Your paired iPhone can show this screen live too.'),
      ...(this.state().platform === 'win32' ? [this.check('control', 'May control the computer', 'He can use the windows of other programs for you: click, type and press keys. What such a window shows then goes to your chosen AI. He asks before he sends, deletes or presses Enter, and never types into a terminal.')] : []),
      this.spare(),
      ...(this.state().platform === 'win32' ? [this.check('guard', 'Warn me when memory runs short', 'He says which programs use the most, and you can close them there.')] : []),
      this.check('clips', 'Remember what I copy', 'Kept for 7 days, encrypted, on this computer only. No AI sees it. Passwords and codes are left out when he recognises them. Switching this off deletes the list.'),
      this.check('subtitles', 'Subtitles'), this.slide('animationIntensity', 'Animation intensity', 1.5),
      this.check('openAtLogin', 'Start at login', this.state().packaged ? '' : 'Takes effect in the installed app.'),
      el('div', { className: 'buttons' }, el('button', { type: 'button', onclick: () => this.api.editPersonality() }, 'Edit personality'), el('button', { type: 'button', onclick: () => void this.tour((done) => { if (done) this.api.toured(true) }) }, 'Show the welcome tour')))
  }

}

export function toAccelerator(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, platform: string): string | null {
  const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d{1,2}$/.test(e.code) ? e.code : e.code === 'Space' ? 'Space' : null
  if (!key) return null
  const mac = platform === 'darwin'
  const modifiers = [(mac ? e.metaKey : e.ctrlKey) && 'CommandOrControl', mac ? e.ctrlKey && 'Control' : e.metaKey && 'Super', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean)
  // A plain letter as a global shortcut would block typing everywhere.
  if (!/^F\d/.test(key) && !modifiers.some((m) => m !== 'Shift')) return null
  return [...modifiers, key].join('+')
}
