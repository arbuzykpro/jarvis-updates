import { sayRelease, VERSION } from '../shared/about'
import type { UiLanguage } from '../shared/language'
import { toEnglish } from '../shared/speech'
import { readYear, yearText } from '../shared/year'
import { interpretRequest, type Lang } from '../shared/languages'
import { spokenRoutine } from '../shared/routine'
import type { Repeat } from '../shared/repeat'
import { scaleOf } from '../shared/scale'
import { MAX_QUIET } from '../shared/quiet'
import { readApp } from '../shared/apps'
import { readFind } from '../shared/finder'
import { readRule } from '../shared/rules'
import { calculate } from './calc'

/** What a clear command means: either a tool with its input, or a line JARVIS can say at once. */
export type Instant =
  | { tool: string; input: Record<string, unknown>; say: (result: any) => string }
  | { special: 'briefing' | 'review' | 'week' | 'weather' | 'help' | 'map' | 'close-map' | 'agent-answer' }
  | { line: string }
  /** Starts the interpreter, with these two languages or the last ones. */
  | { interpret: [Lang, Lang] | null }

interface Situation { now: number; city: string; address: string; waiting: boolean; language?: UiLanguage }

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, 'twenty-five': 25, 'twenty five': 25, thirty: 30, forty: 40, 'forty-five': 45, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90 }
const NUMBER = `(?:\\d+(?:\\.\\d+)?|${Object.keys(NUMBERS).toSorted((a, b) => b.length - a.length).join('|')})`
const UNIT = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)'
const DURATION = `(?:half an hour|(?:${NUMBER}[ -]and a half|${NUMBER})[ -]${UNIT}(?: and a half)?(?:(?:,? and |,? )${NUMBER}[ -]${UNIT})?)`
const TIME = '(?:noon|midnight|\\d{1,2}(?:[:.]\\d{2})? ?(?:a\\.?m\\.?|p\\.?m\\.?)|\\d{1,2}[:.]\\d{2})'
const DAY = '(?:today|tonight|tomorrow(?: morning| evening)?|every day|daily|every weekday|on weekdays)'
const rule = (source: string) => new RegExp(`^${source}$`, 'i')
const number = (s: string) => NUMBERS[s.toLowerCase()] ?? Number(s)

/** "an hour and a half" or "2 minutes and 30 seconds", in seconds. */
export function duration(text: string): number {
  const s = text.toLowerCase()
  if (s === 'half an hour') return 1800
  let total = 0
  for (const [, n, half, unit, later] of s.matchAll(new RegExp(`(${NUMBER})([ -]and a half)?[ -](${UNIT})( and a half)?`, 'g'))) {
    const size = unit!.startsWith('h') ? 3600 : unit!.startsWith('m') ? 60 : 1
    total += (number(n!) + (half || later ? 0.5 : 0)) * size
  }
  return Math.round(total)
}

/** The next moment a spoken time means. Null when it could be morning or evening, or has passed today. */
export function moment(time: string, day: string, now: number): { at: number; repeat?: Repeat } | null {
  const t = time.toLowerCase().replaceAll('.', (c, i: number, all: string) => (/\d/.test(all[i + 1] ?? '') ? ':' : ''))
  const d = day.toLowerCase()
  let hours: number
  let minutes = 0
  if (t === 'noon') hours = 12
  else if (t === 'midnight') hours = 0
  else {
    const [, h, m, half] = /^(\d{1,2})(?::(\d{2}))? ?(am|pm)?$/.exec(t) ?? []
    if (!h) return null
    hours = Number(h)
    minutes = Number(m ?? 0)
    if (half) { if (hours < 1 || hours > 12) return null; hours = (hours % 12) + (half === 'pm' ? 12 : 0) }
    else if (hours >= 1 && hours <= 12 && !/^0/.test(h)) {
      if (/tonight|evening/.test(d)) hours = hours === 12 ? 0 : hours + 12
      else if (!/morning/.test(d)) return null
    }
  }
  if (hours > 23 || minutes > 59) return null
  const at = new Date(now)
  at.setHours(hours, minutes, 0, 0)
  const midnight = t === 'midnight' || (/tonight/.test(d) && hours === 0)
  if (/^tomorrow/.test(d) || midnight) at.setDate(at.getDate() + 1)
  const repeat: Repeat | undefined = /weekday/.test(d) ? 'weekdays' : /every day|daily/.test(d) ? 'daily' : undefined
  if (at.getTime() <= now) {
    if (/^(today|tonight)/.test(d)) return null
    at.setDate(at.getDate() + 1)
  }
  while (repeat === 'weekdays' && (at.getDay() === 0 || at.getDay() === 6)) at.setDate(at.getDate() + 1)
  return { at: at.getTime(), ...(repeat ? { repeat } : {}) }
}

const local = (ms: number) => { const d = new Date(ms); const two = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` }
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })
export function spokenDuration(seconds: number): string {
  const parts = ([['hour', Math.floor(seconds / 3600)], ['minute', Math.floor(seconds / 60) % 60], ['second', seconds % 60]] as const).filter(([, n]) => n > 0).map(([unit, n]) => `${n} ${unit}${n === 1 ? '' : 's'}`)
  return parts.join(' and ') || 'no time'
}
const spokenDay = (ms: number, now: number) => {
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `on ${new Date(ms).toLocaleDateString('en-GB', { weekday: 'long' })}`
}
const list = (items: string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export const SITES: Record<string, string> = { youtube: 'https://www.youtube.com', gmail: 'https://mail.google.com', google: 'https://www.google.com', 'google maps': 'https://maps.google.com', 'google drive': 'https://drive.google.com', github: 'https://github.com', wikipedia: 'https://www.wikipedia.org', reddit: 'https://www.reddit.com', netflix: 'https://www.netflix.com', whatsapp: 'https://web.whatsapp.com', chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', amazon: 'https://www.amazon.com', facebook: 'https://www.facebook.com', instagram: 'https://www.instagram.com', twitter: 'https://x.com', x: 'https://x.com', linkedin: 'https://www.linkedin.com' }

type Rule = [RegExp, (m: string[], s: Situation) => Instant | null]
const RULES: Rule[] = [
  [/^(?:what(?:'s| is) the time|what time is it|tell me the time|the time|time)(?: right)?(?: now)?$/i, (_m, s) => ({ line: `It is ${clock(s.now)}, ${s.address}.` })],
  [/^(?:what(?:'s| is) (?:the date|today's date)(?: today)?|what day is (?:it|today)(?: today)?|(?:the )?date|today's date)$/i, (_m, s) => ({ line: `It is ${new Date(s.now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` })],

  [rule(`(?:set |start |create )?(?:a |an |my )?(?:timer (?:for )?(${DURATION})|(${DURATION}) timer)(?: (?:for|called|named) (?:the |my )?(.{1,60}))?`), ([, a, b, label]) => {
    const seconds = duration(a ?? b!)
    return seconds > 0 && seconds <= 604_800 ? { tool: 'set_timer', input: { seconds, ...(label ? { label } : {}) }, say: () => `${label ? `The ${label} timer` : 'Your timer'} is set for ${spokenDuration(seconds)}.` } : null
  }],
  [/^(?:cancel|stop) (?:the |my )?(?:(.{1,60}) )?timer$/i, ([, label]) => ({ tool: 'cancel_reminder', input: { which: label ?? 'timer' }, say: () => 'Done.' })],
  [rule(`remind me in (${DURATION}) (?:to|about|that) (.{1,280})`), ([, d, text], s) => remindIn(d!, text!, s)],
  [rule(`remind me (?:to|about|that) (.{1,280}?) in (${DURATION})`), ([, text, d], s) => remindIn(d!, text!, s)],
  [rule(`remind me (${DAY})(?: at (${TIME}))? (?:to|about|that) (.{1,280})`), ([, day, time, text], s) => time ? remindAt(time, day!, text!, s) : null],
  [rule(`remind me at (${TIME})(?: (${DAY}))? (?:to|about|that) (.{1,280})`), ([, time, day, text], s) => remindAt(time!, day ?? '', text!, s)],
  [rule(`remind me (?:to|about|that) (.{1,280}?) (${DAY}) at (${TIME})`), ([, text, day, time], s) => remindAt(time!, day!, text!, s)],
  [rule(`remind me (?:to|about|that) (.{1,280}?) at (${TIME})(?: (${DAY}))?`), ([, text, time, day], s) => remindAt(time!, day ?? '', text!, s)],
  [rule(`snooze(?: (?:it|that|this|the reminder))?(?: for (${DURATION}))?`), ([, d]) => { const minutes = d ? Math.max(1, Math.round(duration(d) / 60)) : 10; return minutes <= 1440 ? { tool: 'snooze_reminder', input: { minutes }, say: (r) => `I'll bring it back in ${count(r.minutes, 'minute')}.` } : null }],
  [/^(?:what are|what're|list|show(?: me)?|read(?: me)?|tell me) my reminders(?: and timers)?$|^what(?:'s| is) on my calendar$/i, (_m, s) => ({ tool: 'list_reminders', input: {}, say: (r: { text: string; seconds_left: number }[]) => r.length ? `You have ${count(r.length, 'entry').replace('entrys', 'entries')}: ${list(r.slice(0, 5).map((x) => { const at = s.now + x.seconds_left * 1000; return `${x.text === 'timer' ? 'a timer' : x.text}, ${spokenDay(at, s.now)} at ${clock(at)}` }))}.` : 'Nothing is planned.' })],

  [/^(?:add|put) (.{1,280}) (?:to|on) (?:my |the )?(?:to-?do|to do|task)s?(?: list)?$/i, ([, text]) => todo(text!)],
  [/^(?:add (?:a )?(?:new )?(?:task|to-?do)|new task|create a task)(?: to|:| called)? (.{1,280})$/i, ([, text]) => todo(text!)],
  [/^(?:what are|list|show(?: me)?|read(?: me)?|tell me) (?:my |the )(?:to-?dos?|to do|tasks)(?: list)?$|^what(?:'s| is) on my (?:to-?do|to do|task) list$/i, () => ({ tool: 'list_todos', input: {}, say: (r: { text: string; done: boolean; overdue?: boolean }[]) => {
    const open = r.filter((t) => !t.done).toSorted((a, b) => Number(!!b.overdue) - Number(!!a.overdue))
    return open.length ? `You have ${count(open.length, 'open task')}: ${list(open.slice(0, 5).map((t) => t.text))}${open.length > 5 ? ', to begin with' : ''}.` : 'Your to-do list is clear.'
  } })],
  [/^(?:mark|check off|tick off) (?:the )?(.{1,200}?)(?: task)?(?: as)? (?:done|complete|completed|finished)$|^(?:tick|check) off (?:the )?(.{1,200})$/i, ([, a, b]) => ({ tool: 'complete_todo', input: { which: a ?? b }, say: (r) => r.ambiguous ? `Several tasks match: ${list(r.ambiguous.slice(0, 4).map((t: { text: string }) => t.text))}. Which one?` : `Done: ${r.text}.` })],
  [/^(?:take|make|write|add) a note(?: that| to|:|,)? (.{1,2000})$|^note(?: that|:) (.{1,2000})$/i, ([, a, b]) => ({ tool: 'add_note', input: { text: capital(a ?? b!) }, say: () => 'Noted.' })],
  [/^remember that (.{2,290})$/i, ([, fact]) => ({ tool: 'remember', input: { fact: capital(fact!) }, say: () => "I'll remember that." })],

  [/^(?:(?:set|turn|change) )?(?:the )?volume (?:to |at |up to |down to )?(\d{1,3})(?: ?%| percent)?$/i, ([, n]) => Number(n) <= 100 ? volume({ level: Number(n) }) : null],
  [/^(?:turn (?:it |the volume |the sound )?up|turn up the (?:volume|sound)|volume up|louder)$/i, () => volume({ change: 10 })],
  [/^(?:turn (?:it |the volume |the sound )?down|turn down the (?:volume|sound)|volume down|quieter)$/i, () => volume({ change: -10 })],
  [/^(un)?mute (?:the )?(?:volume|sound|computer|pc|speakers?)$/i, ([, un]) => volume({ mute: !un })],
  [/^(?:play|pause|resume|unpause)(?: (?:the )?(?:music|video|song|playback))?$/i, () => media('play_pause')],
  [/^(?:next|skip)(?: (?:this|the))?(?: (?:song|track|video))?$/i, () => media('next')],
  [/^(?:previous|last)(?: (?:song|track|video))$|^go back a (?:song|track)$/i, () => media('previous')],

  [/^(minimi[sz]e|hide|restore|bring back|unminimi[sz]e) (?:everything|(?:all|every)(?: of)?(?: (?:the|my))?(?: (?:open|single|running))*(?: (?:windows?|apps?|applications?|programs?))?)(?: at once| again)?(?: on (?:my |the )?(?:pc|computer|laptop))?$|^(bring) (?:everything|(?:all )?(?:the |my )?(?:windows|apps)|them all) back$|^(bring back) (?:my|the) windows$|^(?:show|go to)(?: me)? (?:the |my )?desktop$/i, ([, a, b, c]) => minimize(/^(?:re|bring|un)/i.test(a ?? b ?? c ?? '') ? 'restore' : 'minimize')],
  [/^(minimi[sz]e|unminimi[sz]e) (?:the )?(.{1,60}?)(?: app| window)?$/i, ([, verb, app]) => /^(?:it|this|that|them|jarvis|yourself)$|\b(?:and|then|except|but)\b/i.test(app!) ? null : minimize(/^un/i.test(verb!) ? 'restore' : 'minimize', app)],
  [/^send (?:me )?(?:an? |some |the |this |my )?(?:files?|photos?|pictures?|documents?) (?:to|over to|onto) (?:my |the )?(?:i?phone|mobile)$/i, () => ({ tool: 'send_file', input: {}, say: (r) => r.said })],
  [/^(?:show|open|mirror)(?: me)? my (?:i ?phone|mobile)(?:['’]?s)?(?: screen)?(?: here| live| on (?:my |the |this )?(?:pc|computer|laptop))?$/i, () => ({ tool: 'iphone', input: { action: 'show' }, say: (r) => r.said })],
  [/^(?:close|hide|stop(?: showing)?) my (?:i ?phone|mobile)(?:['’]?s)?(?: screen| window)?$/i, () => ({ tool: 'iphone', input: { action: 'hide' }, say: (r) => r.said })],
  [/^(?:tell|ask) my (?:i ?phone|mobile) to (.{2,300})$/i, ([, text]) => ({ tool: 'iphone', input: { action: 'ask', text }, say: (r) => r.said })],
  [/^(?:ask|tell|let|have|get) (?:the |my |your )?(cod(?:e|ing)|research|memory|browser|task|system) agent (?:to )?(.{3,300})$/i, ([, who, task]) => ({ tool: 'start_agent', input: { agent: /^cod/i.test(who!) ? 'coding' : who!.toLowerCase(), task: capital(task!) }, say: (r) => r.said })],
  [/^(?:ask|tell|let|have|get) (?:the |your |my )?(?:agent team|team(?: of agents)?|agents) (?:to )?(.{3,300})$/i, ([, task]) => ({ tool: 'start_agent', input: { agent: 'team', task: capital(task!) }, say: (r) => r.said })],
  [/^(?:build|code|program|develop)(?: me)? (?:an? |some |the |my ).{3,290}$|^(?:make|create)(?: me)? an? (?:[\w-]+ ){0,4}(?:game|website|web ?site|web ?page|web ?app)\b.{0,220}$/i, ([task]) => ({ tool: 'start_agent', input: { agent: 'coding', task: capital(task!) }, say: (r) => r.said })],
  [/^(?:what did|read(?: me)?(?: out)?|tell me|say)(?: what)? (?:the |your |my )?(?:cod(?:e|ing) |research |memory |browser |task |system )?agent(?:'s)?(?: has)? ?(?:say|said|answer(?:ed)?|result|find|found|build|built|do|did|done)?$/i, () => ({ special: 'agent-answer' })],
  [/^(?:open|show)(?: me)?(?: the| my| your)? (?:world )?map$/i, () => ({ special: 'map' })],
  [/^(?:(?:show|open)(?: me)?|take me to|go to) (?:the |a )?(?:map|world|earth|borders)(?: of the world)? (?:in|of|from|as it was in) (.{1,20}?)(?: on the map)?$|^(?:travel|go) back (?:in time )?to (.{1,20})$/i, ([, a, b]) => pastMap('', a ?? b!)],
  [/^(?:show|find|open)(?: me)? (.{2,60}?) (?:in|from|as it was in) (.{1,20}) on (?:the |a |your )?map$|^(?:show|open)(?: me)? (europe|asia|africa|america|north america|south america|the middle east) (?:in|from|as it was in) (.{1,20})$/i, ([, a, b, c, d]) => /^(?:what|where|how|who|when|why)\b|\bhappen/i.test(a ?? '') ? null : pastMap(a ?? c!, b ?? d!)],
  [/^(?:go )?back to (?:today|the present|now)(?: on the map)?$/i, () => ({ special: 'map' })],
  [/^(?:close|hide) (?:the |your )?map$/i, () => ({ special: 'close-map' })],
  [/^(?:show|open|fly to|go to|zoom (?:in |out )?to|take me to)(?: me)? (.{2,60}?)(?: on (?:the|a|your) map)?$/i, ([, name]) => { const s = scaleOf(name!); return s && { tool: 'show_scale', input: { stops: [s.id] }, say: () => `${s.name}. ${s.text}` } }],
  [/^(?:show|find|open)(?: me)? (?:where )?(.{2,80}?)(?: is)? on (?:the |a |your )?map$/i, ([, place]) => /^(?:it|this|that|them|these|those|what|how)\b|\b(?:and|then|happen\w*)\b/i.test(place!) ? null : { tool: 'show_map', input: { title: capital(place!), stops: [{ place }] }, say: (r) => `Here is ${r.shown[0]}.` }],
  [/^(?:(?:look at|check|see|view|read|describe)(?: what(?:'s| is) on)? (?:my|the) screen|(?:look at|see) what(?:'s| is) on (?:my|the) screen|what(?:'s| is| do you see| can you see) on (?:my|the) screen|what am i looking at)(?: now| right now)?$/i, () => ({ tool: 'see_screen', input: { question: 'What is on this screen? Say what matters most, in two or three short sentences that will be spoken aloud.' }, say: (r) => r.seen })],
  [/^(?:(?:please )?(?:start )?watch(?:ing)?|keep (?:an eye on|watching)|look at) (?:my|the) screen(?: live)?,? and (?:tell|let) me (?:know )?(?:when|once|as soon as) (.{3,250})$/i, ([, until]) => ({ tool: 'watch_screen', input: { action: 'start', tell_me_when: until }, say: (r) => r.said })],
  [/^(?:(?:start )?watch(?:ing)?|keep (?:an eye on|watching)|(?:show|share)(?: me)?) (?:my|the) screen(?: live)?(?: now)?$/i, () => ({ tool: 'watch_screen', input: { action: 'start' }, say: (r) => r.said })],
  [/^(?:stop|quit|end) (?:watching|looking at|showing|sharing)(?: (?:my|the) screen| me)?(?: live)?$|^look away$/i, () => ({ tool: 'watch_screen', input: { action: 'stop' }, say: (r) => r.said })],
  [/^(?:google|search (?:the web|google|online|the internet) for) (.{1,280})$/i, ([, search]) => ({ tool: 'open_website', input: { search }, say: () => `Here is what the web says about ${search}.` })],
  // "Click launch in Prism Launcher" or "press the launch button".
  [/^(double[ -])?(?:click|press|hit|push|tap)(?: on)? (?:the )?(.{1,60}?)(?: button)? (?:in|inside|on) (?:the )?(.{2,60}?)(?: app| window)?$|^(?:click|press|hit|push|tap)(?: on)? (?:the )?(.{1,60}?) button$/i, ([, twice, control, window, alone]) => /\b(?:and|then|key|enter|ctrl|alt|shift)\b/i.test(`${control ?? alone} ${window ?? ''}`) ? null : { tool: 'click', input: { control: control ?? alone, ...(window ? { window } : {}), ...(twice ? { double: true } : {}) }, say: (r) => r.said }],
  [/^(?:open|launch)(?: up)? (?:the )?(.{1,60}?)(?: app| website)?$/i, ([, name]) => {
    const n = name!.toLowerCase()
    if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/.test(n)) return { tool: 'open_website', input: { url: name }, say: (r) => `Opening ${r.opened}.` }
    if (SITES[n]) return { tool: 'open_website', input: { url: SITES[n] }, say: () => `Opening ${name}.` }
    // More than an application name, so the AI has to work it out.
    if (n.split(' ').length > 4 || /\b(?:and|then|my|a|for|in|on|file|folder|tab|page)\b/.test(n)) return null
    return { tool: 'open_app', input: { name }, say: (r) => `Opening ${r.opened}.` }
  }],
  [/^(?:force[ -](?:close|quit)|kill) (?:the )?(.{1,60}?)(?: app| process)?$/i, ([, name]) => /^(?:it|this|that|everything|jarvis|yourself)$|\b(?:and|then|my|tab|window|file)\b/i.test(name!) ? null : { tool: 'close_app', input: { name, force: true }, say: () => `Closing ${name}.` }],
  [/^(?:close|quit|exit) (?:the )?(.{1,60}?)(?: app)?$/i, ([, name]) => /^(?:it|this|that|everything|jarvis|yourself)$|\b(?:and|then|my|tab|window|file)\b/i.test(name!) ? null : { tool: 'close_app', input: { name }, say: () => `Closing ${name}.` }],

  [/^(?:what(?:'s| is) the weather(?: like)?|how(?:'s| is) the weather|(?:the )?weather(?: report| forecast)?)(?: today| now| right now| outside)?$/i, () => ({ special: 'weather' })],
  [/^(?:what(?:'s| is) the weather(?: like)?|how(?:'s| is) the weather|(?:the )?weather)(?: today| now)? in ([\p{L} .'-]{2,60})$/iu, ([, city]) => ({ tool: 'get_weather', input: { city, days: 1 }, say: weather })],
  [/^(?:will it rain|is it going to rain|do i need an umbrella)(?: (today|tomorrow))?$/i, ([, day], s) => s.city ? { tool: 'get_weather', input: { city: s.city, days: 2 }, say: (r) => {
    const d = r.days[day?.toLowerCase() === 'tomorrow' ? 1 : 0]
    const chance = Number(d.rain_chance_percent)
    return `${chance >= 60 ? 'Very likely' : chance >= 30 ? 'Possibly' : 'Unlikely'}. The chance of rain ${day?.toLowerCase() ?? 'today'} is ${chance} percent, with ${d.sky}.`
  } } : null],
  [/^(?:what(?:'s| is)|which (?:app|program)s?(?: is| are)?) (?:using|eating|taking|slowing)(?: up)?(?: down)? (?:(?:all|so much|the most|most of)(?: of)? )?(?:my |the )?(?:memory|ram|computer|pc|laptop)(?: right now)?$$/i, () => ({ tool: 'top_programs', input: {}, say: (r) => r.said })],
  [/^why is (?:my|the|this) (?:computer|pc|laptop) (?:so |being |running |getting )*(?:slow|laggy|lagging|hot|loud|freezing)(?: right now| today)?$|^(?:check|examine|speed up|clean up|fix) (?:my |the |this )?(?:slow )?(?:computer|pc|laptop)$|^(?:open |start |run |ask )?(?:the )?(?:pc|computer) doctor$|^(?:my|the|this) (?:computer|pc|laptop) is (?:so |very |really )?(?:slow|lagging|laggy)$/i, () => ({ tool: 'pc_doctor', input: {}, say: (r) => r.said })],
  [/^(?:(?:give me|read me|show me|read|show) )?(?:my |the |a )?weekly (?:report|review|summary)$|^how (?:was|did) my week(?: go)?$|^review my week$/i, () => ({ special: 'week' })],
  [/^(?:what are|list|show(?: me)?|tell me) (?:all )?my (?:automatic )?rules$/i, () => ({ tool: 'automatic_rule', input: { action: 'list' }, say: (r) => r.said })],
  [/^(?:delete|remove|forget) (?:the |my )?(?:automatic )?rule (?:about |for |with )?(.{2,80})$/i, ([, name]) => ({ tool: 'automatic_rule', input: { action: 'delete', rule: name }, say: (r) => r.said })],
  [/^(?:delete|remove) (?:(?:the |my )?project (?:called |named )?["“']?(.{1,60}?)["”']?|(?:the |my )(.{1,60}?) project)$/i, ([, a, b]) => ({ tool: 'delete_project', input: { name: a ?? b! }, say: (r) => r.said })],
  [/^(?:show|open)(?: me)? (?:my |the |your )?(?:projects|project gallery|gallery)$|^(?:show(?: me)?|what are) (?:the )?(?:things|projects) (?:you|the agents?)(?:'ve| have)? (?:built|made)$/i, () => ({ tool: 'show_projects', input: {}, say: (r) => r.said })],
  [/^(?:show|open|what(?:'s| is) (?:in|on))(?: me)? (?:my |the )?(?:clipboard(?: history)?|copied (?:texts?|things))$|^what did i copy(?: earlier| before| today)?$/i, () => ({ tool: 'show_clipboard', input: {}, say: (r) => r.said })],
  [/^(?:what was|where(?:'s| is)|find|show me|get back) (?:that|the) (.{2,60}?) (?:that )?i(?: have|'ve)? copied(?: earlier| before| today| yesterday)?$|^(?:find|search(?: for)?) (.{2,60}?) in my clipboard(?: history)?$/i, ([, a, b]) => ({ tool: 'show_clipboard', input: { search: a ?? b }, say: (r) => r.said })],
  [/^(?:what are|what're|list|show(?: me)?|tell me|which are) (?:all )?my (?:voice )?(?:shortcuts|routines)$|^(?:what|which) (?:voice )?(?:shortcuts|routines) do i have$/i, () => ({ tool: 'shortcuts', input: { action: 'list' }, say: (r) => r.said })],
  [/^(?:delete|remove|forget) (?:the |my )?(?:voice )?(?:shortcut|routine) (?:called |named )?["“']?(.{2,60}?)["”']?$/i, ([, name]) => ({ tool: 'shortcuts', input: { action: 'delete', name }, say: (r) => r.said })],
  [/^how(?:'s| is) (?:my|the|this) (?:computer|pc|laptop|system)(?: doing| running)?$|^(?:system status|status report)$/i, () => ({ tool: 'system_status', input: {}, say: (r) => `The processor is at ${r.cpu_percent} percent and memory at ${r.memory.percent} percent${typeof r.battery === 'object' ? `, with the battery at ${r.battery.percent} percent` : ''}. ${r.cpu_percent > 85 || r.memory.percent > 92 ? 'It is under some strain.' : 'All is well.'}` })],
  [/^(?:how much battery(?: do i have| is)?(?: left)?|battery(?: level| status)?|what(?:'s| is) my battery(?: level)?)$/i, () => ({ tool: 'system_status', input: {}, say: (r) => typeof r.battery === 'object' ? `The battery is at ${r.battery.percent} percent${r.battery.plugged_in ? ' and plugged in' : ''}.` : 'This computer reports no battery.' })],
  [/^(?:(?:give me|read me|start) )?(?:my |the |a )?(?:daily |morning |executive )?briefing$|^brief me$/i, () => ({ special: 'briefing' })],
  [/^(?:(?:give me|read me|start|do) )?(?:my |the |an? )?(?:evening|daily|day) review$|^review my day$|^how (?:was|did) my day(?: go)?$|^what did i (?:do|finish|get done) today$/i, () => ({ special: 'review' })],
  [/^(?:start tracking|track) (?:a |the |my )?(?:new )?habit(?: called| named|:)? (.{2,80})$|^(?:add|create|make)(?: me)? (?:a |the )?(?:new )?habit(?: called| named|:| to)? (.{2,80})$/i, ([, a, b]) => ({ tool: 'habit', input: { action: 'new', name: a ?? b }, say: (r) => `I will keep track of it: ${r.tracking}.` })],
  [/^(?:(?:show|read|list|tell)(?: me)? )?(?:my |the )?(?:habits|streaks?)$|^(?:how are my habits(?: going)?|what(?:'s| is| are) my (?:streaks?|habits))$/i, () => ({ tool: 'habit', input: { action: 'list' }, say: (r) => r.habits.length ? r.habits.map((h: { name: string; today: number; streak_days: number }) => `${h.name}: ${h.today ? 'done today' : 'not yet today'}${h.streak_days ? `, ${h.streak_days} ${h.streak_days === 1 ? 'day' : 'days'} in a row` : ''}.`).join(' ') : 'You are not tracking any habits yet. Say, for example, "Track a habit called drink water".' })],
  [/^(?:what(?:'s| is) (?:in )?(?:the )?news(?: today)?|(?:(?:give|read|tell) me )?(?:the )?(?:latest |today's )?(?:news|headlines))$/i, () => ({ tool: 'news', input: {}, say: (r) => `From the BBC: ${r.items.slice(0, 4).map((i: { title: string }) => i.title.replace(/[.!?]*$/, '.')).join(' ')}` })],

  [rule(`(?:(?:start|begin|enter|turn on|switch on|activate)(?: the)? )?(?:quiet|silent|lesson|do not disturb) mode(?:(?: for)? (${DURATION})| (?:until|till) (${TIME}))?|(?:please )?(?:be|stay|keep) (?:quiet|silent) (?:for (${DURATION})|(?:until|till) (${TIME}))|(?:do not|don't) disturb(?: me)?(?: for (${DURATION})| (?:until|till) (${TIME}))?|i(?:'m| am)? (?:have|have got|in) (?:a |an |my )?(?:lesson|class|meeting|exam|lecture|call)s? (?:for (${DURATION})|(?:until|till) (${TIME}))`), ([, d1, t1, d2, t2, d3, t3, d4, t4], s) => {
    const d = d1 ?? d2 ?? d3 ?? d4, t = t1 ?? t2 ?? t3 ?? t4
    // Without am or pm, the next time the clock shows it.
    const until = t && (moment(t, '', s.now) ?? ['am', 'pm'].flatMap((half) => moment(`${t} ${half}`, '', s.now) ?? []).sort((a, b) => a.at - b.at)[0])
    if (t && !until) return null
    const minutes = d ? Math.round(duration(d) / 60) : until ? Math.ceil((until.at - s.now) / 60_000) : 0
    return (d || t) && (minutes < 1 || minutes > MAX_QUIET) ? null : { tool: 'quiet_mode', input: { action: 'start', ...(minutes ? { minutes } : {}) }, say: (r) => r.state }
  }],
  [/^(?:(?:stop|end|cancel|leave|exit|turn off|switch off)(?: the)? (?:quiet|silent|lesson|do not disturb) mode|you can (?:talk|speak) again)$/i, () => ({ tool: 'quiet_mode', input: { action: 'stop' }, say: (r) => r.state })],
  [rule(`(?:(?:start|begin|enter)(?: a| my)? )?focus(?: mode| session)?(?: for (${DURATION}))?`), ([, d]) => { const minutes = d ? Math.round(duration(d) / 60) : undefined; return minutes === undefined || (minutes >= 1 && minutes <= 240) ? { tool: 'focus_session', input: { action: 'start', ...(minutes ? { minutes } : {}) }, say: (r) => r.state } : null }],
  [/^(?:stop|end|cancel|leave|exit)(?: my| the)? focus(?: mode| session)?$/i, () => ({ tool: 'focus_session', input: { action: 'stop' }, say: (r) => r.state })],

  [/^(?:show|where(?:'s| is)|track|find|open)(?: me)? (?:the )?(?:iss|(?:international )?space station)(?: right now| now| at the moment| live)?(?: on (?:the |a |your )?map)?$/i, () => live('station')],
  [/^(?:(?:show|list|open|tell)(?: me)?(?: about)? |(?:are|were) there )?(?:the |any |all )?(?:latest |live |recent |today's )?earthquakes?(?: today| right now| now| lately| recently)?(?: on (?:the |a |your )?map)?$/i, () => live('quakes')],
  [/^(?:show(?: me)? (?:where )?(?:it is )?(?:day and night|night and day|the live world|the live map)|where is it (?:day|night|dark|light)(?: right now| now)?|(?:open|show)(?: me)? (?:the )?live (?:map|world))$/i, (m) => /live/i.test(m[0]) ? live('night', 'station', 'quakes') : live('night')],
  [/^(?:how (?:long|much time) (?:have i been|have i spent|was i|did i spend|am i) (?:at|on|in front of) (?:the |my |this )?(?:computer|pc|laptop|screen)|(?:what(?:'s| is|'s been)|show(?: me)?|tell me) my screen ?time|(?:my )?screen ?time)(?: (today|yesterday|this week))?$/i, ([, when]) => usage(when)],
  [/^how (?:long|much time) (?:have i (?:used|spent (?:in|on|with)|played|been (?:in|on|playing))|did i (?:use|spend (?:in|on|with)|play)) (.{1,60}?)(?: for)?(?: (today|yesterday|this week))?$/i, ([, app, when]) => /^(?:it|this|that|my|the)\b/i.test(app!) ? null : usage(when, app)],
  [rule(`(?:limit (?:me to )?(.{1,60}?) to|set a (?:screen ?time )?limit (?:for|on) (.{1,60}?) (?:of|to|at)) (${DURATION})(?: (?:a|per|every|each) day| daily)?`), ([, a, b, d]) => { const app = (a ?? b)!, minutes = Math.round(duration(d!) / 60); return minutes < 1 || minutes > 1440 ? null : { tool: 'screen_time', input: { action: 'limit', minutes, ...(/^(?:my |the )?(?:screen ?time|computer|pc|laptop|computer time)$/i.test(app) ? {} : { app }) }, say: (r) => r.said } }],
  [/^(?:switch|change|set)(?: (?:to|the|your|my))*? (?:theme|colou?rs?)(?: to)? (?:the )?(.{2,30}?)(?: theme)?$|^(?:switch|change) to (?:the |my )?(.{2,30}?) (?:theme|colou?rs)$|^(?:use|put on|turn on) (?:the |my )?(.{2,30}?) theme$/i, ([, a, b, c]) => ({ tool: 'theme', input: { action: 'use', name: a ?? b ?? c }, say: (r) => r.now ? `${r.now}, as you wish.` : `${r.error}.` })],

  [/^(?:flip|toss) a coin$/i, () => ({ line: Math.random() < 0.5 ? 'Heads.' : 'Tails.' })],
  [/^roll (?:a|the) (?:die|dice)$/i, () => ({ line: `${1 + Math.floor(Math.random() * 6)}.` })],
  [/^(?:what|which) version (?:are you|is this|of jarvis is this|do i have)(?: on| running)?$|^what(?:'s| is) your version$/i, (_m, s) => ({ line: `I am version ${VERSION}, ${s.address}.` })],
  [/^(?:(?:show|read|open|tell)(?: me)? )?(?:the |your )?(?:changelog|change log|release notes)$|^what(?:'s| is| has)? (?:new|changed) (?:in|with) (?:the |this |your )?(?:(?:last|latest|new|newest|current) )?(?:version|update|jarvis|you)$|^what(?:'s| is| has)? (?:new|changed) in$/i, () => ({ line: sayRelease() })],
  [/^what(?:'s| is| has)? (?:new|changed) in (?:version |jarvis )?(\d+\.\d+(?:\.\d+)?)$/i, ([, v]) => ({ line: sayRelease(v) || `I have no notes about a version ${v}.` })],
  [/^(?:ask|tell|get) claude to (.{3,1000})$/i, ([, request]) => ({ tool: 'ask_claude', input: { request: capital(request!) }, say: (r) => r.opened ? 'I have copied your request and opened Claude. Paste it into a chat in the Code tab and send it.' : 'I have copied your request, but I could not open the Claude app. You can paste it at claude.ai, under Code.' })],
  [/^(?:help|what can you do(?: for me)?|what can i (?:say|ask))$/i, () => ({ special: 'help' })],
  [/^(?:(?:what(?:'s| is)|calculate|work out|how much is) )?(.*\d.*)$/i, ([, sum]) => {
    if (!/[-+*/^×÷x%√]|plus|minus|times|divided|percent of|squared|cubed|power|root/i.test(sum!) || /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(sum!.trim())) return null
    const value = calculate(sum!)
    return value === null ? null : { line: `${value.toLocaleString('en-GB', { maximumFractionDigits: 6 }).replace(/^-/, 'Minus ')}.` }
  }]
]

/** Borders of another year, or null when that is no year. */
function pastMap(place: string, when: string): Instant | null {
  const year = readYear(when)
  if (year === null) return null
  return { tool: 'show_map', input: { title: place ? `${capital(place)}, ${yearText(year)}` : `The world, ${yearText(year)}`, stops: place ? [{ place }] : [], year }, say: () => `Here are the borders of ${yearText(year)}${year < 1200 ? ', as far as they are known' : ''}.` }
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const todo = (text: string): Instant => ({ tool: 'add_todo', input: { text: capital(text) }, say: () => `Added: ${text}.` })
const volume = (input: Record<string, unknown>): Instant => ({ tool: 'volume', input, say: (r) => 'mute' in input ? (input.mute ? 'The sound is off.' : 'The sound is back on.') : `The volume is at ${r.volume} percent.` })
const live = (...show: string[]): Instant => ({ tool: 'live_world', input: { show }, say: (r) => r.said })
const usage = (when = 'today', app?: string): Instant => ({ tool: 'screen_time', input: { when: /week/i.test(when) ? 'week' : when.toLowerCase(), ...(app ? { app } : {}) }, say: (r) => r.said })
const minimize = (action: 'minimize' | 'restore', app?: string): Instant => ({ tool: 'minimize', input: { action, ...(app ? { app } : {}) }, say: (r) => r.said })
const media = (action: string): Instant => ({ tool: 'media', input: { action }, say: () => 'Done.' })
const weather = (r: any) => `It is ${Math.round(r.now.celsius)} degrees with ${r.now.sky} in ${r.place.split(',')[0]}, between ${Math.round(r.days[0].low)} and ${Math.round(r.days[0].high)} today.`
/** Turns "call my mother" into words JARVIS can say back. */
const back = (text: string) => text.replace(/\bmy\b/gi, 'your').replace(/\bI\b/g, 'you').replace(/\bme\b/gi, 'you')
function remindIn(d: string, text: string, s: Situation): Instant | null {
  const seconds = duration(d)
  if (seconds < 5) return null
  return { tool: 'set_reminder', input: { text: capital(text), at: local(s.now + seconds * 1000 + 999) }, say: () => `I'll remind you in ${spokenDuration(seconds)}: ${back(text)}.` }
}
function remindAt(time: string, day: string, text: string, s: Situation): Instant | null {
  const m = moment(time, day, s.now)
  if (!m) return null
  return { tool: 'set_reminder', input: { text: capital(text), at: local(m.at), ...(m.repeat ? { repeat: m.repeat } : {}) }, say: () => `I'll remind you ${m.repeat === 'daily' ? 'every day' : m.repeat === 'weekdays' ? 'every weekday' : spokenDay(m.at, s.now)} at ${clock(m.at)}: ${back(text)}.` }
}

const YES = /^(?:yes|yes please|yeah|yep|sure|ok|okay|go ahead|do it|please do|confirm|confirmed|yes do it|yes go ahead)$/i
const NO = /^(?:no|no thanks|no thank you|nope|cancel|cancel that|don't|never ?mind|leave it)$/i

/**
 * Understands short, unmistakable English commands on this computer: at once, for free and without any key.
 * Returns null for everything else, which then goes to the AI.
 */
export function understand(text: string, s: Situation): Instant | null {
  // English always works. In another language the plain commands are put into English first.
  const english = s.language && toEnglish(text, s.language)
  return english ? inEnglish(english, s) : inEnglish(text, s)
}
function inEnglish(text: string, s: Situation): Instant | null {
  const clean = text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hey|ok|okay) )?jarvis[,.!:]? +/i, '').replace(/^(?:please |(?:can|could|would|will) you (?:please )?)/i, '')
    .replace(/[.!?]+$/, '').replace(/,? (?:please|jarvis|thanks|thank you)$/i, '').replace(/[.,!?]+$/, '').trim()
  if (!clean || clean.length > 320) return null
  if (s.waiting) {
    if (YES.test(clean)) return { tool: 'confirm_action', input: { approved: true }, say: (r) => r.result?.said ?? `Done: ${r.done}.` }
    if (NO.test(clean)) return { line: 'Very well, I will leave it.' }
  }
  const routine = spokenRoutine(clean, (step) => understand(step, s) !== null)
  if (routine) return { tool: 'save_routine', input: routine, say: (r) => `Understood. When you say "${r.say[0]}", I will do ${r.steps.length === 1 ? 'that' : `these ${r.steps.length} things`}: ${r.steps.join('; ')}.` }
  const app = readApp(clean)
  if (app) return { tool: 'connected_app', input: { ...app }, say: (r) => r.said }
  const own = readRule(clean)
  if (own) return { tool: 'automatic_rule', input: { action: 'add', rule: clean }, say: (r) => r.said }
  const files = readFind(clean)
  if (files) return { tool: 'find_files', input: { ...files }, say: (r) => r.said }
  const talk = interpretRequest(clean)
  if (talk) return { interpret: talk.pair }
  for (const [pattern, make] of RULES) {
    const m = pattern.exec(clean)
    const found = m && make(m, s)
    if (found) return found
  }
  return null
}

export const HELP = 'Without any key I can set timers and reminders, keep your tasks and notes, run your own routines ("When I say good night, set the volume to 10 and pause the music"), open apps and websites, minimise everything, control volume and music, do sums, run focus sessions, and read you the weather, the news your briefing and an evening review. I also keep your habits. With an AI key you can ask me anything, in your own words.'
