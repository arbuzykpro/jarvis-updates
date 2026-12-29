import { doneOn, recent, streak, type Habit } from '../../shared/habits'
import { locale } from './lang'
import { LANG_CODES, langName, type Lang } from '../../shared/languages'
import { PERSONALITIES, PRESETS, togglePreset, type Personality } from '../../shared/style'
import { fillStep, IDEAS, STEPS } from '../../shared/shortcuts'
import { occursOn, REPEAT_NAMES, type Repeat } from '../../shared/repeat'
import { type Change, type Clip, type JarvisApi, type MapStory, type Schedule, type ServiceCard, type Settings, type Snapshot, type UpdateStatus } from '../../shared/types'
import { el, svg, twice } from './dom'
import { icon } from './icons'
import type { World } from './world'
import type { LiveName } from '../../shared/live'
import { dayKey, findApp, ranked, setLimit, short, together, total, type UsageLog } from '../../shared/usage'
import { MemoryMap } from './map'
import { READABLE, readFile } from './reader'

export const VIEWS = ['home', 'core', 'agents', 'tasks', 'calendar', 'memory', 'talks', 'notes', 'documents', 'interpreter', 'tools', 'workflows', 'alerts', 'system', 'time', 'clips', 'weather', 'map', 'search'] as const
export type ViewName = (typeof VIEWS)[number]
type Tab = Exclude<ViewName, 'home'>

const TITLES: Record<Tab, string> = { core: 'AI and voice', agents: 'Agents', tasks: 'Tasks', calendar: 'Calendar', memory: 'Memory', talks: 'Conversations', notes: 'Notes', documents: 'Documents', interpreter: 'Interpreter', tools: 'Tools', workflows: 'Shortcuts', alerts: 'Alerts', system: 'This computer', time: 'Screen time', clips: 'Clipboard', weather: 'Weather', map: 'Map', search: 'Search' }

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
  ['Start or stop a focus session', 'Command', 'focus'], ['Quiet mode', 'Command', 'quiet'], ['Mute or unmute JARVIS', 'Command', 'mute'], ['Shrink to the small orb', 'Command', 'window:mini'], ['Read my briefing', 'Command', 'briefing'], ['Evening review', 'Command', 'review'], ['Change his personality', 'Command', 'view:memory'], ['Ask about a document', 'Command', 'view:documents'], ['Interpret between two languages', 'Command', 'view:interpreter'],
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
    this.root.replaceChildren(el('h2', {}, TITLES[name]), button('Home', () => this.host.act('view:home'), 'back'), body)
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
    body.append(el('div', { className: 'columns' }, el('div', {}, el('h3', {}, 'In use now'), services, el('div', { className: 'bar' }, button('Choose AI and voice', () => this.host.act('settings:keys'), 'main'), button('Edit personality', () => this.host.api.editPersonality())), el('h3', {}, 'What he can draw on'), counts), el('div', {}, el('h3', {}, 'Switch with one click'), others)))
    return (d) => {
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
    const form = el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      if (task.value.trim()) void this.change({ do: 'agent.run', id: picked, task: task.value.trim() }).then((ok) => { if (ok) task.value = '' })
    } }, task, el('div', { className: 'bar' }, run, stop))
    body.append(el('div', { className: 'columns side' }, list, el('div', {}, title, about, form, made, result)))
    const draw = (d: Snapshot) => {
      const names = { standby: 'Standby', working: 'Working', done: 'Finished', failed: 'Did not finish' }
      list.replaceChildren(...d.agents.map((a) => el('li', { className: a.id === picked ? 'on' : '' }, button(a.name, () => { picked = a.id; draw(this.data!) }), el('small', {}, names[a.status]))))
      const a = d.agents.find((x) => x.id === picked)!
      title.textContent = a.name
      about.textContent = a.description
      task.placeholder = `For example: ${a.example}`
      run.disabled = a.status === 'working'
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
    body.append(el('div', { className: 'columns' }, list, el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      const lines = steps.value.split('\n').map((s) => s.trim()).filter(Boolean)
      const phrases = say.value.split(',').map((p) => p.trim()).filter(Boolean).slice(0, 5)
      const called = name.value.trim() || (phrases[0] ? phrases[0][0]!.toUpperCase() + phrases[0].slice(1) : '')
      if (!called || !lines.length) { this.host.notice('A shortcut needs a phrase or a name, and at least one step.'); return }
      void this.change({ do: 'workflow.save', name: called, steps: lines, say: phrases, ...(when.value && time.value ? { schedule: { time: time.value, repeat: when.value as Schedule['repeat'] } } : {}), ...(editing ? { id: editing } : {}) }).then((ok) => { if (ok) edit() })
    } }, el('div', { className: 'bar ideas' }, ...IDEAS.map((i) => button(i.name, () => { edit(undefined, i.name, i.steps, undefined, [i.name.toLowerCase()]); steps.focus() }))), say, name, steps, pick, el('div', { className: 'bar' }, when, time), el('p', {}, 'Or just tell him: “When I say good night, set the volume to 10 and pause the music.” Clear commands work without a key. Anything else uses your AI key each time.'), el('div', { className: 'bar' }, save, cancel))))
    return (d) => list.replaceChildren(...(d.workflows.length ? d.workflows.map((w) => item(w.name, `${w.say?.length ? `When you say ${w.say.map((p) => `“${p}”`).join(' or ')}. ` : ''}${w.schedule ? `${REPEAT_NAMES[w.schedule.repeat]} at ${w.schedule.time}. ` : ''}${w.steps.join(' → ')}`,
      button('Run', () => this.host.ask(`Run ${w.name}`), 'main'),
      button('Edit', () => edit(w.id, w.name, w.steps, w.schedule, w.say)), twice('Delete', () => { if (editing === w.id) edit(); void this.change({ do: 'workflow.delete', id: w.id }) }, `Delete ${w.name}`))) : [empty('No shortcuts yet.')]))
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

  private system(body: HTMLElement): (d: Snapshot) => void {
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
