import type { FeedItem, HudData, ServiceCard } from '../../shared/types'
import { el } from './dom'
import { icon } from './icons'

/** The design is drawn on a fixed 860 x 482 grid and zoomed to the window, so proportions never change. */
export const WIDTH = 860
export const HEIGHT = 482

const at = (x: number, y: number, w: number, h: number) => `data-box="${x},${y},${w},${h}"`
/** Clicking a part of the interface sends its data-act to main.ts, for example "view:tasks" or "settings:keys". */
const button = (id: string, attributes: string, inner: string) => `<button type="button" data-act="${id}" ${attributes}>${inner}</button>`
/** Makes a whole row or card clickable without changing how it looks. */
const hit = (act: string, label: string) => button(act, `class="hit" aria-label="${label}"`, '')
const more = (text: string) => `${text}<i class="more">${icon('chevron-right')}</i>`

const NAV: [string, string, string, string?][] = [
  ['layout-dashboard', 'Command Center', 'home'], ['brain', 'AI Core', 'core'], ['bot', 'Agents', 'agents'], ['file-text', 'Tasks', 'tasks', 'todos'], ['calendar', 'Calendar', 'calendar'],
  ['database', 'Memory', 'memory'], ['message-square', 'Conversations', 'talks', 'exchanges'], ['boxes', 'Knowledge Base', 'notes'], ['wrench', 'Tools & Skills', 'tools', 'tools'], ['workflow', 'Workflows', 'workflows']
]
const OVERVIEW: [string, string, string, string, string][] = [
  ['brain', 'AI Core', 'cyan', 'o-core', 'view:core'], ['database', 'Memory', 'blue', 'o-memory', 'view:memory'], ['mic', 'Voice', 'green', 'o-voice', 'settings:voice'],
  ['bot', 'Agents', 'purple', 'o-agents', 'view:agents'], ['boxes', 'LLMs', 'amber', 'o-llms', 'settings:keys'], ['shield-check', 'System', 'green', 'o-system', 'view:system']
]
const AGENTS: [string, string, string, string][] = [
  ['code-xml', 'Coding Agent', 'coding', 'green'], ['search', 'Research Agent', 'research', 'cyan'], ['database', 'Memory Agent', 'memory', 'purple'],
  ['globe', 'Browser Agent', 'browser', 'amber'], ['list-checks', 'Task Agent', 'task', 'blue'], ['circle-check', 'System Agent', 'system', 'green']
]
const SERVICES: [string, string, string, string][] = [
  ['asterisk', 'Claude', 'claude', 'purple'], ['aperture', 'OpenAI', 'openai', 'green'], ['sparkle', 'Gemini', 'gemini', 'cyan'],
  ['zoom-in', 'Groq', 'groq', 'amber'], ['volume-2', 'ElevenLabs', 'elevenlabs', 'grey'], ['fish', 'Fish Audio', 'fish', 'cyan'],
  ['mic', 'Listening', 'listening', 'purple'], ['sun', 'Open-Meteo', 'weather', 'amber'], ['refresh-cw', 'Updates', 'updates', 'green']
]
const SERVICE_ACTS: Record<string, string> = { listening: 'settings:keys', weather: 'view:weather', updates: 'view:system' }
const RANGES = ['Today', 'Tomorrow', 'This week'] as const
const DAY = 86_400_000

const panel = (id: string, box: [number, number, number, number], title: string, body: string) =>
  `<section class="panel" id="p-${id}" aria-label="${title}" ${at(...box)}><h2>${title}</h2>${body}</section>`

function gauge(id: string, label: string, x: number, value: number): string {
  return `<div class="gauge" ${at(x - 20, 42, 40, 40)}><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /><circle id="${id}-arc" class="lit" cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="${value} 100" /></svg><span>${label}</span><b id="${id}">${value}%</b></div>`
}

const markup = (): string => `
<div class="backdrop"></div>
<div id="chamber" ${at(268, 40.5, 414, 162)}></div>
<canvas id="core" ${at(262, 30, 427, 177)} aria-hidden="true"></canvas>
<div id="title" ${at(393, 95, 160, 62)}><strong>JARVIS</strong><span>AI CORE</span><small id="version"></small></div>

<aside class="frame" id="p-side" ${at(6, 4, 127, 427)}></aside>
<header id="brand" ${at(7, 5, 126, 35)}><svg viewBox="0 0 24 24"><circle class="dash" cx="12" cy="12" r="9.6" /><circle class="ring" cx="12" cy="12" r="5.6" /><circle class="dot" cx="12" cy="12" r="2.7" /></svg><strong>JARVIS</strong><span>COMMAND CENTER</span></header>
<nav id="menu" aria-label="Sections">${NAV.map(([i, label, view, badge], n) => {
    const inner = `${icon(i)}<span>${label}</span>${badge ? `<em id="n-${badge}">0</em>` : ''}`
    const box = at(13, 47.5 + n * 22.6, 103, 20.4)
    return button(`view:${view}`, `${n ? '' : 'class="here"'} ${box}`, inner)
  }).join('')}</nav>
<i id="scroll" ${at(129.2, 48, 2.2, 189)}></i>
<section class="frame inner" id="p-voice" aria-label="Voice status" ${at(13, 279, 113, 121)}>
  <h2>VOICE STATUS</h2>${button('settings:voice', 'class="corner" aria-label="Voice settings"', icon('chevron-right'))}<p id="voice-state" ${at(0, 50, 113, 10)}>Ready</p>
  ${button('talk', `id="orb" aria-label="Tap to speak" ${at(30.5, 55.8, 52.4, 52.4)}`, `<i></i><i></i><i></i>${icon('mic')}`)}<p ${at(0, 105, 113, 10)}>Tap to Speak</p>
</section>
${button('focus', `class="pill" id="focus" aria-pressed="false" ${at(19.5, 407.5, 100, 17)}`, `${icon('zap')}<span id="focus-text">Focus Mode</span>`)}

<div id="status" ${at(139.5, 9, 119, 22)}><svg viewBox="0 0 119 22" preserveAspectRatio="none"><path d="M8 .5H118.5L112 21.5H.5Z" /><path d="M16 3.5H99Q105 11 99 18.5H16Q10 11 16 3.5Z" /></svg><b>SYSTEM STATUS</b><span id="status-text">OPTIMAL</span></div>
<div id="when" ${at(371, 6, 120, 26)}><span id="date"></span><b id="clock"></b></div>
${([['window:mini', 'picture-in-picture-2', 'Small orb'], ['window:minimize', 'minus', 'Minimise'], ['fullscreen', 'maximize', 'Full screen (F11)'], ['window:close', 'x', 'Hide to the tray']] as const).map(([id, i, label], n) => button(id, `class="square window" aria-label="${label}" title="${label}" ${at(519 + n * 20, 10.5, 18, 19)}`, icon(i))).join('')}
<div id="search" ${at(604.5, 10.5, 116, 19)}>${icon('search')}<input id="query" type="text" maxlength="200" placeholder="Search…" aria-label="Search" autocomplete="off" spellcheck="false" />${button('fullscreen', 'aria-label="Full screen" title="Full screen"', icon('scan'))}</div>
${([['view:home', 'layout-grid', 734, 'Command Center'], ['view:alerts', 'bell', 756.5, 'Alerts'], ['settings:', 'settings', 779, 'Settings']] as const).map(([id, i, x, label]) => button(id, `class="square" aria-label="${label}" title="${label}" ${at(x - 9, 10.5, 18, 19)}`, icon(i))).join('')}
${button('settings:general', `class="pill" id="operator" ${at(792.5, 9.5, 58, 20.5)}`, `<span><b>Operator</b><small id="operator-name"></small></span><i>${icon('circle-user')}</i>`)}

${panel('overview', [139.5, 40.5, 123, 162], 'AI CORE OVERVIEW', `<ul class="rows">${OVERVIEW.map(([i, name, tone, id, act]) => `<li class="${tone}"><i>${icon(i)}</i><b>${name}</b><small id="${id}"></small>${hit(act, name)}</li>`).join('')}</ul>`)}
${panel('feed', [683.5, 40.5, 167.5, 162], 'LIVE INTELLIGENCE FEED', `<span class="live">LIVE</span><ul class="rows" id="feed"></ul>${button('view:alerts', 'class="link end"', more('View All Intelligence'))}`)}
${panel('agents', [139.5, 207.5, 356.5, 102], 'ACTIVE AGENTS', `${button('view:agents', 'class="aside"', 'View All ›')}<ul class="cards">${AGENTS.map(([i, name, id, tone]) => `<li class="${tone}"><i>${icon(i)}</i><b>${name}</b><small id="a-${id}">Standby</small><u id="done-${id}" hidden>${icon('check')}</u>${hit(`agent:${id}`, name)}</li>`).join('')}</ul>`)}
${panel('timeline', [502.5, 207.5, 188.5, 102], 'MISSION TIMELINE', `${button('range', 'class="aside grey" title="Today, tomorrow or this week"', `<span id="range">Today</span> ${icon('chevron-down')}`)}<ol id="day"></ol>${button('view:calendar', 'class="link"', more('View Full Schedule'))}`)}
${panel('quick', [699.5, 207.5, 151.5, 102], 'QUICK COMMANDS', `<div class="quick">${([['view:tasks:new', 'plus', 'Start New Task'], ['view:calendar:new', 'calendar', 'Open Calendar'], ['talk', 'mic', 'Start Voice Chat'], ['view:workflows', 'play', 'Run Workflow']] as const).map(([id, i, label]) => button(id, '', `<i>${icon(i)}</i>${label}`)).join('')}</div>`)}
${panel('monitor', [139.5, 314.5, 186.5, 107.5], 'SYSTEM MONITOR', gauge('cpu', 'CPU', 34, 0) + gauge('ram', 'RAM', 93, 0) + gauge('disk', 'Disk', 152, 0) + hit('view:system', 'System details'))}
${panel('memory', [333.5, 314.5, 172.5, 107.5], 'MEMORY INSIGHTS', `${button('view:memory', 'class="link"', more('View Memory Map'))}<dl><dt>Memories</dt><dd id="m-memories">0</dd><dt>Session Turns</dt><dd id="m-turns">0</dd><dt>Tool Calls</dt><dd id="m-tools">0</dd></dl>`)}
${panel('llm', [513.5, 314.5, 337.5, 107.5], 'LLM STATUS', `<span class="aside" id="llm-count"></span><ul class="cards">${SERVICES.map(([i, name, id, tone]) => `<li class="${tone}" id="llm-${id}"><i>${icon(i)}</i><b>${name}</b><small>Not linked</small>${hit(SERVICE_ACTS[id] ?? `service:${id}`, name)}</li>`).join('')}</ul>${button('settings:keys', 'class="link"', more('Manage Providers'))}`)}

<footer id="p-dock" class="frame" ${at(3, 442.5, 851, 39)}>
  <div class="fact blue" ${at(10, 9, 63, 21.5)}>${icon('map-pin')}<small>Location</small><b id="place">Not set</b>${hit('settings:general', 'Change the city')}</div>
  <div class="fact amber" ${at(78, 9, 62, 21.5)}>${icon('sun')}<small>Weather</small><b id="weather">No data</b>${hit('view:weather', 'Weather forecast')}</div>
  <div class="fact green" ${at(145, 9, 64, 21.5)}>${icon('wifi')}<small>Network</small><b id="network">Checking</b>${hit('view:system', 'System details')}</div>
  ${button('talk', `id="talk" ${at(362.5, 5, 195, 27.5)}`, '<b>TALK TO JARVIS</b><span id="talk-state">Ready when you are</span>')}
  ${button('briefing', `id="briefing" ${at(768.5, 9.5, 73, 17.5)}`, `${icon('play')}Executive Briefing`)}
</footer>
<section class="panel" id="view" hidden ${at(139.5, 40.5, 711.5, 381.5)}></section>
<canvas id="lights" ${at(0, 0, WIDTH, HEIGHT)} aria-hidden="true"></canvas>`

export class Hud {
  private readonly text = new Map<string, HTMLElement>()
  zoom = 1
  private range = 0
  private upcoming: HudData['upcoming'] = []
  private focus: HudData['focus'] = null
  stars: HudData['stars'] = { count: 0, links: [] }
  private feedShown = ''
  /** Which agents are working, for the moving waveforms. */
  busy: boolean[] = [false, false, false, false]

  constructor(readonly root: HTMLElement, onAction: (act: string) => void) {
    root.innerHTML = markup()
    for (const node of root.querySelectorAll<HTMLElement>('[data-box]')) {
      const [x, y, w, h] = node.dataset.box!.split(',')
      Object.assign(node.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` })
    }
    for (const node of root.querySelectorAll<HTMLElement>('[id]')) this.text.set(node.id, node)
    root.addEventListener('click', (event) => {
      const id = (event.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act
      if (id === 'range') { this.range = (this.range + 1) % RANGES.length; this.set('range', RANGES[this.range]!); this.day() }
      else if (id) onAction(id)
    })
    this.day()
    this.tick()
    setInterval(() => this.tick(), 1000)
    new ResizeObserver(() => this.layout()).observe(document.body)
    this.layout()
  }

  layout(): void {
    if (document.body.classList.contains('mini')) {
      // Only the globe, with its centre in the middle of the small window.
      this.zoom = Math.min(innerWidth, innerHeight) / 186
      Object.assign(this.root.style, { zoom: String(this.zoom), left: `${innerWidth / this.zoom / 2 - 473}px`, top: `${innerHeight / this.zoom / 2 - 122}px` })
      this.root.dispatchEvent(new Event('layout'))
      return
    }
    this.zoom = Math.min(innerWidth / WIDTH, innerHeight / HEIGHT)
    // "zoom" lays the page out again at the real size, so text and lines stay sharp.
    Object.assign(this.root.style, { zoom: String(this.zoom), left: `${(innerWidth / this.zoom - WIDTH) / 2}px`, top: `${(innerHeight / this.zoom - HEIGHT) / 2}px` })
    this.root.dispatchEvent(new Event('layout'))
  }

  set(id: string, value: string): void {
    const node = this.text.get(id)
    if (node && node.textContent !== value) node.textContent = value
  }

  private tick(): void {
    const now = new Date()
    this.set('date', `${now.toLocaleDateString('en-GB', { weekday: 'long' })}, ${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`)
    this.set('clock', now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).toLowerCase())
    this.countdown()
  }

  private countdown(): void {
    const left = this.focus ? Math.max(0, Math.ceil((this.focus.until - Date.now()) / 1000)) : 0
    this.set('focus-text', this.focus ? `Focus ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Focus Mode')
    const pill = this.text.get('focus')!
    if (pill.ariaPressed !== String(!!this.focus)) pill.ariaPressed = String(!!this.focus)
    pill.style.setProperty('--done', this.focus ? `${100 - (100 * left * 1000) / (this.focus.until - this.focus.from)}%` : '0%')
  }

  /** The timeline: reminders and dated tasks for the chosen range. */
  private day(): void {
    const now = Date.now()
    const midnight = new Date().setHours(0, 0, 0, 0)
    const [from, to] = [[midnight, midnight + DAY], [midnight + DAY, midnight + 2 * DAY], [midnight, midnight + 7 * DAY]][this.range]!
    const rows = this.upcoming.filter((e) => e.dueAt >= from! && e.dueAt < to!).slice(0, 4)
    const tones = ['cyan', 'blue', 'amber', 'cyan']
    this.text.get('day')!.replaceChildren(...(rows.length ? rows.map((e, i) => {
      const time = new Date(e.dueAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }).split(' ')
      const minutes = Math.round((e.dueAt - now) / 60_000)
      const when = e.done ? 'Done' : minutes < 0 ? 'Overdue' : minutes < 60 ? `In ${minutes} min` : minutes < 1440 ? `In ${Math.floor(minutes / 60)}h ${minutes % 60}m` : `In ${Math.round(minutes / 1440)} days`
      const bar = el('i')
      bar.style.setProperty('--fill', `${100 * (e.done ? 1 : Math.max(0.05, Math.min(1, 1 - minutes / (this.range === 2 ? 10_080 : 1440))))}%`)
      return el('li', { className: tones[i]! }, el('time', {}, `${time[0]} ${time[1]!.toLowerCase()}`), el('b', {}, e.text === 'timer' ? 'Timer' : e.text), bar, el('small', {}, when))
    }) : [el('li', { className: 'none' }, el('b', {}, this.range === 1 ? 'Nothing planned for tomorrow' : this.range === 2 ? 'Nothing planned this week' : 'Nothing planned for today'))]))
  }

  private feed(items: FeedItem[]): void {
    const key = JSON.stringify(items)
    if (key === this.feedShown) return
    this.feedShown = key
    const list = this.text.get('feed')!
    // Keep the keyboard position when a line changes under it.
    const focused = [...list.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement)
    list.replaceChildren(...items.map((f) => {
      const li = el('li', { className: f.tone })
      li.innerHTML = `<i>${icon(f.icon)}</i><b></b><small></small>${f.tag ? `<em>${f.tag}</em>` : '<span class="view">View Tasks</span>'}`
      li.querySelector('b')!.textContent = f.title
      li.querySelector('small')!.textContent = f.sub
      const open = el('button', { type: 'button', className: 'hit', ariaLabel: `${f.title}. ${f.sub}` })
      open.dataset.act = f.act
      li.append(open)
      return li
    }))
    if (focused >= 0) list.querySelectorAll('button')[focused]?.focus()
  }

  private services(cards: ServiceCard[]): void {
    for (const c of cards) {
      const node = this.text.get(`llm-${c.id}`)
      if (!node) continue
      node.classList.toggle('on', c.on)
      const small = node.querySelector('small')!
      if (small.textContent !== c.state) small.textContent = c.state
    }
  }

  /** Every value here is measured or stored. Nothing is made up. */
  update(d: HudData): void {
    for (const [id, value] of [['cpu', d.cpu], ['ram', d.ram], ['disk', d.disk]] as const) {
      this.set(id, `${value}%`)
      this.text.get(`${id}-arc`)!.setAttribute('stroke-dasharray', `${value} 100`)
    }
    this.set('n-todos', String(d.todos))
    this.set('n-exchanges', String(d.exchanges))
    this.set('n-tools', String(d.tools))
    this.set('m-memories', d.memories.toLocaleString('en-GB'))
    this.set('m-turns', String(d.turns))
    this.set('m-tools', String(d.toolCalls))
    this.set('o-memory', `${d.memories.toLocaleString('en-GB')} Stored`)
    this.set('o-core', d.ai ? 'Active' : 'Needs a key')
    this.set('o-voice', d.muted ? 'Muted' : d.voice ? 'Online' : 'Needs a key')
    const busy = d.cpu > 90 || d.ram > 92
    this.set('status-text', !d.online ? 'OFFLINE' : busy ? 'BUSY' : 'OPTIMAL')
    this.set('o-system', busy ? 'Under load' : 'Optimal')
    this.root.classList.toggle('busy', busy || !d.online)
    const working = d.agents.filter((a) => a.status === 'working').length
    this.set('o-agents', working ? `${working} Running` : 'Standby')
    const words = { standby: 'Standby', working: 'Active', done: 'Finished', failed: 'Did not finish' }
    d.agents.forEach((a) => { this.set(`a-${a.id}`, words[a.status]); this.text.get(`done-${a.id}`)!.hidden = a.status !== 'done' })
    this.busy = d.agents.map((a) => a.status === 'working')
    this.feed(d.feed)
    this.services(d.services)
    const linked = d.services.slice(0, 6).filter((s) => s.on).length
    this.set('llm-count', `${linked} Connected`)
    this.set('o-llms', `${d.services.slice(0, 4).filter((s) => s.on).length} Connected`)
    this.set('network', d.online ? 'Online' : 'Offline')
    this.set('place', d.weather?.place ?? 'Set your city')
    this.set('weather', d.weather ? `${Math.round(d.weather.celsius)}°C ${d.weather.sky.replace(/^./, (c) => c.toUpperCase())}` : 'No data')
    this.set('operator-name', d.address.replace(/^./, (c) => c.toUpperCase()))
    this.set('version', `v${d.version}`)
    this.upcoming = d.upcoming
    this.focus = d.focus
    this.stars = d.stars
    this.countdown()
    this.day()
  }

  /** Shows a tab in place of the panels, or the panels again. */
  show(view: string): void {
    this.root.classList.toggle('viewing', view !== 'home')
    this.text.get('view')!.hidden = view === 'home'
    for (const b of this.root.querySelectorAll<HTMLElement>('#menu button')) {
      const here = b.dataset.act === `view:${view}`
      b.classList.toggle('here', here)
      b.setAttribute('aria-current', here ? 'page' : 'false')
    }
  }

  say(state: string, bar: string): void { this.set('voice-state', state); this.set('talk-state', bar) }
}
