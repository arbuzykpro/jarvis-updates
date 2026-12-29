import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { appOf, type AppAction } from '../../shared/apps'
import { happenings } from '../../shared/ics'
import { isAddress, MAIL_HOSTS, readMail, sendMail } from './mail'

export interface Ask { text: string; to?: string; signal: AbortSignal }
export interface Result { said: string; items?: unknown; open?: string }
type Fields = Record<string, string>
export interface Tools { fetch: typeof fetch; openExternal: (url: string) => Promise<void> | void; save: (more: Fields) => void; mail?: { read: typeof readMail; send: typeof sendMail } }
type Run = (f: Fields, ask: Ask, t: Tools) => Promise<Result>
interface Connector { /** Checks the details. What it returns is kept as well. */ check(f: Fields, t: Tools, signal: AbortSignal): Promise<Fields | void>; run: Partial<Record<AppAction, Run>> }

export class Refused extends Error {}
const MAX = 3_000_000
/** One request. Addresses can hold secrets, so they never end up in a message. */
async function call(t: Tools, url: string, init: RequestInit & { signal: AbortSignal }): Promise<Response> {
  let r: Response
  try { r = await t.fetch(url, { redirect: 'follow', ...init, signal: AbortSignal.any([init.signal, AbortSignal.timeout(15_000)]) }) } catch { throw new Error('I could not reach it. Check the internet connection and the details you entered') }
  if (r.ok) return r
  if (r.status === 401 || r.status === 403) throw new Refused('It did not accept the key, or the key is not allowed to do that')
  if (r.status === 429) throw new Error('It asks us to slow down. Try again in a few minutes')
  throw Object.assign(new Error(r.status === 404 ? 'It did not find that' : `It answered with error ${r.status}`), { status: r.status })
}
const text = async (r: Response) => { const s = await r.text(); if (s.length > MAX) throw new Error('The answer was too big'); return s }
/* eslint-disable @typescript-eslint/no-explicit-any */
const json = async (t: Tools, url: string, signal: AbortSignal, headers: Record<string, string> = {}, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<any> => {
  const s = await text(await call(t, url, { signal, method, headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))
  try { return s ? JSON.parse(s) : {} } catch { return {} }
}
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
const q = encodeURIComponent
const some = (list: string[], none: string, before = '') => list.length ? `${before}${list.join('. ')}.` : none
const cut = (s: unknown, n = 120) => { const x = String(s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
const need = (s: string, what: string) => { if (!s.trim()) throw new Error(`Tell me ${what}`); return s.trim() }

const web = (address: string, hosts?: RegExp): string => {
  let u: URL
  try { u = new URL(address.trim().replace(/^webcal:/i, 'https:')) } catch { throw new Error('That is not a complete address') }
  if (u.protocol !== 'https:' || (hosts && !hosts.test(u.hostname))) throw new Error('That is not the right address. It must start with https and belong to this app')
  return u.href
}
/** Home Assistant usually has no encryption at home. There, and only there, that is all right. */
const homeUrl = (address: string): string => {
  let u: URL
  try { u = new URL(address.trim()) } catch { throw new Error('That is not a complete address') }
  const near = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(u.hostname) || /\.(?:local|lan|home|internal)$/.test(u.hostname) || !u.hostname.includes('.')
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && near)) throw new Error('An address outside your home must start with https')
  return u.origin
}

const mail = (id: string): Connector => {
  const host = MAIL_HOSTS[id]!
  const read: Run = async (f, { text: words, signal }, t) => {
    const { mails, total } = await (t.mail?.read ?? readMail)(host, f.user!, f.password!, words, signal)
    if (!total) return { said: words ? `I found no mail about ${words}.` : 'You have no unread mail.' }
    return { said: `${words ? `I found ${total === 1 ? 'one mail' : `${total} mails`} about ${words}` : `You have ${total === 1 ? 'one unread mail' : `${total} unread mails`}`}. ${mails.slice(0, 5).map((m) => `${cut(m.from, 40)}: ${cut(m.subject, 90)}`).join('. ')}.`, items: mails }
  }
  return {
    check: async (f, t, signal) => { if (!isAddress(f.user!)) throw new Error('That is not a complete email address'); await (t.mail?.read ?? readMail)(host, f.user!, f.password!, 'jarvis', signal) },
    run: { read: (f, a, t) => read(f, { ...a, text: '' }, t), search: (f, a, t) => read(f, { ...a, text: need(a.text, 'what to look for') }, t), send: async (f, { text: body, to = '', signal }, t) => {
      if (!isAddress(to)) throw new Error('Tell me the full email address it should go to')
      await (t.mail?.send ?? sendMail)(host, f.user!, f.password!, to, body.split(/[\n.!?]/)[0]!.slice(0, 45) || 'Message', body, signal)
      return { said: `The mail to ${to} is sent.` }
    } }
  }
}
const calendar: Connector = {
  check: async (f, t, signal) => { const url = web(f.url!); if (!/BEGIN:VCALENDAR/.test(await text(await call(t, url, { signal })))) throw new Error('There is no calendar at that address'); return { url } },
  run: Object.fromEntries((['read', 'search'] as const).map((kind): [string, Run] => [kind, async (f, { text: words, signal }, t) => {
    const now = Date.now(), all = happenings(await text(await call(t, f.url!, { signal })), now, now + (kind === 'read' ? 7 : 366) * 86_400_000).filter((e) => kind === 'read' || e.title.toLowerCase().includes(words.toLowerCase()))
    const day = (at: number, whole: boolean) => { const d = new Date(at), days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000), name = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long', ...(days > 6 ? { day: 'numeric', month: 'long' } : {}) }); return whole ? name : `${name} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` }
    return { said: some(all.slice(0, 6).map((e) => `${day(e.at, e.allDay)}: ${cut(e.title, 80)}`), kind === 'read' ? 'Nothing is planned for the next seven days.' : `I found nothing about ${words}.`), items: all.slice(0, 20).map((e) => ({ title: e.title, start: new Date(e.at).toLocaleString('en-GB'), all_day: e.allDay, place: e.place })) }
  }]))
}
const hook = (name: string, hosts: RegExp | undefined, body: (text: string) => unknown): Connector => ({
  check: async (f) => ({ url: web(f.url!, hosts) }),
  run: { send: async (f, { text: words, signal }, t) => { await call(t, f.url!, { signal, method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(need(words, 'what to send'))) }); return { said: `It is in ${name}.` } } }
})

const YT = 'https://www.googleapis.com/youtube/v3'
const plainText = (s: string) => s.replace(/&(amp|quot|#39|lt|gt);/g, (_m, e: string) => ({ amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>' })[e]!)
const videos = async (f: Fields, words: string, t: Tools, signal: AbortSignal): Promise<{ title: string; channel: string; url: string }[]> => ((await json(t, `${YT}/search?part=snippet&type=video&maxResults=5&q=${q(words)}`, signal, { 'X-Goog-Api-Key': f.key! })).items ?? []).map((v: any) => ({ title: plainText(v.snippet.title), channel: plainText(v.snippet.channelTitle), url: `https://www.youtube.com/watch?v=${q(v.id.videoId)}` }))

const SPOTIFY = 'https://api.spotify.com/v1', PORT = 47831, BACK = `http://127.0.0.1:${PORT}/callback`
const spotifyToken = async (t: Tools, body: Record<string, string>, signal: AbortSignal): Promise<any> => JSON.parse(await text(await call(t, 'https://accounts.spotify.com/api/token', { signal, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() })))
const keep = (r: any): Fields => ({ access: r.access_token, until: String(Date.now() + (r.expires_in - 60) * 1000), ...(r.refresh_token ? { refresh: r.refresh_token } : {}) })
async function spotify(f: Fields, t: Tools, signal: AbortSignal, path: string, method = 'GET', body?: unknown): Promise<any> {
  if (Date.now() > Number(f.until)) { const more = keep(await spotifyToken(t, { grant_type: 'refresh_token', refresh_token: f.refresh!, client_id: f.client! }, signal)); Object.assign(f, more); t.save(more) }
  try { return await json(t, `${SPOTIFY}${path}`, signal, bearer(f.access!), body, method) } catch (e) { if ((e as { status?: number }).status === 404) throw new Error('Spotify is not open on any device. Open it, play something for a second, then ask me again'); throw e }
}
/** Spotify asks the user in the browser and sends the answer to this computer. */
async function permission(client: string, t: Tools, signal: AbortSignal): Promise<Fields> {
  const verifier = randomBytes(48).toString('base64url'), state = randomBytes(16).toString('hex')
  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((request, response) => {
      const u = new URL(request.url ?? '/', BACK)
      if (u.pathname !== '/callback' || u.searchParams.get('state') !== state) { response.writeHead(404).end(); return }
      const given = u.searchParams.get('code')
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(given ? 'Done. You can close this page and go back to JARVIS.' : 'Spotify did not give permission.')
      end(given ? null : new Error('You did not give permission'), given ?? '')
    })
    const end = (error: Error | null, value = '') => { clearTimeout(timer); server.close(); if (error) reject(error); else resolve(value) }
    const timer = setTimeout(() => end(new Error('Nobody answered in the browser')), 180_000)
    signal.addEventListener('abort', () => end(new Error('Stopped')), { once: true })
    server.on('error', () => end(new Error('Another program is using the door Spotify needs')))
    server.listen(PORT, '127.0.0.1', () => void t.openExternal(`https://accounts.spotify.com/authorize?${new URLSearchParams({ client_id: client, response_type: 'code', redirect_uri: BACK, state, scope: 'user-read-currently-playing user-read-playback-state user-modify-playback-state', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') })}`))
  })
  return keep(await spotifyToken(t, { grant_type: 'authorization_code', code, redirect_uri: BACK, client_id: client, code_verifier: verifier }, signal))
}

const TODOIST = 'https://api.todoist.com/api/v1', NOTION = 'https://api.notion.com/v1', TRELLO = 'https://api.trello.com/1', GITHUB = 'https://api.github.com', BSKY = 'https://bsky.social/xrpc', STEAM = 'https://api.steampowered.com'
const notion = (f: Fields) => ({ ...bearer(f.token!), 'Notion-Version': '2026-03-11' })
const notionTitle = (p: any): string => { const title: any = Object.values(p.properties ?? {}).find((x: any) => x?.type === 'title' || Array.isArray(x?.title)); return (title?.title ?? []).map((x: any) => x.plain_text ?? '').join('') || 'Untitled' }
const notionPages = async (f: Fields, words: string, t: Tools, signal: AbortSignal): Promise<any[]> => (await json(t, `${NOTION}/search`, signal, notion(f), { ...(words ? { query: words } : { sort: { timestamp: 'last_edited_time', direction: 'descending' } }), filter: { property: 'object', value: 'page' }, page_size: 8 })).results ?? []
const trello = (f: Fields) => ({ Authorization: `OAuth oauth_consumer_key="${f.key!.replace(/\W/g, '')}", oauth_token="${f.token!.replace(/\W/g, '')}"` })
const bluesky = async (f: Fields, t: Tools, signal: AbortSignal): Promise<any> => json(t, `${BSKY}/com.atproto.server.createSession`, signal, {}, { identifier: f.user!.replace(/^@/, ''), password: f.password })
const todos = (list: any[]) => list.map((x) => `${cut(x.content, 90)}${x.due?.date ? `, due ${x.due.string ?? x.due.date}` : ''}`)
const feedItems = (xml: string): { title: string; link: string }[] => [...xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/g)].slice(0, 40).map(([x]) => ({ title: plainText((/<title[^>]*>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/title>/.exec(x)?.[1] ?? '').replace(/<[^>]+>/g, '')).trim(), link: (/<link[^>]*href="([^"]+)"/.exec(x)?.[1] ?? /<link[^>]*>([^<]+)/.exec(x)?.[1] ?? '').trim() })).filter((x) => x.title)

export const CONNECTORS: Record<string, Connector> = {
  gmail: mail('gmail'), icloud: mail('icloud'), yahoo: mail('yahoo'), 'google-calendar': calendar, 'outlook-calendar': calendar, 'apple-calendar': calendar,
  youtube: {
    check: async (f, t, signal) => { await json(t, `${YT}/videoCategories?part=snippet&regionCode=US`, signal, { 'X-Goog-Api-Key': f.key! }) },
    run: {
      search: async (f, a, t) => { const all = await videos(f, need(a.text, 'what to look for'), t, a.signal); return { said: some(all.map((v) => `${cut(v.title, 80)}, by ${v.channel}`), 'I found no video like that.'), items: all } },
      play: async (f, a, t) => { const [v] = await videos(f, need(a.text, 'what to play'), t, a.signal); if (!v) return { said: 'I found no video like that.' }; return { said: `Here is ${cut(v.title, 80)}, by ${v.channel}.`, open: v.url } },
      read: async (f, a, t) => {
        const names = (f.channels ?? '').split(/[,\s]+/).filter(Boolean).slice(0, 8)
        if (!names.length) return { said: 'Tell me your favourite channels first. Disconnect YouTube, and enter them when you connect it again.' }
        const lists = await Promise.all(names.map(async (n) => { const c = (await json(t, `${YT}/channels?part=contentDetails,snippet&forHandle=${q(n.startsWith('@') ? n : `@${n}`)}`, a.signal, { 'X-Goog-Api-Key': f.key! })).items?.[0]; if (!c) return []; return ((await json(t, `${YT}/playlistItems?part=snippet&maxResults=2&playlistId=${q(c.contentDetails.relatedPlaylists.uploads)}`, a.signal, { 'X-Goog-Api-Key': f.key! })).items ?? []).map((v: any) => ({ title: v.snippet.title, channel: v.snippet.channelTitle, at: v.snippet.publishedAt, url: `https://www.youtube.com/watch?v=${q(v.snippet.resourceId.videoId)}` })) }))
        const all = lists.flat().sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).slice(0, 8)
        return { said: some(all.slice(0, 5).map((v) => `${v.channel}: ${cut(v.title, 80)}`), 'I found no new videos.'), items: all }
      }
    }
  },
  spotify: {
    check: (f, t, signal) => permission(f.client!.trim(), t, signal),
    run: {
      read: async (f, a, t) => { const r = await spotify(f, t, a.signal, '/me/player/currently-playing'), i = r.item; return { said: i ? `${r.is_playing ? 'This is' : 'Paused:'} ${i.name}${i.artists ? `, by ${i.artists.map((x: any) => x.name).join(' and ')}` : ''}.` : 'Nothing is playing on Spotify.' } },
      play: async (f, a, t) => {
        if (!a.text) { await spotify(f, t, a.signal, '/me/player/play', 'PUT', {}); return { said: 'Playing.' } }
        const track = (await spotify(f, t, a.signal, `/search?type=track&limit=5&q=${q(a.text)}`)).tracks?.items?.[0]
        if (!track) return { said: 'Spotify has no song like that.' }
        await spotify(f, t, a.signal, '/me/player/play', 'PUT', { uris: [track.uri] })
        return { said: `Playing ${track.name}, by ${track.artists?.[0]?.name}.` }
      },
      pause: async (f, a, t) => { await spotify(f, t, a.signal, '/me/player/pause', 'PUT', {}); return { said: 'Spotify is paused.' } },
      next: async (f, a, t) => { await spotify(f, t, a.signal, '/me/player/next', 'POST', {}); return { said: 'Next song.' } }
    }
  },
  lastfm: (() => { const get = async (f: Fields, t: Tools, signal: AbortSignal) => { const r = await json(t, `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&format=json&limit=8&user=${q(f.user!)}&api_key=${q(f.key!)}`, signal); if (!r.recenttracks) throw new Refused('It does not know that name or that key'); return [r.recenttracks.track].flat() }; return { check: async (f, t, s) => { await get(f, t, s) }, run: { read: async (f, a, t) => { const all = (await get(f, t, a.signal)).filter(Boolean).map((x: any) => `${x.name}, by ${x.artist?.['#text']}`); return { said: some(all.slice(0, 5), 'You have not listened to anything yet.', 'Last you heard: '), items: all } } } } satisfies Connector })(),
  todoist: {
    check: async (f, t, signal) => { await json(t, `${TODOIST}/tasks?limit=1`, signal, bearer(f.token!)) },
    run: {
      read: async (f, a, t) => { const all = (await json(t, `${TODOIST}/tasks/filter?limit=50&query=${q('today | overdue')}`, a.signal, bearer(f.token!))).results ?? []; return { said: some(todos(all).slice(0, 8), 'Nothing is due today in Todoist.', all.length === 1 ? 'One task for today: ' : `${all.length} tasks for today: `), items: todos(all) } },
      search: async (f, a, t) => { const all = (await json(t, `${TODOIST}/tasks/filter?limit=20&query=${q(`search: ${need(a.text, 'what to look for').replace(/[|&,()!\\]/g, ' ')}`)}`, a.signal, bearer(f.token!))).results ?? []; return { said: some(todos(all).slice(0, 6), 'I found no task like that.'), items: todos(all) } },
      add: async (f, a, t) => { await json(t, `${TODOIST}/tasks/quick`, a.signal, bearer(f.token!), { text: need(a.text, 'what to add') }); return { said: 'It is in Todoist.' } },
      done: async (f, a, t) => {
        const all = (await json(t, `${TODOIST}/tasks?limit=200`, a.signal, bearer(f.token!))).results ?? [], hits = all.filter((x: any) => String(x.content).toLowerCase().includes(need(a.text, 'which task').toLowerCase())), hit = hits.find((x: any) => String(x.content).toLowerCase() === a.text.toLowerCase()) ?? (hits.length === 1 ? hits[0] : null)
        if (!hit) throw new Error(hits.length ? 'Several tasks fit. Tell me its full name' : 'I found no open task like that')
        await call(t, `${TODOIST}/tasks/${q(hit.id)}/close`, { signal: a.signal, method: 'POST', headers: bearer(f.token!) })
        return { said: `Done: ${cut(hit.content)}.` }
      }
    }
  },
  notion: {
    check: async (f, t, signal) => { await json(t, `${NOTION}/users/me`, signal, notion(f)) },
    run: {
      read: async (f, a, t) => { const all = await notionPages(f, '', t, a.signal); return { said: some(all.slice(0, 5).map((p) => cut(notionTitle(p), 80)), 'I see no pages yet. In Notion, open a page and add the integration under Connections.', 'Last changed: '), items: all.map((p) => ({ title: notionTitle(p), url: p.url })) } },
      search: async (f, a, t) => { const all = await notionPages(f, need(a.text, 'what to look for'), t, a.signal); return { said: some(all.slice(0, 5).map((p) => cut(notionTitle(p), 80)), 'I found no page like that.', 'I found: '), items: all.map((p) => ({ title: notionTitle(p), url: p.url })) } },
      add: async (f, a, t) => {
        const [first, ...rest] = need(a.text, 'what to add').split(/\n|(?<=[.:]) /), parent = (await notionPages(f, a.to ?? '', t, a.signal)).at(a.to ? 0 : -1)
        if (!parent) throw new Error('I see no page to add it to. In Notion, open a page and add the integration under Connections')
        await json(t, `${NOTION}/pages`, a.signal, notion(f), { parent: { type: 'page_id', page_id: parent.id }, properties: { title: { title: [{ type: 'text', text: { content: first!.slice(0, 200) } }] } }, children: rest.length ? [{ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: rest.join(' ').slice(0, 1900) } }] } }] : [] })
        return { said: `The new page is in ${cut(notionTitle(parent), 60)}.` }
      }
    }
  },
  trello: (() => {
    const board = async (f: Fields, t: Tools, signal: AbortSignal) => { const all: any[] = await json(t, `${TRELLO}/members/me/boards?filter=open&fields=name`, signal, trello(f)); const b = all.find((x) => x.name.toLowerCase() === f.board!.toLowerCase()) ?? all.find((x) => x.name.toLowerCase().includes(f.board!.toLowerCase())); if (!b) throw new Error('I see no board with that name'); return (await json(t, `${TRELLO}/boards/${q(b.id)}/lists?cards=open&card_fields=name`, signal, trello(f))) as any[] }
    return { check: async (f, t, s) => { await board(f, t, s) }, run: { read: async (f, a, t) => { const lists = (await board(f, t, a.signal)).filter((l) => l.cards?.length); return { said: some(lists.slice(0, 4).map((l) => `${l.name}: ${l.cards.slice(0, 5).map((c: any) => cut(c.name, 60)).join(', ')}`), 'There are no cards on that board.'), items: lists.map((l) => ({ list: l.name, cards: l.cards.map((c: any) => c.name) })) } }, add: async (f, a, t) => { const [first] = await board(f, t, a.signal); if (!first) throw new Error('That board has no list yet'); await json(t, `${TRELLO}/cards`, a.signal, trello(f), { idList: first.id, name: need(a.text, 'what to add') }); return { said: `The card is in ${first.name}.` } } } } satisfies Connector
  })(),
  github: {
    check: async (f, t, signal) => { await json(t, `${GITHUB}/notifications?per_page=1`, signal, bearer(f.token!)) },
    run: {
      read: async (f, a, t) => { const all: any[] = await json(t, `${GITHUB}/notifications?per_page=20`, a.signal, bearer(f.token!)); return { said: some(all.slice(0, 5).map((n) => `${n.repository.name}: ${cut(n.subject.title, 90)}`), 'Nothing new on GitHub.', all.length === 1 ? 'One new thing: ' : `${all.length} new things: `), items: all.map((n) => ({ project: n.repository.full_name, title: n.subject.title, kind: n.subject.type })) } },
      search: async (f, a, t) => { const all = ((await json(t, `${GITHUB}/search/repositories?per_page=5&q=${q(need(a.text, 'what to look for'))}`, a.signal, bearer(f.token!))).items ?? []).map((r: any) => ({ name: r.full_name, about: cut(r.description), stars: r.stargazers_count, url: r.html_url })); return { said: some(all.map((r: any) => `${r.name}, ${r.stars} stars`), 'I found no project like that.'), items: all } }
    }
  },
  discord: hook('Discord', /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/, (s) => ({ content: s.slice(0, 2000), allowed_mentions: { parse: [] } })),
  slack: hook('Slack', /^hooks\.slack\.com$/, (s) => ({ text: s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!) })),
  webhook: hook('the webhook', undefined, (s) => ({ text: s, value1: s, from: 'JARVIS', at: new Date().toISOString() })),
  telegram: (() => {
    const api = (f: Fields, method: string) => { if (!/^\d+:[\w-]+$/.test(f.token!)) throw new Error('That does not look like a bot token'); return `https://api.telegram.org/bot${f.token}/${method}` }
    const updates = async (f: Fields, t: Tools, signal: AbortSignal): Promise<any[]> => ((await json(t, api(f, 'getUpdates?timeout=0'), signal)).result ?? []).map((u: any) => u.message).filter(Boolean)
    return { check: async (f, t, signal) => { const last = (await updates(f, t, signal)).at(-1); if (!last) throw new Error('Write any message to your new bot in Telegram first, then press Connect again'); return { chat: String(last.chat.id) } }, run: { read: async (f, a, t) => { const all = (await updates(f, t, a.signal)).filter((m) => String(m.chat.id) === f.chat && m.text).slice(-6); return { said: some(all.map((m) => `${cut(m.from?.first_name ?? 'Somebody', 30)}: ${cut(m.text)}`), 'Nobody has written to your bot in the last day.'), items: all.map((m) => m.text) } }, send: async (f, a, t) => { await json(t, api(f, 'sendMessage'), a.signal, {}, { chat_id: f.chat, text: need(a.text, 'what to send').slice(0, 4000) }); return { said: 'It is in Telegram.' } } } } satisfies Connector
  })(),
  bluesky: {
    check: async (f, t, signal) => { await bluesky(f, t, signal) },
    run: {
      read: async (f, a, t) => { const s = await bluesky(f, t, a.signal), all = ((await json(t, `${BSKY}/app.bsky.notification.listNotifications?limit=20`, a.signal, bearer(s.accessJwt))).notifications ?? []).filter((n: any) => !n.isRead), verb: Record<string, string> = { like: 'liked your post', repost: 'shared your post', follow: 'follows you', reply: 'answered you', mention: 'mentioned you', quote: 'quoted you' }; return { said: some(all.slice(0, 6).map((n: any) => `${cut(n.author.displayName || n.author.handle, 40)} ${verb[n.reason] ?? n.reason}${n.record?.text ? `: ${cut(n.record.text, 90)}` : ''}`), 'Nothing new on Bluesky.') } },
      send: async (f, a, t) => { const words = need(a.text, 'what to post'); if ([...new Intl.Segmenter().segment(words)].length > 300) throw new Error('A post on Bluesky can have at most 300 characters'); const s = await bluesky(f, t, a.signal); await json(t, `${BSKY}/com.atproto.repo.createRecord`, a.signal, bearer(s.accessJwt), { repo: s.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', text: words, createdAt: new Date().toISOString() } }); return { said: 'It is on Bluesky.' } }
    }
  },
  steam: (() => {
    const get = (f: Fields, t: Tools, signal: AbortSignal, path: string) => json(t, `${STEAM}/${path}&key=${q(f.key!)}`, signal)
    return { check: async (f, t, s) => { if (!/^\d{17}$/.test(f.user!)) throw new Error('A Steam ID has exactly 17 digits'); if (!(await get(f, t, s, `ISteamUser/GetPlayerSummaries/v2/?steamids=${f.user}`)).response?.players?.length) throw new Error('Steam does not know that ID') }, run: { read: async (f, a, t) => {
      const [played, friends] = await Promise.all([get(f, t, a.signal, `IPlayerService/GetRecentlyPlayedGames/v1/?steamid=${f.user}`), get(f, t, a.signal, `ISteamUser/GetFriendList/v1/?relationship=friend&steamid=${f.user}`).catch(() => null)]), ids = (friends?.friendslist?.friends ?? []).slice(0, 100).map((x: any) => x.steamid)
      const online = ids.length ? ((await get(f, t, a.signal, `ISteamUser/GetPlayerSummaries/v2/?steamids=${ids.join(',')}`)).response?.players ?? []).filter((p: any) => p.personastate > 0).map((p: any) => `${cut(p.personaname, 30)}${p.gameextrainfo ? ` is playing ${p.gameextrainfo}` : ''}`) : [], games = (played.response?.games ?? []).map((g: any) => `${g.name}, ${Math.max(1, Math.round(g.playtime_2weeks / 60))} hours`)
      return { said: `${some(games.slice(0, 4), 'You have played nothing in the last two weeks, or your profile is private.', 'In the last two weeks: ')} ${online.length ? `Online now: ${online.slice(0, 5).join(', ')}.` : 'None of your friends are online.'}`, items: { games, online } }
    } } } satisfies Connector
  })(),
  chess: (() => { const get = (f: Fields, t: Tools, s: AbortSignal) => json(t, `https://api.chess.com/pub/player/${q(f.user!.trim().toLowerCase())}/stats`, s); return { check: async (f, t, s) => { await get(f, t, s) }, run: { read: async (f, a, t) => { const r = await get(f, t, a.signal); return { said: some((['rapid', 'blitz', 'bullet', 'daily'] as const).flatMap((k) => { const x = r[`chess_${k}`]; return x?.last ? [`${k} ${x.last.rating}, ${x.record.win} won, ${x.record.loss} lost`] : [] }), 'You have no rated games yet.') } } } } satisfies Connector })(),
  lichess: (() => { const get = (f: Fields, t: Tools, s: AbortSignal) => json(t, `https://lichess.org/api/user/${q(f.user!.trim())}`, s); return { check: async (f, t, s) => { await get(f, t, s) }, run: { read: async (f, a, t) => { const r = await get(f, t, a.signal); return { said: some(['rapid', 'blitz', 'bullet', 'classical', 'puzzle'].flatMap((k) => r.perfs?.[k]?.games ? [`${k} ${r.perfs[k].rating}, ${r.perfs[k].games} games`] : []), 'You have no rated games yet.') } } } } satisfies Connector })(),
  home: (() => {
    const states = async (f: Fields, t: Tools, s: AbortSignal): Promise<any[]> => json(t, `${homeUrl(f.url!)}/api/states`, s, bearer(f.token!)), nameOf = (e: any) => String(e.attributes?.friendly_name ?? e.entity_id), SWITCHES = /^(?:light|switch|fan|input_boolean|media_player|humidifier)\./
    return { check: async (f, t, s) => { const url = homeUrl(f.url!); await states({ ...f, url }, t, s); return { url } }, run: {
      read: async (f, a, t) => { const all = (await states(f, t, a.signal)).filter((e) => a.text ? nameOf(e).toLowerCase().includes(a.text.toLowerCase()) : SWITCHES.test(e.entity_id) && e.state === 'on').slice(0, 10); return { said: some(all.map((e) => a.text ? `${nameOf(e)}: ${e.state}${e.attributes?.unit_of_measurement ?? ''}` : nameOf(e)), a.text ? 'I found nothing with that name.' : 'Everything is off.', a.text ? '' : 'Switched on: ') } },
      control: async (f, a, t) => {
        const m = /^(?:turn|switch)? ?(on|off) (?:the |my )?(.+)$/i.exec(a.text) ?? /^(?:turn|switch) (?:the |my )?(.+) (on|off)$/i.exec(a.text)
        if (!m) throw new Error('I can only switch things on or off. Say for example: turn off the desk lamp')
        const [on, name] = /^(?:on|off)$/i.test(m[1]!) ? [m[1]!, m[2]!] : [m[2]!, m[1]!], fit = (await states(f, t, a.signal)).filter((e) => SWITCHES.test(e.entity_id) && nameOf(e).toLowerCase().includes(name.toLowerCase())), hit = fit.find((e) => nameOf(e).toLowerCase() === name.toLowerCase()) ?? (fit.length === 1 ? fit[0] : null)
        if (!hit) throw new Error(fit.length ? `Several things fit: ${fit.slice(0, 5).map(nameOf).join(', ')}` : `I found no lamp or switch called ${name}`)
        await json(t, `${homeUrl(f.url!)}/api/services/homeassistant/turn_${on.toLowerCase()}`, a.signal, bearer(f.token!), { entity_id: hit.entity_id })
        return { said: `${nameOf(hit)} is ${on.toLowerCase()}.` }
      }
    } } satisfies Connector
  })(),
  feed: (() => { const get = async (f: Fields, t: Tools, signal: AbortSignal) => feedItems(await text(await call(t, f.url!, { signal }))); return { check: async (f, t, s) => { const url = web(f.url!); if (!(await get({ url }, t, s)).length) throw new Error('There is no feed at that address'); return { url } }, run: { read: async (f, a, t) => { const all = (await get(f, t, a.signal)).slice(0, 10); return { said: some(all.slice(0, 5).map((x) => cut(x.title)), 'The feed is empty.'), items: all } }, search: async (f, a, t) => { const all = (await get(f, t, a.signal)).filter((x) => x.title.toLowerCase().includes(a.text.toLowerCase())); return { said: some(all.slice(0, 5).map((x) => cut(x.title)), 'I found nothing about that.'), items: all } } } } satisfies Connector })(),
  ntfy: { check: async (f) => { if (!/^[\w-]{6,64}$/.test(f.topic!)) throw new Error('Use 6 to 64 letters, digits, dashes or underscores, and a name nobody can guess') }, run: { send: async (f, a, t) => { await call(t, `https://ntfy.sh/${q(f.topic!)}`, { signal: a.signal, method: 'POST', headers: { Title: 'JARVIS' }, body: need(a.text, 'what to send').slice(0, 3500) }); return { said: 'The notice is sent.' } } } }
}
/** Only these change nothing outside of what the user can see and undo at once. Everything else needs a yes. */
export const asks = (app: string, action: AppAction): boolean => action === 'send' || (action === 'add' && app === 'notion')
export const nameOfApp = (id: string) => appOf(id)?.name ?? id
