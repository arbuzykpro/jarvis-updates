import type { Change, JarvisApi, Snapshot, UpdateStatus } from '../../shared/types'
import { el, svg, twice } from './dom'
import { icon } from './icons'

export const VIEWS = ['home', 'core', 'agents', 'tasks', 'calendar', 'memory', 'talks', 'notes', 'tools', 'workflows', 'alerts', 'system', 'search'] as const
export type ViewName = (typeof VIEWS)[number]
type Tab = Exclude<ViewName, 'home'>

const TITLES: Record<Tab, string> = { core: 'AI CORE', agents: 'AGENTS', tasks: 'TASKS', calendar: 'CALENDAR', memory: 'MEMORY', talks: 'CONVERSATIONS', notes: 'KNOWLEDGE BASE', tools: 'TOOLS & SKILLS', workflows: 'WORKFLOWS', alerts: 'INTELLIGENCE', system: 'SYSTEM', search: 'SEARCH' }

interface Host {
  api: JarvisApi
  /** Same strings as the data-act attributes of the interface. */
  act: (act: string) => void
  ask: (text: string) => void
  notice: (text: string) => void
  update: () => UpdateStatus
}
const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const moment = (ms: number) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
const two = (n: number) => String(n).padStart(2, '0')
const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`

const button = (label: string, onclick: () => void, className = '') => el('button', { type: 'button', className, onclick }, label)
const item = (main: Node | string, small: string, ...actions: Node[]) => el('li', {}, el('div', { className: 'grow' }, el('b', {}, main), ...(small ? [el('small', {}, small)] : [])), ...actions)
const empty = (text: string) => el('li', { className: 'empty' }, text)

/** The tabs. Each has a fixed part, such as a form, and a part that is redrawn whenever its data changes. */
export class Views {
  current: ViewName = 'home'
  private data: Snapshot | null = null
  private draw: (d: Snapshot) => void = () => {}
  private month = new Date()
  private picked = Date.now()
  private query = ''
  constructor(private readonly root: HTMLElement, private readonly host: Host) {}

  async open(name: Tab, detail = ''): Promise<void> {
    this.current = name
    this.data = await this.host.api.snapshot()
    if (this.current !== name) return
    const body = el('div', { className: 'body' })
    this.root.replaceChildren(el('h2', {}, TITLES[name]), button('Command Center', () => this.host.act('view:home'), 'back'), body)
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
    body.append(el('div', { className: 'columns' }, el('div', {}, el('h3', {}, 'In use now'), services, el('div', { className: 'bar' }, button('Choose AI and voice', () => this.host.act('settings:keys'), 'main'), button('Edit personality', () => this.host.api.editPersonality()))), el('div', {}, el('h3', {}, 'What he can draw on'), counts)))
    return (d) => {
      services.replaceChildren(...d.models.map((m) => item(m.name, m.model)))
      counts.replaceChildren(
        item(`${d.memories.length} memories`, 'Used in every answer', button('Open', () => this.host.act('view:memory'))),
        item(`${d.tools.filter((t) => t.on).length} of ${d.tools.length} tools switched on`, 'What he can do on this computer', button('Open', () => this.host.act('view:tools'))),
        item(`${d.conversation.length} lines of conversation`, 'The most recent ones are used as context', button('Open', () => this.host.act('view:talks'))))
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
    const form = el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      if (task.value.trim()) void this.change({ do: 'agent.run', id: picked, task: task.value.trim() }).then((ok) => { if (ok) task.value = '' })
    } }, task, el('div', { className: 'bar' }, run, stop))
    body.append(el('div', { className: 'columns side' }, list, el('div', {}, title, about, form, result)))
    const draw = (d: Snapshot) => {
      const names = { standby: 'Standby', working: 'Working', done: 'Finished', failed: 'Did not finish' }
      list.replaceChildren(...d.agents.map((a) => el('li', { className: a.id === picked ? 'on' : '' }, button(a.name, () => { picked = a.id; draw(this.data!) }), el('small', {}, names[a.status]))))
      const a = d.agents.find((x) => x.id === picked)!
      title.textContent = a.name
      about.textContent = a.description
      task.placeholder = `For example: ${a.example}`
      run.disabled = a.status === 'working'
      stop.hidden = a.status !== 'working'
      const tools = a.steps.length ? `Tools used: ${[...new Set(a.steps)].join(', ').replaceAll('_', ' ')}\n\n` : ''
      result.textContent = a.task ? `Task: ${a.task}\n${a.at ? `${moment(a.at)}\n` : ''}${tools}${a.status === 'working' ? 'Working on it…' : a.result}` : 'Nothing yet. Give this agent a task and it works in the background.'
    }
    return draw
  }

  private tasks(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const text = this.input('New task', 'text', 2000)
    const due = this.input('Due date (optional)', 'date')
    const list = el('ul')
    body.append(this.form([text, due], 'Add task', async () => !!text.value.trim() && this.change({ do: 'todo.add', text: text.value.trim(), ...(due.value ? { dueAt: new Date(`${due.value}T23:59:00`).getTime() } : {}) })), list)
    if (detail) text.focus()
    return (d) => {
      const now = Date.now()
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

  private calendar(body: HTMLElement, detail: string): (d: Snapshot) => void {
    const title = el('h3')
    const grid = el('div', { className: 'month' })
    const chosen = el('h3')
    const list = el('ul')
    const text = this.input('Remind me to…')
    const time = el('input', { type: 'time', ariaLabel: 'Time' })
    const next = new Date(Date.now() + 3_600_000)
    const reset = () => { time.defaultValue = `${two(next.getHours())}:00` }
    reset()
    const move = (by: number) => { this.month = by ? new Date(this.month.getFullYear(), this.month.getMonth() + by, 1) : new Date(); if (!by) this.picked = Date.now(); draw(this.data!) }
    body.append(el('div', { className: 'columns calendar' },
      el('div', {}, el('div', { className: 'bar' }, title, button('‹', () => move(-1)), button('Today', () => move(0)), button('›', () => move(1))), grid),
      el('div', {}, chosen, this.form([text, time], 'Add', async () => !!text.value.trim() && !!time.value && this.change({ do: 'reminder.add', text: text.value.trim(), dueAt: new Date(`${isoDay(new Date(this.picked))}T${time.value}`).getTime() })), list)))
    if (detail) text.focus()
    const draw = (d: Snapshot) => {
      const events = [...d.reminders.map((r) => ({ ...r, kind: r.kind as string })), ...d.todos.filter((t) => t.dueAt).map((t) => ({ id: t.id, text: t.text, dueAt: t.dueAt!, kind: t.done ? 'done' : 'task' }))].sort((a, b) => a.dueAt - b.dueAt)
      title.textContent = this.month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
      const first = new Date(this.month.getFullYear(), this.month.getMonth(), 1)
      const start = new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7))
      grid.replaceChildren(...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => el('span', {}, n)), ...Array.from({ length: 42 }, (_, i) => {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getTime()
        const here = events.filter((e) => sameDay(e.dueAt, date))
        const cell = button(String(new Date(date).getDate()), () => { this.picked = date; draw(this.data!) }, [new Date(date).getMonth() === first.getMonth() ? '' : 'other', sameDay(date, Date.now()) ? 'today' : '', sameDay(date, this.picked) ? 'on' : ''].join(' '))
        cell.ariaLabel = `${day(date)}, ${here.length} entries`
        if (here.length) cell.append(el('em', {}, String(here.length)))
        return cell
      }))
      chosen.textContent = day(this.picked)
      const today = events.filter((e) => sameDay(e.dueAt, this.picked))
      list.replaceChildren(...(today.length ? today.map((e) => item(e.text === 'timer' ? 'Timer' : e.text, e.kind === 'task' ? 'Task due' : e.kind === 'done' ? 'Task, done' : new Date(e.dueAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        e.kind === 'task' || e.kind === 'done' ? button('Open', () => this.host.act('view:tasks')) : twice('Delete', () => void this.change({ do: 'reminder.delete', id: e.id }), `Delete ${e.text}`))) : [empty('Nothing on this day.')]))
    }
    return draw
  }

  private memory(body: HTMLElement): (d: Snapshot) => void {
    const text = this.input('Something JARVIS should always know')
    const list = el('ul')
    body.append(this.form([text], 'Remember', async () => text.value.trim().length > 1 && this.change({ do: 'memory.add', text: text.value.trim() })), list)
    return (d) => list.replaceChildren(...(d.memories.length ? d.memories.toReversed().map((m) => item(m.text, `Since ${day(m.createdAt)}`, twice('Forget', () => void this.change({ do: 'memory.delete', id: m.id }), `Forget ${m.text}`))) : [empty('Nothing remembered yet. Add something above, or say “Remember that…”.')]))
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
    body.append(el('div', { className: 'bar' }, button('Type to JARVIS', () => this.host.act('type'), 'main'), twice('Clear conversation', () => void this.change({ do: 'conversation.clear' }))), list)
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
    const name = this.input('Name', 'text', 80)
    const steps = el('textarea', { rows: 5, maxLength: 4000, placeholder: 'One step per line, in your own words', ariaLabel: 'Steps' })
    const save = el('button', { type: 'submit', className: 'main' }, 'Save workflow')
    const cancel = button('Cancel', () => edit())
    const edit = (id?: string, title = '', lines: string[] = []) => { editing = id; name.value = title; steps.value = lines.join('\n'); save.textContent = id ? 'Save changes' : 'Save workflow'; cancel.hidden = !id; if (id) steps.focus() }
    const list = el('ul')
    edit()
    body.append(el('div', { className: 'columns' }, list, el('form', { className: 'stack', onsubmit: (event) => {
      event.preventDefault()
      const lines = steps.value.split('\n').map((s) => s.trim()).filter(Boolean)
      if (!name.value.trim() || !lines.length) { this.host.notice('A workflow needs a name and at least one step.'); return }
      void this.change({ do: 'workflow.save', name: name.value.trim(), steps: lines, ...(editing ? { id: editing } : {}) }).then((ok) => { if (ok) edit() })
    } }, name, steps, el('div', { className: 'bar' }, save, cancel))))
    return (d) => list.replaceChildren(...(d.workflows.length ? d.workflows.map((w) => item(w.name, w.steps.join(' → '),
      button('Run', () => this.host.ask(`Run my workflow "${w.name}". Carry out every step in order with your tools, then report briefly.\n${w.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`), 'main'),
      button('Edit', () => edit(w.id, w.name, w.steps)), twice('Delete', () => { if (editing === w.id) edit(); void this.change({ do: 'workflow.delete', id: w.id }) }, `Delete ${w.name}`))) : [empty('No workflows yet.')]))
  }

  private alerts(body: HTMLElement): (d: Snapshot) => void {
    const list = el('ul')
    body.append(list)
    return (d) => list.replaceChildren(...d.feed.map((f) => { const row = item(f.title, f.sub, button('Open', () => this.host.act(f.act))); row.className = f.tone; row.prepend(svg(icon(f.icon))); return row }))
  }

  private system(body: HTMLElement): (d: Snapshot) => void {
    const list = el('ul')
    const state = el('p')
    const install = button('Restart and update', () => this.host.api.installUpdate(), 'main')
    body.append(el('div', { className: 'columns' }, el('div', {}, el('h3', {}, 'This computer'), list), el('div', {}, el('h3', {}, 'Updates'), state, el('div', { className: 'bar' }, button('Check for updates', () => this.host.api.checkForUpdates(), 'main'), install, button('Update settings', () => this.host.act('settings:updates'))))))
    return (d) => {
      list.replaceChildren(...d.system.map((s) => item(s.value, s.name)))
      const u = this.host.update()
      state.textContent = updateText(u)
      install.hidden = u.state !== 'ready'
    }
  }
  /** Shows progress of an update without asking for everything else again. */
  updated(): void { if (this.current === 'system' && this.data) this.draw(this.data) }

  private results(d: Snapshot, query: string): [string, string, string][] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const all: [string, string, string][] = [
      ...Object.entries(TITLES).filter(([k]) => k !== 'search').map(([k, t]): [string, string, string] => [t.charAt(0) + t.slice(1).toLowerCase(), 'Tab', `view:${k}`]),
      ['Settings', 'AI, voice, keys, microphone, updates', 'settings:'],
      ...d.todos.map((t): [string, string, string] => [t.text, t.done ? 'Task, done' : 'Task', 'view:tasks']),
      ...d.reminders.map((r): [string, string, string] => [r.text, `Reminder, ${moment(r.dueAt)}`, 'view:calendar']),
      ...d.notes.map((n): [string, string, string] => [n.text, 'Note', 'view:notes']),
      ...d.memories.map((m): [string, string, string] => [m.text, 'Memory', 'view:memory']),
      ...d.workflows.map((w): [string, string, string] => [w.name, 'Workflow', 'view:workflows']),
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
      list.replaceChildren(...(found.length ? found.map(([title, kind, act]) => item(title, kind, button('Open', () => this.host.act(act)))) : [empty(query ? 'Nothing stored matches. Press Enter to ask JARVIS.' : 'Type to search your tasks, reminders, notes, memories, conversations and tools.')]))
    }
  }
}

export function updateText(u: UpdateStatus): string {
  return `JARVIS ${u.version}. ${{
    unsupported: 'Updates work in the installed app.', unset: 'No update repository is set yet.', idle: 'Looks for new versions by himself.', checking: 'Checking…', current: 'Up to date.',
    downloading: `Downloading version ${u.next}: ${u.percent}%.`, ready: `Version ${u.next} is ready to install.`, failed: u.message
  }[u.state]}`
}
