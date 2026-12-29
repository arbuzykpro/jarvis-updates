import type { HudData, ServiceCard, Todo } from '../../shared/types'
import { locale } from './lang'
import { el } from './dom'
import { icon } from './icons'
import type { Mark, Place, Wall } from './light'

/** The window size at which everything has its natural size. Larger and smaller windows scale it. */
const WIDTH = 1240
const HEIGHT = 700
const AGENTS: Record<string, string> = { coding: 'Coding', team: 'Team', research: 'Research', memory: 'Memory', browser: 'Browser', task: 'Tasks', system: 'System' }

/** Clicking a part of the interface sends its data-act to main.ts, for example "view:tasks" or "settings:keys". */
const button = (act: string, attributes: string, inner: string) => `<button type="button" data-act="${act}" ${attributes}>${inner}</button>`
const NAV: [string, string, string][] = [
  ['audio-lines', 'Home', 'view:home'], ['list-checks', 'Tasks', 'view:tasks'], ['calendar', 'Calendar', 'view:calendar'], ['message-square', 'Conversations', 'view:talks'],
  ['brain', 'Memory', 'view:memory'], ['file-text', 'Notes', 'view:notes'], ['scan-text', 'Documents', 'view:documents'], ['languages', 'Interpreter', 'view:interpreter'], ['bot', 'Agents', 'view:agents'], ['images', 'Projects', 'view:projects'], ['folder-search', 'Files', 'view:files'], ['workflow', 'Shortcuts', 'view:workflows'], ['wrench', 'Tools', 'view:tools'], ['blocks', 'Connect apps', 'view:apps'],
  ['map', 'Map', 'view:map'], ['cloud-sun', 'Weather', 'view:weather'], ['bell', 'Alerts', 'view:alerts'], ['hourglass', 'Screen time', 'view:time'], ['chart-column', 'Weekly report', 'view:report'], ['clipboard-list', 'Clipboard', 'view:clips'], ['cpu', 'This computer', 'view:system'], ['sparkle', 'AI and voice', 'view:core'], ['settings', 'Settings', 'settings:']
]
const WINDOW = [['mute', 'mic', 'Mute (Ctrl+M)'], ['window:mini', 'picture-in-picture-2', 'Small orb'], ['window:minimize', 'minus', 'Minimise'], ['fullscreen', 'maximize', 'Full screen (F11)'], ['window:close', 'x', 'Hide to the tray']] as const
const CHIPS = [['briefing', 'Brief me'], ['focus', 'Start focus'], ['quiet', 'Quiet mode'], ['type', 'Type to me'], ['view:tasks:new', 'New task'], ['view:calendar:new', 'New reminder']] as const
const METERS = [['cpu', 'Processor'], ['ram', 'Memory'], ['disk', 'Disk']] as const
const panel = (id: string, title: string, act: string, body: string) => `<section class="panel" id="p-${id}" aria-label="${title}">${button(act, 'class="head"', `<h2>${title}</h2>${icon('chevron-right')}`)}${body}</section>`

const markup = (): string => `
<nav id="menu" aria-label="Sections">${NAV.map(([i, label, act]) => button(act, `aria-label="${label}"${act === 'view:home' ? ' aria-current="page"' : ''}`, `${icon(i)}<span>${label}</span>${act === 'view:tasks' ? '<em id="n-todos" hidden></em>' : ''}`)).join('')}</nav>
<header id="when"><strong id="clock"></strong><span id="date"></span>${button('view:weather', 'id="weather"', '')}${button('view:alerts', 'id="alert" hidden', '')}</header>
<div id="tools"><label id="search">${icon('search')}<input id="query" type="text" maxlength="200" placeholder="Search" aria-label="Search" autocomplete="off" spellcheck="false" /></label>${WINDOW.map(([act, i, label]) => button(act, `aria-label="${label}" title="${label}"`, icon(i))).join('')}</div>
${panel('todo', 'To do', 'view:tasks', '<ul id="todo"></ul>')}
${panel('system', 'This computer', 'view:system', METERS.map(([id, label]) => `<div class="meter"><span>${label}</span><i id="${id}-bar"></i><b id="${id}"></b></div>`).join(''))}
${panel('agents', 'Agents', 'view:agents', `<ul>${Object.entries(AGENTS).map(([id, name]) => `<li>${button(`agent:${id}`, '', `<i class="dot" id="dot-${id}"></i>${name}<small id="a-${id}">Ready</small>`)}</li>`).join('')}</ul>`)}
<p id="voice-state" role="status"></p>
<div id="chips">${CHIPS.map(([act, label]) => button(act, act === 'focus' || act === 'quiet' ? `id="${act}"` : '', label)).join('')}</div>
<section class="panel" id="view" hidden></section>`

export class Hud {
  private readonly text = new Map<string, HTMLElement>()
  zoom = 1
  home = true
  marks: Mark[] = []
  walls: Wall[] = []
  services: ServiceCard[] = []
  private upcoming: HudData['upcoming'] = []
  private focus: HudData['focus'] = null
  quiet: HudData['quiet'] = null
  private state = ''
  private shownTodos = ''

  constructor(readonly root: HTMLElement, onAction: (act: string) => void) {
    root.innerHTML = markup()
    for (const node of root.querySelectorAll<HTMLElement>('[id]')) this.text.set(node.id, node)
    root.addEventListener('click', (event) => {
      const act = (event.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act
      if (act) onAction(act)
    })
    this.tick()
    setInterval(() => this.tick(), 1000)
    new ResizeObserver(() => this.layout()).observe(document.body)
    this.layout()
  }

  get mini(): boolean { return document.body.classList.contains('mini') }

  layout(): void {
    this.zoom = Math.max(0.42, Math.min(1.8, innerWidth / WIDTH, innerHeight / HEIGHT))
    document.documentElement.style.setProperty('--z', String(this.zoom))
    const { x, y } = this.place(true)
    const panels = [...this.root.querySelectorAll<HTMLElement>(':scope > .panel:not(#view)')]
    this.walls = [...panels, this.text.get('when')!].map((n) => n.getBoundingClientRect())
    panels.forEach((n, i) => {
      // Each edge is brightest where it is nearest to him.
      n.style.setProperty('--lx', `${(x - this.walls[i]!.left) / this.zoom}px`)
      n.style.setProperty('--ly', `${(y - this.walls[i]!.top) / this.zoom}px`)
    })
    this.root.dispatchEvent(new Event('layout'))
  }

  /** Where JARVIS stands, and how large he is. */
  place(home = this.home): Place {
    if (this.mini) return { x: innerWidth / 2, y: innerHeight / 2, r: Math.min(innerWidth, innerHeight) * 0.3, dial: false }
    if (!home) return { x: 38 * this.zoom, y: 38 * this.zoom, r: 13 * this.zoom, dial: false }
    return { x: innerWidth / 2, y: innerHeight * 0.395, r: Math.min(innerHeight * 0.195, innerWidth * 0.125), dial: true }
  }
  /** How much of the quiet time or the focus session is left, 1 to 0, or null. */
  focusLeft(): number | null {
    const now = this.quiet ?? this.focus
    return now && this.home ? Math.max(0, (now.until - Date.now()) / (now.until - now.from)) : null
  }

  private set(id: string, value: string): void {
    const node = this.text.get(id)
    if (node && node.textContent !== value) node.textContent = value
  }

  private tick(): void {
    const now = new Date()
    this.set('clock', now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }))
    this.set('date', now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))
    const from = new Date().setHours(0, 0, 0, 0)
    const to = new Date(from).setDate(new Date(from).getDate() + 1)
    this.marks = this.upcoming.filter((e) => e.dueAt >= from && e.dueAt < to).map((e) => {
      const at = new Date(e.dueAt)
      return { hour: at.getHours() + at.getMinutes() / 60, past: e.done || e.dueAt < Date.now(), text: e.text === 'timer' ? 'Timer' : e.text, time: at.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) }
    })
    if (this.focus && this.focus.until < Date.now()) this.focus = null
    if (this.quiet && this.quiet.until < Date.now()) this.quiet = null
    const left = this.focus ? Math.ceil((this.focus.until - Date.now()) / 1000) : 0
    document.body.classList.toggle('focus', !!(this.focus || this.quiet) && this.home)
    this.set('focus', this.focus ? 'End focus' : 'Start focus')
    this.set('quiet', this.quiet ? 'End quiet mode' : 'Quiet mode')
    this.set('voice-state', this.quiet ? `Quiet until ${new Date(this.quiet.until).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}` : this.focus && this.state === 'Tap me to talk' ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : this.state)
  }

  /** Every value here is measured or stored. Nothing is made up. */
  update(d: HudData): void {
    for (const [id] of METERS) {
      this.set(id, `${d[id]}%`)
      const bar = this.text.get(`${id}-bar`)!
      bar.style.setProperty('--n', `${d[id]}%`)
      bar.classList.toggle('high', d[id] > 90)
    }
    const words = { standby: 'Ready', working: 'Working', done: 'Finished', failed: 'Did not finish' }
    for (const a of d.agents) { this.set(`a-${a.id}`, words[a.status]); const dot = this.text.get(`dot-${a.id}`); if (dot) dot.dataset.state = a.status }
    this.set('n-todos', String(d.todos))
    this.text.get('n-todos')!.hidden = !d.todos
    this.set('weather', d.weather ? `${Math.round(d.weather.celsius)}°, ${d.weather.sky} in ${d.weather.place.split(',')[0]}` : 'Set your city for the weather')
    const urgent = d.feed.find((f) => f.tag === 'WARN' || f.tone === 'red')
    const alert = this.text.get('alert')!
    alert.hidden = !urgent
    if (urgent) { this.set('alert', urgent.title); alert.dataset.act = urgent.act; alert.title = urgent.sub }
    this.services = d.services
    this.upcoming = d.upcoming
    this.focus = d.focus
    this.quiet = d.quiet
    this.tick()
  }

  todos(all: Todo[], done: (todo: Todo) => void): void {
    const open = all.filter((t) => !t.done).toSorted((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || b.createdAt - a.createdAt)
    const key = JSON.stringify(open)
    if (key === this.shownTodos) return
    this.shownTodos = key
    const when = (at: number) => at < Date.now() ? 'Overdue' : new Date(at).toDateString() === new Date().toDateString() ? 'Today' : new Date(at).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
    this.text.get('todo')!.replaceChildren(...(open.length ? open.slice(0, 4).map((t) => {
      const tick = el('button', { type: 'button', className: 'tick', ariaLabel: `Done: ${t.text}`, onclick: () => { tick.classList.add('on'); done(t) } })
      return el('li', {}, tick, el('span', { translate: false }, t.text), ...(t.dueAt ? [el('small', { className: t.dueAt < Date.now() ? 'late' : '' }, when(t.dueAt))] : []))
    }) : [el('li', { className: 'none' }, 'Your list is clear.')]))
    this.layout()
  }

  /** Shows a tab in place of the panels, or the panels again. */
  show(view: string): void {
    this.home = view === 'home'
    document.body.classList.toggle('viewing', !this.home)
    this.text.get('view')!.hidden = this.home
    for (const b of this.root.querySelectorAll<HTMLElement>('#menu button')) {
      if (b.dataset.act === `view:${view}`) b.setAttribute('aria-current', 'page')
      else b.removeAttribute('aria-current')
    }
    if (this.home) this.layout()
    this.tick()
  }

  say(state: string): void { this.state = state; this.tick() }
  muted(on: boolean): void {
    const b = this.root.querySelector<HTMLElement>('[data-act="mute"]')!
    b.innerHTML = icon(on ? 'mic-off' : 'mic')
    b.title = b.ariaLabel = on ? 'Unmute (Ctrl+M)' : 'Mute (Ctrl+M)'
    b.classList.toggle('on', on)
  }
}
