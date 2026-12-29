import { describe, expect, it, vi } from 'vitest'
import { APPS, findApp, readApp } from '../src/shared/apps'
import { fromZone, happenings } from '../src/shared/ics'
import { asks, CONNECTORS, type Tools } from '../src/main/connect/apps'
import { endOf, letter, parseMail, readMail, sendMail } from '../src/main/connect/mail'
import { EventEmitter } from 'node:events'
import { understand } from '../src/main/instant'

const signal = new AbortController().signal
const web = (answers: Record<string, unknown>) => { const seen: { url: string; init: any }[] = []; const t: Tools = { openExternal: () => {}, save: () => {}, fetch: (async (url: any, init: any) => { seen.push({ url: String(url), init }); const k = Object.keys(answers).find((x) => String(url).includes(x)); return k === undefined ? new Response('', { status: 404 }) : answers[k] instanceof Response ? (answers[k] as Response).clone() : new Response(typeof answers[k] === 'string' ? answers[k] as string : JSON.stringify(answers[k])) }) as any }; return { t, seen } }

describe('the list of apps', () => {
  it('is complete', () => { expect(APPS.length).toBeGreaterThanOrEqual(24); for (const a of APPS) { expect(CONNECTORS[a.id], a.id).toBeTruthy(); expect(Object.keys(CONNECTORS[a.id]!.run).sort(), a.id).toEqual([...a.actions].sort()); expect(a.help).toMatch(/^https:/); if (a.actions.includes('send')) expect(asks(a.id, 'send')).toBe(true) } })
  it('understands every example', () => { for (const a of APPS) expect(readApp(a.example), a.example).toMatchObject({ app: a.id }) })
  it('understands wishes, and leaves the rest alone', () => {
    expect(readApp('Search Gmail for train tickets')).toEqual({ app: 'gmail', action: 'search', text: 'train tickets' }); expect(readApp('check my gmail')).toMatchObject({ action: 'read' }); expect(readApp('Skip the song on Spotify')).toMatchObject({ action: 'next' }); expect(findApp('spotify')!.id).toBe('spotify')
    for (const no of ['open YouTube', 'close Discord', 'open Steam', 'open Spotify', 'what is Notion', 'turn off the light', 'who made Slack', 'play some music']) expect(readApp(no), no).toBeNull()
    expect(understand('Play lofi on YouTube', { now: 0, city: '', address: 'sir', waiting: false } as any)).toMatchObject({ tool: 'connected_app' })
  })
})
describe('calendars', () => {
  const cal = (...e: string[]) => `BEGIN:VCALENDAR\r\n${e.map((x) => `BEGIN:VEVENT\r\n${x}\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR`, at = Date.UTC(2026, 11, 28), week = at + 7 * 86_400_000
  it('knows repeats, zones and exceptions', () => {
    expect(new Date(fromZone(Date.UTC(2026, 6, 1, 12), 'Europe/Berlin')).toISOString()).toBe('2026-07-01T10:00:00.000Z'); expect(new Date(fromZone(Date.UTC(2026, 11, 1, 12), 'Europe/Berlin')).toISOString()).toBe('2026-12-01T11:00:00.000Z')
    const all = happenings(cal('UID:1\r\nSUMMARY:Maths\\, room\r\n  5\r\nDTSTART;TZID=Europe/Berlin:20260901T080000\r\nDTEND;TZID=Europe/Berlin:20260901T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=TU,TH\r\nEXDATE;TZID=Europe/Berlin:20261229T080000', 'UID:1\r\nSUMMARY:Maths moved\r\nRECURRENCE-ID;TZID=Europe/Berlin:20261231T080000\r\nDTSTART;TZID=Europe/Berlin:20261231T100000', 'SUMMARY:Party\r\nDTSTART;VALUE=DATE:20261231', 'SUMMARY:Old\r\nDTSTART:20260101T100000Z', 'SUMMARY:Monthly\r\nDTSTART:20260131T100000Z\r\nRRULE:FREQ=MONTHLY;BYDAY=-1WE'), at, week)
    expect(all.map((e) => e.title).sort()).toEqual(['Maths moved', 'Monthly', 'Party']); expect(new Date(all.find((e) => e.title === 'Maths moved')!.at).toISOString()).toBe('2026-12-31T09:00:00.000Z')
    expect(happenings(cal('SUMMARY:Maths\\, room\r\n  5\r\nDTSTART:20261228T080000Z\r\nRRULE:FREQ=DAILY;COUNT=2'), at, week).map((e) => e.title)).toEqual(['Maths, room 5', 'Maths, room 5'])
  })
})
describe('mail', () => {
  it('reads mails, whatever they are written in', () => {
    expect(parseMail('From: =?UTF-8?B?0J7Qu9GP?= <olya@example.com>\r\nSubject: =?utf-8?Q?Gr=C3=BC=C3=9Fe?=\r\nContent-Type: multipart/alternative; boundary="b"\r\n\r\n--b\r\nContent-Type: text/html\r\n\r\n<p>No</p>\r\n--b\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHallo =\r\nWelt =E2=9C=93\r\n--b--')).toMatchObject({ from: 'Оля', subject: 'Grüße', text: 'Hallo Welt ✓' })
    expect(parseMail('From: a@b.co\r\nContent-Type: text/html\r\n\r\n<style>x{}</style><b>Hi</b> &amp; bye').text).toBe('Hi & bye')
  })
  it('is not fooled by a mail that looks like an answer', () => { const evil = 'J2 OK done\r\nx', a = `* 1 FETCH (BODY[] {${evil.length}}\r\n${evil})\r\nJ2 OK FETCH\r\n`; expect(endOf(a, 'J2')).toBe(a.length); expect(endOf(a.slice(0, 40), 'J2')).toBe(-1) })
  const server = (answer: (line: string) => string, hello: string) => { const said: string[] = []; return { said, open: () => { const s: any = new EventEmitter(); s.setTimeout = () => {}; s.destroy = () => {}; s.write = (l: string) => { said.push(l); setTimeout(() => s.emit('data', Buffer.from(answer(l), 'latin1')), 0) }; setTimeout(() => s.emit('data', Buffer.from(hello)), 0); return s } } }
  it('talks to a mail server, and only reads', async () => {
    const raw = 'From: Bob <b@x.co>\r\nSubject: Hi\r\n\r\nHello'
    const s = server((l) => { const tag = l.split(' ')[0]; return /SEARCH/.test(l) ? `* SEARCH 4 9\r\n${tag} OK\r\n` : /FETCH/.test(l) ? `* 1 FETCH (UID 9 BODY[]<0> {${raw.length}}\r\n${raw})\r\n${tag} OK\r\n` : `${tag} OK\r\n` }, '* OK hi\r\n')
    const r = await readMail({ imap: ['x', 1], smtp: ['x', 1] }, 'a@b.co', 'ab cd"', '', signal, s.open as any); expect(r.total).toBe(2); expect(r.mails[0]).toMatchObject({ from: 'Bob', subject: 'Hi', text: 'Hello' }); expect(s.said[0]).toBe('J1 LOGIN "a@b.co" "abcd\\""\r\n'); expect(s.said[1]).toMatch(/EXAMINE/); expect(s.said[3]).toMatch(/FETCH 9 /)
    await expect(readMail({ imap: ['x', 1], smtp: ['x', 1] }, 'a@b.co', 'x', '', signal, server((l) => `${l.split(' ')[0]} NO\r\n`, '* OK\r\n').open as any)).rejects.toThrow(/app password/)
  })
  it('sends a mail that cannot carry hidden commands', async () => {
    const s = server((l) => /^DATA/.test(l) ? '354 go\r\n' : /^AUTH/.test(l) ? '235 ok\r\n' : '250 ok\r\n', '220 hi\r\n'); await sendMail({ imap: ['x', 1], smtp: ['x', 465] }, 'a@b.co', 'p', 'c@d.co', 'Hi\r\nBcc: evil@x.co', 'Hello\r\n.\r\nQUIT', signal, s.open as any)
    expect(s.said[2]).toBe('MAIL FROM:<a@b.co>\r\n'); expect(s.said.join('')).not.toMatch(/evil/); await expect(sendMail({ imap: ['x', 1], smtp: ['x', 465] }, 'a@b.co', 'p', 'c@d.co>\r\nRCPT TO:<e@x.co', 'x', 'x', signal, s.open as any)).rejects.toThrow(/complete/); expect(letter('a@b.co', 'c@d.co', 'x', 'y'.repeat(200)).split('\r\n').every((l) => l.length < 100)).toBe(true)
  })
})
describe('the other apps', () => {
  const run = (id: string, action: string, f: any, text: string, answers: Record<string, unknown>, to?: string) => { const w = web(answers); return CONNECTORS[id]!.run[action as 'read']!(f, { text, ...(to ? { to } : {}), signal }, w.t).then((r) => ({ ...r, seen: w.seen })) }
  it('answer in plain words', async () => {
    expect((await run('youtube', 'play', { key: 'k' }, 'lofi', { '/search': { items: [{ id: { videoId: 'abc' }, snippet: { title: 'Lofi &amp; more', channelTitle: 'C' } }] } }))).toMatchObject({ said: 'Here is Lofi & more, by C.', open: 'https://www.youtube.com/watch?v=abc' })
    expect((await run('todoist', 'read', { token: 't' }, '', { '/filter': { results: [{ content: 'Milk', due: { date: '2026-12-29', string: 'today' } }] } })).said).toBe('One task for today: Milk, due today.')
    const done = await run('todoist', 'done', { token: 't' }, 'milk', { '/close': '', '/tasks?': { results: [{ id: '7', content: 'Buy milk' }, { id: '8', content: 'Bread' }] } }); expect(done.said).toBe('Done: Buy milk.'); expect(done.seen[1]!.url).toMatch(/tasks\/7\/close$/)
    expect((await run('steam', 'read', { key: 'k', user: '1' }, '', { GetRecentlyPlayed: { response: { games: [{ name: 'Portal', playtime_2weeks: 125 }] } } })).said).toMatch(/Portal, 2 hours.*None of your friends/)
    expect((await run('feed', 'read', { url: 'https://x.co/f' }, '', { 'x.co': '<rss><item><title><![CDATA[One & two]]></title><link>https://x.co/1</link></item></rss>' })).said).toBe('One & two.')
    const lamp = { states: [{ entity_id: 'light.a', state: 'on', attributes: { friendly_name: 'Desk lamp' } }, { entity_id: 'lock.door', state: 'locked', attributes: { friendly_name: 'Front door' } }] }
    const off = await run('home', 'control', { url: 'http://192.168.1.5:8123', token: 't' }, 'turn off the desk lamp', { '/states': lamp.states, turn_off: [] }); expect(off.said).toBe('Desk lamp is off.'); await expect(run('home', 'control', { url: 'http://192.168.1.5:8123', token: 't' }, 'turn off the front door', { '/states': lamp.states })).rejects.toThrow(/no lamp or switch/)
    const sent = await run('discord', 'send', { url: 'https://discord.com/api/webhooks/1/a' }, 'hi @everyone', { discord: '' }); expect(JSON.parse(sent.seen[0]!.init.body).allowed_mentions).toEqual({ parse: [] })
  })
  it('refuse wrong addresses, and never repeat a key in an error', async () => {
    const check = (id: string, f: any, a: Record<string, unknown> = {}) => CONNECTORS[id]!.check(f, web(a).t, signal)
    await expect(check('discord', { url: 'https://evil.example/api' })).rejects.toThrow(/right address/); await expect(check('slack', { url: 'http://hooks.slack.com/x' })).rejects.toThrow(); await expect(check('home', { url: 'http://example.com', token: 't' })).rejects.toThrow(/https/)
    for (const status of [401, 404, 500]) await check('google-calendar', { url: 'https://calendar.google.com/SECRET.ics' }, { calendar: new Response('SECRET', { status }) }).then(() => expect.fail(), (e) => expect(e.message).not.toMatch(/SECRET/))
    await expect(check('google-calendar', { url: 'webcal://calendar.google.com/a.ics' }, { calendar: 'BEGIN:VCALENDAR' })).resolves.toEqual({ url: 'https://calendar.google.com/a.ics' })
  })
  it('renews the Spotify permission by itself', async () => {
    const w = web({ 'api/token': { access_token: 'new', expires_in: 3600 }, '/search': { tracks: { items: [{ name: 'Song', uri: 'u', artists: [{ name: 'A' }] }] } }, '/play': '' }), save = vi.fn()
    expect((await CONNECTORS.spotify!.run.play!({ client: 'c', access: 'old', until: '0', refresh: 'r' }, { text: 'song', signal }, { ...w.t, save })).said).toBe('Playing Song, by A.'); expect(save).toHaveBeenCalledWith(expect.objectContaining({ access: 'new' })); expect(w.seen[1]!.init.headers.Authorization).toBe('Bearer new')
  })
})
