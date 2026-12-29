import { groupOf } from './groups'
import { doneOn, recent, streak, type Habit } from '../../shared/habits'
import { locale } from './lang'
import { LANG_CODES, langName, type Lang } from '../../shared/languages'
import { PERSONALITIES, PRESETS, togglePreset, type Personality } from '../../shared/style'
import { fillStep, IDEAS, STEPS } from '../../shared/shortcuts'
import { occursOn, REPEAT_NAMES, type Repeat } from '../../shared/repeat'
import { type Change, type Clip, type JarvisApi, type MapStory, type Schedule, type ServiceCard, type Settings, type Snapshot, type UpdateStatus } from '../../shared/types'
import { el, svg, twice } from './dom'
import { icon } from './icons'
import { APP_GROUPS, APPS, type AppInfo } from '../../shared/apps'
import { FILE_KINDS, type FileQuery, type Finding, type Project } from '../../shared/types'
import { readFind } from '../../shared/finder'
import { sayThen, sayWhen, type Rule } from '../../shared/rules'
import { compared, week } from '../../shared/weekly'
import type { World } from './world'
import type { LiveName } from '../../shared/live'
import { dayKey, findApp, ranked, setLimit, short, together, total, type UsageLog } from '../../shared/usage'
import { MemoryMap } from './map'
import { READABLE, readFile } from './reader'

export const VIEWS = ['home', 'core', 'agents', 'projects', 'apps', 'files', 'report', 'tasks', 'calendar', 'memory', 'talks', 'notes', 'documents', 'interpreter', 'tools', 'workflows', 'alerts', 'system', 'time', 'clips', 'weather', 'map', 'search'] as const
export type ViewName = (typeof VIEWS)[number]
type Tab = Exclude<ViewName, 'home'>

const TITLES: Record<Tab, string> = { core: 'AI and voice', agents: 'Agents', projects: 'Projects', apps: 'Connect apps', files: 'Files', report: 'Weekly report', tasks: 'Tasks', calendar: 'Calendar', memory: 'Memory', talks: 'Conversations', notes: 'Notes', documents: 'Documents', interpreter: 'Interpreter', tools: 'Tools', workflows: 'Shortcuts', alerts: 'Alerts', system: 'This computer', time: 'Screen time', clips: 'Clipboard', weather: 'Weather', map: 'Map', search: 'Search' }

interface Host {
  api: JarvisApi
  /** Same strings as the data-act attributes of the interface. */
  act: (act: string) => void
  ask: (text: string) => void
  notice: (text: string) => void
  update: () => UpdateStatus
  services: () => ServiceCard[]
  settings: () => Settings
  set: (patch: Partial<Settings>) => Promise<void>
}
const day = (ms: number) => new Date(ms).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
const moment = (ms: number) => new Date(ms).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
const two = (n: number) => String(n).padStart(2, '0')
const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`

const button = (label: string, onclick: () => void, className = '') => el('button', { type: 'button', className, onclick }, label)
const item = (main: Node | string, small: string, ...actions: Node[]) => el('li', {}, el('div', { className: 'grow' }, el('b', { translate: false }, main), ...(small ? [el('small', {}, small)] : [])), ...actions)
/** The same, for a title that is JARVIS's own text. */
const fixed = (main: string, small: string, ...actions: Node[]) => { const row = item(main, small, ...actions); row.querySelector('b')!.translate = true; return row }
const choose = (label: string, options: Record<string, string>) => el('select', { ariaLabel: label }, ...Object.entries(options).map(([value, text]) => el('option', { value }, text)))
const COMMANDS: [string, string, string][] = [
  ['Start or stop a focus session', 'Command', 'focus'], ['Quiet mode', 'Command', 'quiet'], ['Mute or unmute JARVIS', 'Command', 'mute'], ['Shrink to the small orb', 'Command', 'window:mini'], ['Read my briefing', 'Command', 'briefing'], ['Evening review', 'Command', 'review'], ['Read my weekly report', 'Command', 'week'], ['Why is my computer slow?', 'Command', 'view:system:look'], ['Find a file', 'Command', 'view:files'], ['Connect an app', 'Command', 'view:apps'], ['Change his personality', 'Command', 'view:memory'], ['Ask about a document', 'Command', 'view:documents'], ['Interpret between two languages', 'Command', 'view:interpreter'],
  ['Hear the weather', 'Command', 'weather'], ['Change the colour theme', 'Command', 'settings:general'], ['Back up, restore or clear my data', 'Command', 'settings:data'], ['Full screen', 'Command', 'fullscreen']
]
const skyIcon = (sky: string) => /thunder/.test(sky) ? 'cloud-lightning' : /snow/.test(sky) ? 'cloud-snow' : /rain|drizzle|shower/.test(sky) ? 'cloud-rain' : /fog/.test(sky) ? 'cloud-fog' : /partly/.test(sky) ? 'cloud-sun' : /overcast/.test(sky) ? 'cloud' : 'sun'
const HISTORY = 150
const empty = (text: string) => el('li', { className: 'empty' }, text)

/** The tabs. Each has a fixed part, such as a form, and a part that is redrawn whenever its data changes. */
export class Views {
  current: ViewName = 'home'
  private data: Snapshot | null = null
  private draw: (d: Snapshot) => void = () => {}
  private month = new Date()
  private picked = Date.now()
  private query = ''
  private readonly history: { cpu: number; ram: number }[] = []
  private drawGraphs: () => void = () => {}
  /** What the map shows. It stays until the next story. */
  story: MapStory | { ids: string[] } | { live: LiveName[] } | null = null
  private atlas: World | null = null
  constructor(private readonly root: HTMLElement, private readonly host: Host) {}

  close(): void { this.current = 'home'; this.leave() }
  private leave(): void { this.atlas?.remove(); this.atlas = null; delete this.root.dataset.view }

  async open(name: Tab, detail = ''): Promise<void> {
    this.current = name
    this.data = await this.host.api.snapshot()
    if (this.current !== name) return
    this.leave()
    this.root.dataset.view = name
    const body = el('div', { className: 'body' })
    const group = groupOf(name)
    const parts = group && group.parts.length > 1 ? [el('div', { className: 'parts' }, ...group.parts.map((p) => { const b = button(TITLES[p as Tab], () => this.host.act(`view:${p}`)); if (p === name) b.setAttribute('aria-current', 'page'); return b }))] : []
    this.root.replaceChildren(el('h2', {}, group?.label ?? TITLES[name]), ...parts, button('Home', () => this.host.act('view:home'), 'back'), body)
    this.root.ariaLabel = TITLES[name]
    this.draw = name === 'search' ? this.found(body) : this[name](body, detail)
    this.draw(this.data)
  }
  async refresh(): Promise<void> {
    if (this.current === 'home') return
    this.data = await this.host.api.snapshot()
    this.draw(this.data)
  }
  search(query: string): void {
    this.query = query
    if (this.current !== 'search') void this.open('search')
    else if (this.data) this.draw(this.data)
  }
  /** Opens the best match, or asks JARVIS when nothing matches. */
  searchEnter(): void {
    const first = this.root.querySelector<HTMLButtonElement>('.results button')
    if (first) first.click()
    else if (this.query.trim()) this.host.ask(this.query.trim())
  }

  private async change(change: Change): Promise<boolean> {
    try {
      const { snapshot, error } = await this.host.api.change(change)
      this.data = snapshot
      this.draw(snapshot)
      if (error) this.host.notice(error)
      return !error
    } catch {
      this.host.notice('That could not be saved. It may be too long.')
      return false
    }
  }
  private form(fields: HTMLElement[], label: string, submit: () => Promise<boolean>): HTMLFormElement {
    const form = el('form', { onsubmit: (event) => { event.preventDefault(); void submit().then((ok) => { if (ok) { form.reset(); (fields[0] as HTMLInputElement).focus() } }) } }, ...fields, el('button', { type: 'submit', className: 'main' }, label))
    return form
  }
  private input(placeholder: string, type = 'text', max = 300): HTMLInputElement {
    return el('input', { type, placeholder, ariaLabel: placeholder, ...(type === 'text' ? { maxLength: max } : {}) })
  }

  private core(body: HTMLElement): (d: Snapshot) => void {
    const services = el('ul')
    const counts = el('ul')
    const others = el('ul')
    const meter = el('ul', { className: 'limits' }), stand = el('p')
    body.append(el('div', { className: 'columns' }, el('div', {}, el('h3', {}, 'In use now'), services, el('h3', {}, 'Limits today'), stand, meter, el('div', { className: 'bar' }, button('Choose AI and voice', () => this.host.act('settings:keys'), 'main'), button('Edit personality', () => this.host.api.editPersonality())), el('h3', {}, 'What he can draw on'), counts), el('div', {}, el('h3', {}, 'Switch with one click'), others)))
    return (d) => {
      const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      stand.textContent = d.standIn ? `${d.standIn} is standing in until the limit is over.` : ''
      stand.hidden = !d.standIn
      meter.replaceChildren(...(d.limits.length ? d.limits.map((l) => {
        const row = item(`${l.service}, ${l.model}`, l.back ? `Limit reached until ${time(l.back)}` : l.left !== null && l.most ? `${l.left} of ${l.most} requests left` : l.requests ? `${l.requests} requests today, no limit reported` : 'Not used today'), part = l.back ? 0 : l.left !== null && l.most ? l.left / l.most : 1
        const bar = el('i', { className: part < 0.15 ? 'low' : '' }); bar.style.setProperty('--part', String(part)); row.append(bar, el('small', {}, `${l.tokens >= 1000 ? `${Math.round(l.tokens / 1000)}k` : l.tokens} tokens`)); return row
      }) : [empty('Ask him something, and the services say how much is left.')]))
      services.replaceChildren(...d.models.map((m) => item(m.name, m.model)))
      others.replaceChildren(...this.host.services().slice(0, 7).map((s) => { const row = item(s.name, s.state, button(s.on ? 'Use' : s.id === 'jarvis' ? 'Download' : 'Add key', () => this.host.act(`service:${s.id}`))); row.className = s.on ? 'green' : ''; row.prepend(el('i', { className: 'dot' })); if (s.on) (row.firstChild as HTMLElement).dataset.state = 'done'; return row }))
      counts.replaceChildren(
        fixed(`${d.memories.length} memories`, 'Used in every answer', button('Open', () => this.host.act('view:memory'))),
        fixed(`${d.tools.filter((t) => t.on).length} of ${d.tools.length} tools switched on`, 'What he can do on this computer', button('Open', () => this.host.act('view:tools'))),
        fixed(`${d.conversation.length} lines of conversation`, 'The most recent ones are used as context', button('Open', () => this.host.act('view:talks'))))
    }
  }

  private agents(body: HTMLElement, detail: string): (d: Snapshot) => void {
    let picked = detail || 'coding'
    const list = el('ul', { className: 'pick' })
    const title = el('h3')
    const about = el('p')
    const task = el('textarea', { rows: 3, maxLength: 4000, ariaLabel: 'Task for this agent' })
    const run = el('button', { type: 'submit', className: 'main' }, 'Start')
    const stop = button('Stop', () => void this.change({ do: 'agent.stop', id: picked }))
    const result = el('pre')
    const made = el('div', { className: 'bar' })
    const live = el('canvas', { className: 'live-build', ariaLabel: 'What it is building', hidden: true })
    let drawn = ''
    const form = el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      if (task.value.trim()) void this.change({ do: 'agent.run', id: picked, task: task.value.trim() }).then((ok) => { if (ok) task.value = '' })
    } }, task, el('div', { className: 'bar' }, run, stop))
    body.append(el('div', { className: 'columns side' }, list, el('div', {}, title, about, form, live, made, result)))
    const draw = (d: Snapshot) => {
      const names = { standby: 'Standby', working: 'Working', done: 'Finished', failed: 'Did not finish' }
      list.replaceChildren(...d.agents.map((a) => el('li', { className: a.id === picked ? 'on' : '' }, button(a.name, () => { picked = a.id; draw(this.data!) }), el('small', {}, names[a.status]))))
      const a = d.agents.find((x) => x.id === picked)!
      title.textContent = a.name
      about.textContent = a.description
      task.placeholder = `For example: ${a.example}`
      const builds = a.id === 'coding' || a.id === 'team', busy = a.status === 'working'
      run.disabled = busy && !builds
      run.textContent = busy && builds ? 'Tell it' : 'Start'
      if (busy && builds) task.placeholder = 'Tell it something while it works, for example: make it blue'
      const p = builds ? d.projects.find((x) => x.name === a.folder) : undefined
      live.hidden = !p?.cover
      if (p && drawn !== `${p.name} ${p.cover}`) { drawn = `${p.name} ${p.cover}`; void this.cover(p, live) }
      stop.hidden = a.status !== 'working'
      const html = a.files.some((f) => /\.html?$/i.test(f))
      made.hidden = a.status === 'working' || !a.files.length
      made.replaceChildren(...(html ? [button('Open what it built', () => this.host.api.openProject(a.id, true))] : []), button('Open the folder', () => this.host.api.openProject(a.id, false)))
      const files = a.files.length ? `Files in ${a.folder}: ${a.files.join(', ')}\n\n` : ''
      const tools = a.steps.length ? `Tools used: ${[...new Set(a.steps)].join(', ').replaceAll('_', ' ')}\n\n` : ''
      result.textContent = a.task ? `Task: ${a.task}\n${a.at ? `${moment(a.at)}\n` : ''}${tools}${files}${a.status === 'working' ? 'Working on it…' : a.result}` : 'Nothing yet. Give this agent a task and it works in the background.'
    }
    return draw
  }

  private readonly covers = new Map<string, { cover: number; picture: ImageBitmap }>()
  /** Draws the picture of a project. False when it has none. */
  private async cover(p: Project, on: HTMLCanvasElement): Promise<boolean> {
    const old = this.covers.get(p.name)
    let picture = old?.picture
    if (!old || old.cover !== p.cover) {
      const jpeg = await this.host.api.projectCover(p.name)
      if (jpeg) { picture = await createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' })); this.covers.set(p.name, { cover: p.cover, picture }) }
    }
    if (!picture) return false
    on.width = picture.width
    on.height = picture.height
    on.getContext('2d')!.drawImage(picture, 0, 0)
    return true
  }

  /** Everything the agents have built. */
  private projects(body: HTMLElement): (d: Snapshot) => void {
    const grid = el('ul', { className: 'gallery' })
    let changing = ''
    body.append(el('p', {}, 'Everything the Coding Agent and the Agent Team have built. It lies in Documents, in the folder JARVIS Projects.'), grid)
    const cards = new Map<string, { key: string; card: HTMLElement }>()
    const draw = (d: Snapshot) => {
      const building = d.agents.filter((a) => a.status === 'working').map((a) => a.folder)
      const busy = d.agents.find((a) => (a.id === 'coding' || a.id === 'team') && a.status === 'working')
      grid.replaceChildren(...(d.projects.length ? d.projects.map((p) => {
        const now = building.includes(p.name), key = [p.at, p.cover, p.files, p.undo, now, !!busy, changing === p.name].join()
        const old = cards.get(p.name)
        if (old?.key === key) return old.card
        const picture = el('canvas', { hidden: true })
        if (p.page) void this.cover(p, picture).then((there) => { picture.hidden = !there })
        const wish = el('input', { type: 'text', maxLength: 1000, placeholder: 'What should be different?', ariaLabel: `Change ${p.name}` })
        const form = el('form', { hidden: changing !== p.name, onsubmit: (event) => { event.preventDefault(); if (!wish.value.trim()) return; void this.change({ do: 'agent.run', id: now ? busy!.id : 'coding', task: now ? wish.value.trim() : `Change the existing project "${p.name}": ${wish.value.trim()}` }).then((ok) => { if (ok) { changing = ''; this.host.act(`agent:${now ? busy!.id : 'coding'}`) } }) } }, wish, el('button', { type: 'submit', className: 'main' }, now ? 'Tell it' : 'Change it'))
        const card = el('li', { className: now ? 'now' : '' }, el('div', { className: 'shot' }, picture), el('b', { translate: false }, p.name), el('small', {}, now ? 'Being built right now' : `${p.files} ${p.files === 1 ? 'file' : 'files'}, ${moment(p.at)}`),
          el('div', { className: 'bar' }, ...(p.page ? [button('Open', () => this.host.api.openFolder(p.name, true), 'main')] : []), button('Change', () => { changing = changing === p.name ? '' : p.name; draw(this.data!); grid.querySelector<HTMLInputElement>('form:not([hidden]) input')?.focus() }), ...(p.undo && !now ? [twice('Undo', () => void this.change({ do: 'project.undo', id: p.name }).then((ok) => { if (ok) this.host.notice('It is as it was before the last change. Press Undo again to go back.') }), `Undo the last change of ${p.name}`)] : []), button('Folder', () => this.host.api.openFolder(p.name, false)), ...(now ? [] : [twice('Delete', () => void this.change({ do: 'project.delete', id: p.name }).then((ok) => { if (ok) this.host.notice('It is in the Recycle Bin. You can still get it back there.') }), `Delete ${p.name}`)])), form)
        cards.set(p.name, { key, card })
        return card
      }) : [empty('Nothing here yet. Say “Build me a snake game”, and it appears here.')]))
    }
    return draw
  }

  /** Gmail, YouTube, Spotify and the rest, each with the steps to get its key. */
  private apps(body: HTMLElement, detail: string): (d: Snapshot) => void {
    let open = detail, shown = ''
    const look = this.input('Find an app', 'text', 40), all = el('div')
    const said = el('p', { role: 'status' })
    const form = (a: AppInfo): HTMLElement => {
      const inputs = a.fields.map((f) => { const i = this.input(f.label, f.secret ? 'password' : 'text', 2000); i.autocomplete = 'off'; i.spellcheck = false; return [f, i] as const })
      const wrong = el('p', { role: 'status' }), go = el('button', { type: 'submit', className: 'main' }, 'Connect')
      return el('form', { className: 'stack', onsubmit: (event) => {
        event.preventDefault()
        go.disabled = true
        wrong.textContent = a.id === 'spotify' ? 'Answer in the browser…' : 'Trying it…'
        void this.host.api.connectApp(a.id, Object.fromEntries(inputs.map(([f, i]) => [f.id, i.value]))).then((why) => { go.disabled = false; wrong.textContent = why ?? ''; if (why) return; for (const [, i] of inputs) i.value = ''; open = ''; this.host.notice(`${a.name} is connected. Try: “${a.example}”.`) })
      } }, el('p', {}, a.steps), el('div', { className: 'bar' }, button('Open the page', () => this.host.api.appHelp(a.id))), ...inputs.map(([f, i]) => el('label', {}, el('small', {}, f.optional ? `${f.label} (optional)` : f.label), i)), wrong, el('div', { className: 'bar' }, go, button('Cancel', () => { open = ''; draw(this.data!, true) })))
    }
    const draw = (d: Snapshot, force = false) => {
      const key = [d.apps.join(), open, look.value].join('|')
      // What is being typed must not disappear when something else changes.
      if (!force && key === shown) return
      shown = key
      const words = look.value.trim().toLowerCase(), fit = APPS.filter((a) => !words || `${a.name} ${a.about} ${a.words?.join(' ') ?? ''}`.toLowerCase().includes(words))
      all.replaceChildren(...APP_GROUPS.flatMap((g) => { const some = fit.filter((a) => a.group === g); return some.length ? [el('h3', {}, g), el('ul', { className: 'connect' }, ...some.map((a) => {
        const on = d.apps.includes(a.id)
        return el('li', { className: open === a.id ? 'open' : on ? 'on' : '' }, el('div', { className: 'linked' }, el('b', { translate: false }, a.name), el('small', {}, a.about), ...(on ? [el('small', { className: 'try' }, el('span', {}, 'Say:'), ' ', el('q', { translate: false }, a.example))] : [])),
          el('div', { className: 'bar' }, ...(on ? [button('Try it', () => { said.textContent = 'One moment…'; void this.host.api.tryApp(a.id).then((t) => { said.textContent = ''; this.host.notice(t) }) }, 'main'), twice('Disconnect', () => void this.host.api.disconnectApp(a.id), `Disconnect ${a.name}`)] : open === a.id ? [] : [button('Connect', () => { open = a.id; draw(this.data!, true); all.querySelector<HTMLInputElement>('form input')?.focus() }, 'main')])), ...(open === a.id && !on ? [form(a)] : []))
      }))] : [] }))
      if (!all.children.length) all.append(empty('No app fits. The webhook reaches thousands of others.'))
    }
    look.oninput = () => draw(this.data!)
    body.append(el('p', {}, 'Your keys stay on this computer, encrypted. JARVIS asks you before he sends anything in your name.'), look, said, all)
    return draw
  }

  /** Finds the user's own files by name, kind and age. */
  private files(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const words = this.input('Words from the name, or “the PDF I downloaded yesterday”', 'text', 100)
    const kind = choose('Kind', { '': 'Any kind', pdf: 'PDF', document: 'Document', picture: 'Picture', video: 'Video', music: 'Music', archive: 'Zip archive', program: 'Program', folder: 'Folder' })
    const days = choose('Age', { '': 'Any time', 1: 'Today', 2: 'Since yesterday', 7: 'The last 7 days', 31: 'The last 31 days', 365: 'The last year' })
    const said = el('p', { role: 'status' }), list = el('ul')
    let asked = 0
    const size = (n: number) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`
    const act = (what: 'open' | 'show' | 'phone', id: string) => void this.host.api.file(what, id).then((text) => { if (text) this.host.notice(text) })
    const look = async (query: FileQuery) => {
      const turn = ++asked
      said.textContent = 'Looking…'
      const found = await this.host.api.findFiles(query).catch(() => [])
      if (turn !== asked) return
      said.textContent = found.length ? `${found.length}${found.length === 40 ? ' or more' : ''} found` : 'Nothing found. Try fewer words, or another age.'
      list.replaceChildren(...found.map((f) => item(f.name, `${f.folder}, ${moment(f.at)}${f.size ? `, ${size(f.size)}` : ''}`, button('Open', () => act('open', f.id), 'main'), button('Show', () => act('show', f.id)), ...(f.size ? [button('To iPhone', () => act('phone', f.id))] : []))))
    }
    const go = () => {
      const typed = words.value.trim(), read = readFind(typed) ?? readFind(`find ${typed}`)
      void look({ words: typed, ...(kind.value ? { kind: kind.value as (typeof FILE_KINDS)[number] } : {}), ...(days.value ? { days: Number(days.value) } : {}), ...(read && !kind.value && !days.value ? read : {}) })
    }
    body.append(el('form', { onsubmit: (event) => { event.preventDefault(); go() } }, words, kind, days, el('button', { type: 'submit', className: 'main' }, 'Find')), said, list, el('p', {}, 'He looks in Desktop, Documents, Downloads, Pictures, Videos and Music. Only names, sizes and dates, never what is inside.'))
    if (detail) { try { const q = JSON.parse(detail) as FileQuery; words.value = q.words; kind.value = q.kind ?? ''; days.value = String(q.days ?? ''); void look(q) } catch { /* Then the user types. */ } } else words.focus()
    return () => {}
  }

  /** The last seven days beside the seven before. */
  private report(body: HTMLElement): (d: Snapshot) => void {
    const tiles = el('div', { className: 'tiles' }), days = el('div', { className: 'seven' }), apps = el('ul'), done = el('ul')
    body.append(el('div', { className: 'bar' }, button('Read it to me', () => this.host.act('week'), 'main')), tiles, el('h3', {}, 'Day by day'), days, el('div', { className: 'columns' }, el('div', {}, el('h3', {}, 'Most used'), apps), el('div', {}, el('h3', {}, 'Finished tasks'), done)))
    return (d) => {
      const w = week({ now: Date.now(), todos: d.todos, habits: d.habits, focus: d.focusLog, usage: d.usage })
      const tile = (label: string, value: string, small: string) => el('div', {}, el('small', {}, label), el('strong', {}, value), el('small', {}, small || 'The first week'))
      tiles.replaceChildren(tile('Screen time', w.screen[0] >= 60 ? short(w.screen[0]) : 'Not counted', w.screen[0] >= 60 ? compared(w.screen) : 'Switch it on in the Screen time tab'), tile('Finished tasks', String(w.tasks[0]), compared(w.tasks)), tile('Habits kept', w.habits[0] === null ? 'None yet' : `${w.habits[0]}%`, w.habits[0] === null ? 'Add one in the Tasks tab' : w.habits[1] === null ? '' : `${w.habits[1]}% the week before`), tile('Focus', short(w.focus[0] * 60), compared(w.focus)))
      const most = Math.max(3600, ...w.days.map((x) => x.screen))
      days.replaceChildren(...w.days.map((x) => { const name = new Date(`${x.key}T12:00:00`).toLocaleDateString(document.documentElement.lang || 'en', { weekday: 'short' }), bar = el('i'); bar.style.height = `${Math.max(2, 100 * x.screen / most)}%`; return el('div', { title: `${name}: ${short(x.screen)}` }, el('span', {}, bar), el('b', { translate: false }, name), el('small', { translate: false }, x.screen >= 60 ? short(x.screen) : '–'), el('small', {}, `${x.tasks} ${x.tasks === 1 ? 'task' : 'tasks'}`)) }))
      apps.replaceChildren(...(w.top.length ? w.top.map((a) => item(a.app, short(a.seconds))) : [empty('Nothing counted yet.')]))
      done.replaceChildren(...(w.finished.length ? w.finished.toReversed().map((t) => item(t, '')) : [empty('No finished tasks this week.')]))
    }
  }

  private tasks(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const text = this.input('New task', 'text', 2000)
    const due = this.input('Due date (optional)', 'date')
    const list = el('ul')
    body.append(this.form([text, due], 'Add task', async () => !!text.value.trim() && this.change({ do: 'todo.add', text: text.value.trim(), ...(due.value ? { dueAt: new Date(`${due.value}T23:59:00`).getTime() } : {}) })), list)
    if (detail) text.focus()
    const habit = this.input('New habit, for example “Drink water”', 'text', 80)
    const habits = el('ul', { className: 'habits' })
    body.append(el('h3', {}, 'Habits'), this.form([habit], 'Track it', async () => habit.value.trim().length > 1 && this.change({ do: 'habit.add', text: habit.value.trim() })), habits,
      el('div', { className: 'bar' }, button('Evening review', () => this.host.act('review')), el('small', {}, 'Or say “I drank water”, and he ticks it off.')))
    return (d) => {
      const now = Date.now()
      habits.replaceChildren(...(d.habits.length ? d.habits.map((h) => this.habit(h, now)) : [empty('No habits yet. Add one above, or say “Track a habit called drink water”.')]))
      const rows = d.todos.toSorted((a, b) => Number(a.done) - Number(b.done) || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || b.createdAt - a.createdAt)
      list.replaceChildren(...(rows.length ? rows.map((t) => {
        const box = el('input', { type: 'checkbox', checked: t.done, ariaLabel: `Done: ${t.text}`, onchange: () => void this.change({ do: 'todo.set', id: t.id, done: box.checked }) })
        const late = !t.done && !!t.dueAt && t.dueAt < now
        const row = item(t.text, t.dueAt ? `${late ? 'Overdue since' : 'Due'} ${day(t.dueAt)}` : '', twice('Delete', () => void this.change({ do: 'todo.delete', id: t.id }), `Delete ${t.text}`))
        row.prepend(box)
        row.className = `${t.done ? 'done' : ''} ${late ? 'late' : ''}`
        return row
      }) : [empty('Nothing to do. Add a task above, or ask JARVIS to.')]))
    }
  }

  private habit(h: Habit, now: number): HTMLElement {
    const today = doneOn(h, now)
    const days = streak(h, now)
    const row = item(h.text, days ? `${days} ${days === 1 ? 'day' : 'days'} in a row` : 'Not started yet', this.chart(h, now),
      button(today ? (today > 1 ? `Done ${today}×` : 'Done today') : 'Done', () => void this.change({ do: 'habit.log', id: h.id, by: 1 }), today ? 'on' : 'main'))
    const undo = button('Undo', () => void this.change({ do: 'habit.log', id: h.id, by: -1 }), 'quiet')
    undo.disabled = !today
    row.append(undo, twice('Delete', () => void this.change({ do: 'habit.delete', id: h.id }), `Delete ${h.text}`))
    return row
  }
  /** The last two weeks, one bar for each day. */
  private chart(h: Habit, now: number): HTMLElement {
    const days = recent(h, now)
    const most = Math.max(1, ...days.map((d) => d.count))
    const chart = el('span', { className: 'fortnight', role: 'img', ariaLabel: `Done on ${days.filter((d) => d.count).length} of the last 14 days` })
    chart.append(...days.map((d) => { const bar = el('i', { title: `${new Date(`${d.day}T12:00`).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.count || 'not done'}` }); bar.style.height = `${d.count ? 35 + 65 * d.count / most : 12}%`; bar.className = d.count ? 'on' : ''; return bar }))
    return chart
  }

  private documents(body: HTMLElement): (d: Snapshot) => void {
    const pick = el('input', { type: 'file', accept: READABLE, hidden: true, ariaLabel: 'Document', onchange: () => { const file = pick.files?.[0]; pick.value = ''; if (file) void this.openFile(file) } })
    const now = el('h3')
    const about = el('p')
    const question = this.input('Ask about this document', 'text', 1000)
    const ask = this.form([question], 'Ask', async () => { const text = question.value.trim(); if (!text) return false; this.host.act(`document:${text}`); return true })
    const close = button('Close it', () => void this.host.api.document(null))
    const quick = el('div', { className: 'bar' }, ...['Summarise it', 'What are the most important points?', 'Is there anything I have to do?'].map((q) => button(q, () => this.host.act(`document:${q}`))))
    const list = el('ul', { className: 'talk' })
    this.reading = el('p', { role: 'status' })
    body.append(el('div', { className: 'bar' }, button('Open a document', () => pick.click(), 'main'), close, pick), this.reading, now, about, ask, quick, list)
    return (d) => {
      const doc = d.document
      for (const part of [ask, quick, close]) part.hidden = !doc
      now.textContent = doc?.name ?? 'No document is open'
      about.textContent = doc ? `${doc.pages === 1 ? 'One page' : `${doc.pages} pages`}${doc.scanned ? `, of which I look at ${doc.scanned} as ${doc.scanned === 1 ? 'a picture' : 'pictures'}` : ''}. It stays open until you close it or quit JARVIS. The parts needed for an answer go to the AI you picked.`
        : 'Open a PDF, a photo of a page or a text file, or drop one anywhere on this window. It is read on this computer. Only when you ask something do the parts needed go to the AI you picked.'
      list.replaceChildren(...(doc ? d.conversation.slice(-6).toReversed().map((l) => { const row = item(l.content, l.role === 'user' ? 'You' : 'JARVIS'); row.className = l.role; return row }) : []))
    }
  }
  private reading: HTMLElement | null = null
  /** From the button, or dropped on the window. */
  async openFile(file: File): Promise<void> {
    if (this.current !== 'documents') { this.host.act('view:documents'); await new Promise((done) => setTimeout(done, 300)) }
    const tell = (text: string) => { if (this.reading) this.reading.textContent = text }
    try {
      tell(`Reading ${file.name}…`)
      const doc = await readFile(file, (part) => tell(`Reading ${file.name}, ${Math.round(part * 100)}%`))
      if (!doc.images.length && !doc.pages.some((p) => p.trim())) throw new Error('I found nothing to read in that file.')
      await this.host.api.document(doc)
      tell('')
    } catch (error) { tell(error instanceof Error ? error.message.replace(/^Error invoking.*?: /, '') : 'That file cannot be read.') }
  }

  private interpreter(body: HTMLElement): (d: Snapshot) => void {
    const names = Object.fromEntries(LANG_CODES.map((c) => [c, langName(c)]))
    const [first, second] = [choose('First language', names), choose('Second language', names)]
    ;[first.value, second.value] = this.host.settings().languages
    const pair = (): [Lang, Lang] => [first.value as Lang, second.value as Lang]
    const toggle = button('Start', () => {
      if (this.data?.interpreting) { this.host.api.interpret(null); return }
      if (first.value === second.value) { this.host.notice('Choose two different languages.'); return }
      this.host.api.interpret(pair())
      this.host.act('talk')
    }, 'main')
    const save = () => { if (first.value !== second.value) { void this.host.set({ languages: pair() }); if (this.data?.interpreting) this.host.api.interpret(pair()) } }
    first.onchange = second.onchange = save
    const state = el('p', { role: 'status' })
    const list = el('ul', { className: 'talk' })
    body.append(el('div', { className: 'bar' }, first, el('span', {}, 'and'), second, toggle), state, list)
    return (d) => {
      toggle.textContent = d.interpreting ? 'Stop' : 'Start'
      state.textContent = d.interpreting ? `I translate everything said in ${langName(d.interpreting[0])} into ${langName(d.interpreting[1])}, and the other way round. After each sentence I listen again. Say “stop interpreting” to end it.`
        : 'Put the microphone between two people. I hear which language is spoken and say it in the other one. It needs an AI key and a voice that speaks both languages.'
      list.replaceChildren(...(d.interpreting ? d.conversation.slice(-12).toReversed().map((l) => { const row = item(l.content, l.role === 'user' ? 'Heard' : 'Translated'); row.className = l.role; return row }) : []))
    }
  }

  private calendar(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const title = el('h3')
    const grid = el('div', { className: 'month' })
    const chosen = el('h3')
    const list = el('ul')
    const text = this.input('Remind me to…')
    const time = el('input', { type: 'time', ariaLabel: 'Time' })
    const next = new Date(Date.now() + 3_600_000)
    const repeat = choose('Repeat', { '': 'Once', ...REPEAT_NAMES })
    const reset = () => { time.defaultValue = `${two(next.getHours())}:00` }
    reset()
    const move = (by: number) => { this.month = by ? new Date(this.month.getFullYear(), this.month.getMonth() + by, 1) : new Date(); if (!by) this.picked = Date.now(); draw(this.data!) }
    body.append(el('div', { className: 'columns calendar' },
      el('div', {}, el('div', { className: 'bar' }, title, button('‹', () => move(-1)), button('Today', () => move(0)), button('›', () => move(1))), grid),
      el('div', {}, chosen, this.form([text, time, repeat], 'Add', async () => !!text.value.trim() && !!time.value && this.change({ do: 'reminder.add', text: text.value.trim(), ...(repeat.value ? { repeat: repeat.value as Repeat } : {}), dueAt: new Date(`${isoDay(new Date(this.picked))}T${time.value}`).getTime() })), list)))
    if (detail) text.focus()
    const draw = (d: Snapshot) => {
      const events = [...d.reminders.map((r) => ({ ...r, kind: r.kind as string })), ...d.todos.filter((t) => t.dueAt).map((t) => ({ id: t.id, text: t.text, dueAt: t.dueAt!, kind: t.done ? 'done' : 'task', repeat: undefined }))].sort((a, b) => a.dueAt - b.dueAt)
      title.textContent = this.month.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })
      const first = new Date(this.month.getFullYear(), this.month.getMonth(), 1)
      const start = new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7))
      grid.replaceChildren(...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => el('span', {}, n)), ...Array.from({ length: 42 }, (_, i) => {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getTime()
        const here = events.filter((e) => occursOn(e.dueAt, e.repeat, date))
        const cell = button(String(new Date(date).getDate()), () => { this.picked = date; draw(this.data!) }, [new Date(date).getMonth() === first.getMonth() ? '' : 'other', sameDay(date, Date.now()) ? 'today' : '', sameDay(date, this.picked) ? 'on' : ''].join(' '))
        cell.ariaLabel = `${day(date)}, ${here.length} entries`
        if (here.length) cell.append(el('em', {}, String(here.length)))
        return cell
      }))
      chosen.textContent = day(this.picked)
      const today = events.filter((e) => occursOn(e.dueAt, e.repeat, this.picked))
      list.replaceChildren(...(today.length ? today.map((e) => (e.text === 'timer' ? fixed : item)(e.text === 'timer' ? 'Timer' : e.text, e.kind === 'task' ? 'Task due' : e.kind === 'done' ? 'Task, done' : `${new Date(e.dueAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}${e.repeat ? `, ${REPEAT_NAMES[e.repeat].toLowerCase()}` : ''}`,
        e.kind === 'task' || e.kind === 'done' ? button('Open', () => this.host.act('view:tasks')) : twice('Delete', () => void this.change({ do: 'reminder.delete', id: e.id }), `Delete ${e.text}`))) : [empty('Nothing on this day.')]))
    }
    return draw
  }

  /** Who he is and how he talks, each chosen with one click. */
  private manner(): HTMLElement {
    const box = el('div', { className: 'manner' })
    const show = () => {
      const { personality, presets } = this.host.settings()
      const pick = (name: string, says: string, on: boolean, run: () => void) => { const b = el('button', { type: 'button', onclick: run }, el('b', {}, name), el('small', {}, says)); b.ariaPressed = String(on); return b }
      const set = (patch: Partial<Settings>) => void this.host.set(patch).then(show)
      box.replaceChildren(el('h3', {}, 'Personality'),
        el('div', { className: 'picks' }, ...(Object.keys(PERSONALITIES) as Personality[]).map((p) => pick(PERSONALITIES[p].name, PERSONALITIES[p].says, p === personality, () => set({ personality: p })))),
        el('h3', {}, 'How he should talk'),
        el('div', { className: 'picks' }, ...PRESETS.map((p) => pick(p.name, p.says, presets.includes(p.id), () => set({ presets: togglePreset(presets, p.id) })))),
        el('p', {}, 'You can switch on several. Those that contradict each other take turns. They apply to answers from the AI, not to fixed lines such as the briefing.'))
    }
    show()
    return box
  }

  private memory(body: HTMLElement): (d: Snapshot) => void {
    body.append(this.manner(), el('h3', {}, 'What he remembers'))
    const text = this.input('Something JARVIS should always know')
    const list = el('ul')
    body.append(this.form([text], 'Remember', async () => text.value.trim().length > 1 && this.change({ do: 'memory.add', text: text.value.trim() })))
    const ideas = el('ul', { className: 'ideas' })
    body.append(ideas)
    const about = el('p')
    const map = new MemoryMap((star) => {
      about.textContent = star ? `${star.kind === 'note' ? 'Note' : 'Memory'}: ${star.text}` : HOW
      const row = star && list.querySelector<HTMLElement>(`[data-id="${CSS.escape(star.id)}"]`)
      list.querySelectorAll('.on').forEach((n) => n.classList.remove('on'))
      if (row) { row.classList.add('on'); row.scrollIntoView({ block: 'nearest' }) }
    })
    const HOW = 'Bright stars are memories, orange ones are notes. Lines join those that share words. Click a star to read it.'
    about.textContent = HOW
    body.append(el('div', { className: 'columns memory' }, el('div', {}, map.canvas, about), list))
    return (d) => {
      ideas.hidden = !d.suggestions.length
      ideas.replaceChildren(...d.suggestions.map((s) => { const old = s.replaces && d.memories.find((m) => m.id === s.replaces); return item(s.text, old ? `Shall I remember this instead of “${old.text}”?` : 'Shall I remember this?', button('Remember', () => void this.change({ do: 'suggestion.keep', id: s.id }), 'main'), button('No thanks', () => void this.change({ do: 'suggestion.drop', id: s.id }))) }))
      map.set([...d.memories.map((m) => ({ id: m.id, text: m.text, kind: 'memory' as const })), ...d.notes.map((n) => ({ id: n.id, text: n.text, kind: 'note' as const }))]); list.replaceChildren(...(d.memories.length ? d.memories.toReversed().map((m) => { const row = item(m.text, `Since ${day(m.createdAt)}`, twice('Forget', () => void this.change({ do: 'memory.delete', id: m.id }), `Forget ${m.text}`)); row.dataset.id = m.id; return row }) : [empty('Nothing remembered yet. Add something above, or say “Remember that…”.')])) }
  }

  private notes(body: HTMLElement): (d: Snapshot) => void {
    let editing: string | undefined
    const text = el('textarea', { rows: 4, maxLength: 4000, placeholder: 'Write a note. JARVIS can search all of them.', ariaLabel: 'Note' })
    const save = el('button', { type: 'submit', className: 'main' }, 'Save note')
    const cancel = button('Cancel', () => edit())
    const edit = (id?: string, value = '') => { editing = id; text.value = value; save.textContent = id ? 'Save changes' : 'Save note'; cancel.hidden = !id; if (id) text.focus() }
    const list = el('ul')
    edit()
    body.append(el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      if (text.value.trim()) void this.change({ do: 'note.save', text: text.value.trim(), ...(editing ? { id: editing } : {}) }).then((ok) => { if (ok) edit() })
    } }, text, el('div', { className: 'bar' }, save, cancel)), list)
    return (d) => list.replaceChildren(...(d.notes.length ? d.notes.toReversed().map((n) => item(n.text, day(n.createdAt), button('Edit', () => edit(n.id, n.text)), twice('Delete', () => { if (editing === n.id) edit(); void this.change({ do: 'note.delete', id: n.id }) }, `Delete note ${n.text.slice(0, 40)}`))) : [empty('No notes yet. Write one above, or say “Take a note”.')]))
  }

  private talks(body: HTMLElement): (d: Snapshot) => void {
    const list = el('ul', { className: 'talk' })
    const text = this.input('Ask JARVIS anything, or give him a command', 'text', 4000)
    body.append(this.form([text], 'Send', async () => { if (!text.value.trim()) return false; this.host.ask(text.value.trim()); return true }), el('div', { className: 'bar' }, twice('Clear conversation', () => void this.change({ do: 'conversation.clear' }))), list)
    return (d) => list.replaceChildren(...(d.conversation.length ? d.conversation.toReversed().map((l) => { const row = item(l.content, `${l.role === 'user' ? 'You' : 'JARVIS'}${l.at ? `, ${moment(l.at)}` : ''}`); row.className = l.role; return row }) : [empty('Nothing said yet.')]))
  }

  private tools(body: HTMLElement): (d: Snapshot) => void {
    const list = el('ul', { className: 'two' })
    body.append(el('p', {}, 'Everything JARVIS can do for you. Switch off what he should not use.'), list)
    return (d) => list.replaceChildren(...d.tools.map((t) => {
      const name = t.name.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
      const box = el('input', { type: 'checkbox', checked: t.on, disabled: t.name === 'confirm_action', ariaLabel: name, onchange: () => void this.change({ do: 'tool.set', id: t.name, on: box.checked }) })
      const row = item(name, `${t.description}${t.uses ? ` Used ${t.uses} times.` : ''}`)
      row.prepend(box)
      return row
    }))
  }

  private workflows(body: HTMLElement): (d: Snapshot) => void {
    const rules = this.rules()
    let editing: string | undefined
    const name = this.input('Name (optional)', 'text', 80)
    const steps = el('textarea', { rows: 5, maxLength: 4000, placeholder: 'One step per line, in your own words', ariaLabel: 'Steps' })
    const say = el('input', { type: 'text', maxLength: 300, placeholder: 'When I say… (good night, bedtime)', ariaLabel: 'Phrases that start it, with commas between them' })
    const when = choose('Run by itself', { '': 'Only when I start it', daily: 'Every day at', weekdays: 'Weekdays at' })
    const time = el('input', { type: 'time', value: '08:00', ariaLabel: 'Time' })
    when.onchange = () => { time.hidden = !when.value }
    const save = el('button', { type: 'submit', className: 'main' }, 'Save shortcut')
    const cancel = button('Cancel', () => edit())
    const edit = (id?: string, title = '', lines: string[] = [], schedule?: Schedule, phrases: string[] = []) => { say.value = phrases.join(', '); when.value = schedule?.repeat ?? ''; time.value = schedule?.time ?? '08:00'; time.hidden = !schedule; editing = id; name.value = title; steps.value = lines.join('\n'); save.textContent = id ? 'Save changes' : 'Save shortcut'; cancel.hidden = !id; if (id) steps.focus() }
    const pick = choose('Add a step', { '': 'Add a step…', ...Object.fromEntries(STEPS.map(([label], i) => [String(i), label])) })
    pick.onchange = () => {
      const chosen = STEPS[Number(pick.value)]
      if (!pick.value || !chosen) return
      pick.value = ''
      const { text, from, to } = fillStep(chosen[1])
      const before = steps.value.trimEnd() ? `${steps.value.trimEnd()}\n` : ''
      steps.value = before + text
      steps.focus()
      steps.setSelectionRange(before.length + from, before.length + to)
    }
    const list = el('ul')
    edit()
    body.append(el('div', { className: 'columns' }, el('div', {}, list, rules.box), el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      const lines = steps.value.split('\n').map((s) => s.trim()).filter(Boolean)
      const phrases = say.value.split(',').map((p) => p.trim()).filter(Boolean).slice(0, 5)
      const called = name.value.trim() || (phrases[0] ? phrases[0][0]!.toUpperCase() + phrases[0].slice(1) : '')
      if (!called || !lines.length) { this.host.notice('A shortcut needs a phrase or a name, and at least one step.'); return }
      void this.change({ do: 'workflow.save', name: called, steps: lines, say: phrases, ...(when.value && time.value ? { schedule: { time: time.value, repeat: when.value as Schedule['repeat'] } } : {}), ...(editing ? { id: editing } : {}) }).then((ok) => { if (ok) edit() })
    } }, el('div', { className: 'bar ideas' }, ...IDEAS.map((i) => button(i.name, () => { edit(undefined, i.name, i.steps, undefined, [i.name.toLowerCase()]); steps.focus() }))), say, name, steps, pick, el('div', { className: 'bar' }, when, time), el('p', {}, 'Or just tell him: “When I say good night, set the volume to 10 and pause the music.” Clear commands work without a key. Anything else uses your AI key each time.'), el('div', { className: 'bar' }, save, cancel))))
    return (d) => { rules.draw(d); list.replaceChildren(...(d.workflows.length ? d.workflows.map((w) => item(w.name, `${w.say?.length ? `When you say ${w.say.map((p) => `“${p}”`).join(' or ')}. ` : ''}${w.schedule ? `${REPEAT_NAMES[w.schedule.repeat]} at ${w.schedule.time}. ` : ''}${w.steps.join(' → ')}`,
      button('Run', () => this.host.ask(`Run ${w.name}`), 'main'),
      button('Edit', () => edit(w.id, w.name, w.steps, w.schedule, w.say)), twice('Delete', () => { if (editing === w.id) edit(); void this.change({ do: 'workflow.delete', id: w.id }) }, `Delete ${w.name}`))) : [empty('No shortcuts yet.')])) }
  }

  /** Says why this computer is slow, with a button for everything that can be done about it. */
  private doctor(detail: string): HTMLElement | null {
    const list = el('ul', { className: 'doctor' }), said = el('p', { role: 'status' })
    const show = (found: Finding[]) => list.replaceChildren(...(found.length ? found.map((f) => {
      const row = fixed(f.title, f.text, ...(f.process ? [twice('Close', () => { said.textContent = 'Closing…'; void this.host.api.closeProgram(f.process!).then((text) => { said.textContent = text; window.setTimeout(() => void look(), 2500) }) }, f.title)] : []), ...(f.link ? [button('Open Windows settings', () => this.host.api.windowsSettings(f.link!))] : []))
      row.className = f.level
      return row
    }) : [empty('That could not be measured.')]))
    const look = async () => { go.disabled = true; list.replaceChildren(empty('Examining this computer…')); show(await this.host.api.doctor()); go.disabled = false }
    const go = button('Why is it slow?', () => void look(), 'main')
    if (detail === 'look') void look()
    else if (detail) { try { show(JSON.parse(detail) as Finding[]) } catch { /* The button is there. */ } }
    return el('div', { className: 'examine' }, el('div', { className: 'bar' }, go, el('small', {}, 'Measures for a few seconds what keeps this computer busy.')), list, said)
  }

  /** Rules that run by themselves. */
  private rules(): { box: HTMLElement; draw: (d: Snapshot) => void } {
    const when = choose('When', { open: 'I open', close: 'I close', battery: 'the battery falls below', plug: 'I plug in the charger', unplug: 'I unplug the charger', time: 'it is, every day', weekdays: 'it is, on weekdays' })
    const app = el('input', { type: 'text', maxLength: 80, placeholder: 'Minecraft', ariaLabel: 'Program' }), below = el('input', { type: 'number', min: '5', max: '95', value: '20', ariaLabel: 'Percent', hidden: true }), at = el('input', { type: 'time', value: '21:00', ariaLabel: 'Time', hidden: true })
    when.onchange = () => { app.hidden = !/open|close/.test(when.value); below.hidden = when.value !== 'battery'; at.hidden = !/time|weekdays/.test(when.value) }
    const then = choose('Then', { do: 'do this', say: 'say this', phone: 'tell me on my iPhone' })
    const text = el('input', { type: 'text', maxLength: 300, placeholder: 'turn on quiet mode for 1 hour', ariaLabel: 'What to do' })
    const list = el('ul')
    const form = el('form', { className: 'rule', onsubmit: (event) => {
      event.preventDefault()
      const w = when.value, what: Rule['when'] = w === 'open' || w === 'close' ? { kind: w, app: app.value.trim() } : w === 'battery' ? { kind: 'battery', below: Number(below.value) } : w === 'plug' || w === 'unplug' ? { kind: 'power', plugged: w === 'plug' } : { kind: 'time', at: at.value, weekdays: w === 'weekdays' }
      if (('app' in what && what.app.length < 2) || text.value.trim().length < 2) { this.host.notice('Fill in the program and what should happen.'); return }
      void this.change({ do: 'rule.save', rule: { when: what, then: { kind: then.value as 'do', text: text.value.trim() } } }).then((ok) => { if (ok) { text.value = ''; app.value = '' } })
    } }, el('span', {}, 'When'), when, app, below, at, then, text, el('button', { type: 'submit', className: 'main' }, 'Add rule'))
    const box = el('div', {}, el('h3', {}, 'Automatic rules'), el('p', {}, 'They run by themselves. Or just say it: “When I open Minecraft, turn on quiet mode for 1 hour”.'), form, list)
    return { box, draw: (d) => list.replaceChildren(...(d.rules.length ? d.rules.map((r) => { const row = item(sayWhen(r.when), sayThen(r.then), button(r.off ? 'Switch on' : 'Switch off', () => { const { off, ...rest } = r; void this.change({ do: 'rule.save', rule: off ? rest : { ...rest, off: true } }) }), twice('Delete', () => void this.change({ do: 'rule.delete', id: r.id }), `Delete ${sayWhen(r.when)}`)); row.className = r.off ? 'done' : ''; return row }) : [empty('No rules yet.')])) }
  }

  /** What the user copied. It never leaves this computer, and no AI sees it. */
  private clips(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const search = this.input('Search')
    search.value = detail
    const list = el('ul')
    const links = button('Links', () => { search.value = search.value === 'link' ? '' : 'link'; draw() })
    const bar = el('div', { className: 'bar' }, search, links, twice('Clear all', () => void this.host.api.clip('clear', '').then(load)))
    const off = el('div', { className: 'stack' }, el('p', {}, 'JARVIS can remember the texts you copy, so that you find them again. They are kept for 7 days, encrypted, on this computer only, and no AI sees them. Texts that look like passwords, keys, codes or card numbers are left out, but he may not recognise every one.'),
      el('div', { className: 'bar' }, button('Switch it on', () => void this.host.set({ clips: true }).then(load), 'main')))
    let all: Clip[] = []
    const draw = () => {
      const q = search.value.toLowerCase().trim()
      const found = all.filter((c) => q === 'link' ? /https?:\/\/|www\./i.test(c.text) : q.split(/\s+/).every((w) => c.text.toLowerCase().includes(w)))
      list.replaceChildren(...(found.length ? found.map((c) => item(c.text.trim().replace(/\s+/g, ' ').slice(0, 240), moment(c.at), button('Copy', () => void this.host.api.clip('copy', c.id).then(() => this.host.notice('Copied.')), 'main'), button('Delete', () => void this.host.api.clip('delete', c.id).then(load)))) : [empty(all.length ? 'Nothing matches.' : 'Nothing yet. Copy something, and it appears here.')]))
    }
    const load = async () => {
      const now = await this.host.api.clips()
      off.hidden = now !== null
      bar.hidden = list.hidden = now === null
      all = now ?? []
      draw()
    }
    search.oninput = draw
    bar.hidden = list.hidden = off.hidden = true
    body.append(off, bar, list)
    return () => void load()
  }

  private alerts(body: HTMLElement): (d: Snapshot) => void {
    const list = el('ul')
    body.append(list)
    return (d) => list.replaceChildren(...d.feed.map((f) => { const row = fixed(f.title, f.sub, button('Open', () => this.host.act(f.act))); row.className = f.tone; row.prepend(svg(icon(f.icon))); return row }))
  }

  private system(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const doctor = this.doctor(detail)
    if (doctor) body.append(doctor)
    const list = el('ul')
    const state = el('p')
    const graphs = el('div', { className: 'graphs' })
    const line = (name: 'cpu' | 'ram') => {
      const points = this.history.map((h, i) => `${((HISTORY - this.history.length + i) / (HISTORY - 1) * 300).toFixed(1)},${(60 - h[name] * 0.58).toFixed(1)}`).join(' ')
      return `<svg viewBox="0 0 300 60" preserveAspectRatio="none" class="${name}"><polyline points="${points}" /></svg>`
    }
    this.drawGraphs = () => {
      const now = this.history.at(-1)
      graphs.replaceChildren(...(now ? ([['cpu', 'Processor'], ['ram', 'Memory']] as const).map(([name, label]) => el('div', {}, el('small', {}, `${label}: ${now[name]}%`), svg(line(name)))) : []))
    }
    this.drawGraphs()
    const programs = el('ul')
    const said = el('p', { role: 'status' })
    const size = (mb: number) => mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`
    const look = async () => {
      const all = await this.host.api.programs()
      programs.replaceChildren(...(all.length ? all.map((p) => item(p.name, size(p.mb), ...(p.window ? [twice('Close', () => { said.textContent = `Closing ${p.name}…`; void this.host.api.closeProgram(p.process).then((text) => { said.textContent = text; void look() }) }, `Close ${p.name}`)] : []))) : [empty('Nothing to show.')]))
    }
    programs.append(empty('Looking…'))
    void look()
    const install = button('Restart and update', () => this.host.api.installUpdate(), 'main')
    body.append(el('div', { className: 'columns' }, el('div', {}, el('h3', {}, 'This computer'), list), el('div', {}, el('h3', {}, 'The last five minutes'), graphs, el('h3', {}, 'Using the most memory'), programs, said, el('div', { className: 'bar' }, button('Look again', () => void look())), el('h3', {}, 'Updates'), state, el('div', { className: 'bar' }, button('Check for updates', () => this.host.api.checkForUpdates(), 'main'), install, button('Update settings', () => this.host.act('settings:updates'))))))
    return (d) => {
      list.replaceChildren(...d.system.map((s) => fixed(s.value, s.name)))
      const u = this.host.update()
      state.textContent = updateText(u)
      install.hidden = u.state !== 'ready'
    }
  }
  /** One more point for the graphs, every two seconds while the window is open. */
  measured(cpu: number, ram: number): void {
    this.history.push({ cpu, ram })
    if (this.history.length > HISTORY) this.history.shift()
    if (this.current === 'system') this.drawGraphs()
    if (this.current === 'time' && ++this.beats % 10 === 0) void this.refresh()
  }
  private beats = 0

  private time(body: HTMLElement): (d: Snapshot) => void {
    let back = 0
    const top = el('div', { className: 'today' })
    const week = el('div', { className: 'week' })
    const apps = el('ul', { className: 'apps' })
    const limits = el('ul')
    const known = el('datalist', { id: 'known-apps' })
    const app = this.input('Program, or empty for all', 'text', 80)
    app.setAttribute('list', 'known-apps')
    const minutes = el('input', { type: 'number', min: '1', max: '1440', placeholder: 'Minutes a day', ariaLabel: 'Minutes a day', required: true })
    let log: UsageLog = {}
    const set = async (patch: Partial<Settings>) => { await this.host.set(patch); await this.refresh() }
    const form = this.form([app, minutes], 'Set limit', async () => {
      const n = Math.round(Number(minutes.value))
      if (!(n >= 1 && n <= 1440)) return false
      const name = app.value.trim()
      await set({ screenLimits: setLimit(this.host.settings().screenLimits, name ? findApp(log, name) ?? name : '*', n) })
      return true
    })
    const start = button('Start counting', () => void set({ screenTime: true }), 'main')
    const stop = button('Stop counting', () => void set({ screenTime: false }))
    const wipe = twice('Delete all times', () => void this.change({ do: 'usage.clear' }))
    const off = el('div', { className: 'off' }, el('p', {}, 'See how long you use each program, and get a reminder at a limit you choose. JARVIS notes only the name of the program in front, never what is in it, and keeps 30 days on this computer.'), start)
    const on = el('div', { className: 'columns' }, el('div', {}, top, week, apps), el('div', {}, el('h3', {}, 'Daily limits'), form, known, limits, el('p', {}, 'He tells you once a day when a limit is reached. Nothing is closed or blocked.'), el('div', { className: 'bar' }, stop, wipe)))
    body.append(off, on)
    return (d) => {
      const counting = this.host.settings().screenTime
      off.hidden = counting && d.usage !== null
      if (d.usage === null) { off.replaceChildren(el('p', {}, 'Screen time is counted on Windows only.')); on.hidden = true; return }
      log = d.usage
      const now = Date.now()
      on.hidden = !counting && !Object.keys(log).length
      stop.hidden = !counting
      const today = log[dayKey(now, back)]
      const label = back === 0 ? 'Today' : back === 1 ? 'Yesterday' : day(now - back * 86_400_000)
      top.replaceChildren(el('b', {}, short(total(today))), el('span', {}, label), el('small', {}, `${short(total(together(log, now, 7)) / 7)} a day on average this week`))
      const most = Math.max(3600, ...Array.from({ length: 7 }, (_, i) => total(log[dayKey(now, i)])))
      week.replaceChildren(...Array.from({ length: 7 }, (_, n) => {
        const i = 6 - n
        const seconds = total(log[dayKey(now, i)])
        const date = new Date(now)
        date.setDate(date.getDate() - i)
        const bar = el('i')
        bar.style.height = `${Math.max(2, 100 * seconds / most)}%`
        const b = el('button', { type: 'button', title: `${day(date.getTime())}: ${short(seconds)}`, onclick: () => { back = i; if (this.data) this.draw(this.data) } }, el('span', {}, bar), el('small', {}, date.toLocaleDateString(locale(), { weekday: 'short' })))
        b.ariaPressed = String(i === back)
        return b
      }))
      const all = ranked(today).filter((a) => a.seconds >= 30).slice(0, 12)
      apps.replaceChildren(...(all.length ? all.map((a) => {
        const bar = el('i')
        bar.style.width = `${Math.max(1, 100 * a.seconds / all[0]!.seconds)}%`
        return el('li', {}, el('span', {}, a.app), el('div', {}, bar), el('b', {}, short(a.seconds)))
      }) : [empty(back ? 'Nothing was counted on that day.' : 'Nothing yet. The first minutes appear here soon.')]))
      known.replaceChildren(...ranked(together(log, now, 30)).map((a) => el('option', { value: a.app })))
      const list = this.host.settings().screenLimits
      limits.replaceChildren(...(list.length ? list.map((l) => {
        const used = l.app === '*' ? total(log[dayKey(now)]) : log[dayKey(now)]?.[l.app] ?? 0
        return (l.app === '*' ? fixed : item)(l.app === '*' ? 'All programs' : l.app, `${short(used)} of ${short(l.minutes * 60)} today${used >= l.minutes * 60 ? ', reached' : ''}`, button('Remove', () => void set({ screenLimits: setLimit(list, l.app, null) })))
      }) : [empty('No limits yet.')]))
    }
  }

  showStory(): void { if (this.story) { if ('ids' in this.story) this.atlas?.scale(this.story.ids); else if ('live' in this.story) this.atlas?.live(this.story.live); else this.atlas?.show(this.story) } }
  /** The map follows what JARVIS says. */
  heard(text: string): void { this.atlas?.heard(text) }
  private map(body: HTMLElement): (d: Snapshot) => void {
    const search = this.input('Find a place, a planet, an atom…')
    search.maxLength = 120
    const form = this.form([search], 'Show', async () => {
      const place = search.value.trim()
      if (!place) return false
      const trouble = await this.host.api.findPlace(place)
      if (trouble) this.host.notice(trouble)
      return !trouble
    })
    const box = el('div', { className: 'space' })
    body.append(box, form)
    void import('./world').then(({ World }) => {
      if (!box.isConnected) return
      this.atlas = new World(box)
      if (this.story) this.showStory()
      else void this.host.api.findPlace('')
    }).catch((e: unknown) => { console.error('map:', e); this.host.notice('The map could not start. This computer may lack 3D graphics.') })
    return () => {}
  }

  private weather(body: HTMLElement): (d: Snapshot) => void {
    const now = el('div', { className: 'now' })
    const days = el('ul', { className: 'days' })
    body.append(now, days, el('div', { className: 'bar' }, button('Hear the weather', () => this.host.act('weather'), 'main'), button('Change the city', () => this.host.act('settings:general'))), el('p', {}, 'Forecast by Open-Meteo.'))
    return (d) => {
      const f = d.forecast
      days.hidden = !f
      if (!f) { now.replaceChildren(el('p', {}, 'No forecast yet. Set your city, and check that this computer is online.')); return }
      now.replaceChildren(svg(icon(skyIcon(f.now.sky))), el('b', {}, `${Math.round(f.now.celsius)}°`), el('div', {}, el('h3', {}, f.place), el('p', {}, `${f.now.sky.replace(/^./, (c) => c.toUpperCase())}, feels like ${Math.round(f.now.feels)}°. Humidity ${f.now.humidity}%, wind ${Math.round(f.now.wind)} km/h.`)))
      const low = Math.min(...f.days.map((x) => x.low))
      const span = Math.max(1, Math.max(...f.days.map((x) => x.high)) - low)
      days.replaceChildren(...f.days.map((x, i) => {
        const bar = el('i', { className: 'span' })
        bar.style.setProperty('--from', `${100 * (x.low - low) / span}%`)
        bar.style.setProperty('--to', `${100 - 100 * (x.high - low) / span}%`)
        return el('li', {}, el('b', {}, i ? new Date(`${x.date}T12:00`).toLocaleDateString(locale(), { weekday: 'long' }) : 'Today'), svg(icon(skyIcon(x.sky))), el('small', {}, x.sky), el('small', {}, `Rain ${x.rain}%`), el('span', {}, `${Math.round(x.low)}°`), bar, el('span', {}, `${Math.round(x.high)}°`))
      }))
    }
  }
  /** Shows progress of an update without asking for everything else again. */
  updated(): void { if (this.current === 'system' && this.data) this.draw(this.data) }

  private results(d: Snapshot, query: string): [string, string, string][] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const all: [string, string, string][] = [
      ...Object.entries(TITLES).filter(([k]) => k !== 'search').map(([k, t]): [string, string, string] => [t, 'Tab', `view:${k}`]),
      ['Settings', 'AI, voice, keys, microphone, updates', 'settings:'],
      ...COMMANDS,
      ...d.todos.map((t): [string, string, string] => [t.text, t.done ? 'Task, done' : 'Task', 'view:tasks']),
      ...d.reminders.map((r): [string, string, string] => [r.text, `Reminder, ${moment(r.dueAt)}`, 'view:calendar']),
      ...d.notes.map((n): [string, string, string] => [n.text, 'Note', 'view:notes']),
      ...d.memories.map((m): [string, string, string] => [m.text, 'Memory', 'view:memory']),
      ...d.workflows.map((w): [string, string, string] => [w.name, 'Shortcut', 'view:workflows']),
      ...d.agents.map((a): [string, string, string] => [a.name, a.description, `agent:${a.id}`]),
      ...d.tools.map((t): [string, string, string] => [t.name.replaceAll('_', ' '), t.description, 'view:tools']),
      ...d.conversation.toReversed().map((l): [string, string, string] => [l.content, l.role === 'user' ? 'You said' : 'JARVIS said', 'view:talks'])
    ]
    return all.filter(([a, b]) => { const s = `${a} ${b}`.toLowerCase(); return words.every((w) => s.includes(w)) }).slice(0, 40)
  }
  private found(body: HTMLElement): (d: Snapshot) => void {
    const ask = button('', () => this.host.ask(this.query.trim()), 'main')
    const list = el('ul', { className: 'results' })
    body.append(el('div', { className: 'bar' }, ask), list)
    return (d) => {
      const query = this.query.trim()
      ask.hidden = !query
      ask.textContent = `Ask JARVIS: ${query}`
      const found = this.results(d, query)
      list.replaceChildren(...(found.length ? found.map(([title, kind, act]) => (kind === 'Command' ? fixed : item)(title, kind, button('Open', () => this.host.act(act)))) : [empty(query ? 'Nothing stored matches. Press Enter to ask JARVIS.' : 'Type to search your tasks, reminders, notes, memories, conversations and tools.')]))
    }
  }
}

export function updateText(u: UpdateStatus): string {
  return `JARVIS ${u.version}. ${{
    unsupported: 'Updates work in the installed app.', unset: 'No update repository is set yet.', idle: 'Looks for new versions by himself.', checking: 'Checking…', current: 'Up to date.',
    downloading: `Downloading version ${u.next}: ${u.percent}%.`, ready: `Version ${u.next} is ready to install.`, failed: u.message
  }[u.state]}`
}
