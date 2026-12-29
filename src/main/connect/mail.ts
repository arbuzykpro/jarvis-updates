import { connect as netConnect } from 'node:net'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'

export interface MailHost { imap: [string, number]; smtp: [string, number] }
export const MAIL_HOSTS: Record<string, MailHost> = {
  gmail: { imap: ['imap.gmail.com', 993], smtp: ['smtp.gmail.com', 465] }, icloud: { imap: ['imap.mail.me.com', 993], smtp: ['smtp.mail.me.com', 587] }, yahoo: { imap: ['imap.mail.yahoo.com', 993], smtp: ['smtp.mail.yahoo.com', 465] }
}
export interface Mail { from: string; subject: string; date: string; text: string }
export type Dial = (host: string, port: number) => TLSSocket
const dial: Dial = (host, port) => tlsConnect({ host, port, servername: host })
/** Port 587 starts in the open. Nothing is said there except the request to encrypt. */
const upgrade = (host: string, port: number) => new Promise<TLSSocket>((resolve, reject) => {
  const socket = netConnect({ host, port }), steps = ['EHLO jarvis\r\n', 'STARTTLS\r\n'], fail = () => { socket.destroy(); reject(new Error('I could not reach the mail server')) }
  let text = ''
  socket.setTimeout(15_000, fail)
  socket.on('error', fail)
  const read = (d: Buffer) => {
    text += d.toString('latin1')
    if (!/(?:^|\r\n)\d{3} [^\r\n]*\r\n$/.test(text)) return
    if (!/^2/.test(text)) return fail()
    text = ''
    const next = steps.shift()
    if (next) { socket.write(next); return }
    socket.off('data', read)
    socket.setTimeout(0)
    resolve(tlsConnect({ socket, servername: host }))
  }
  socket.on('data', read)
})
const LIMIT = 4_000_000

/** Reads a connection until a condition holds. Text is kept as latin1, so that one character is one byte. */
class Wire {
  private buffer = ''
  private failed: Error | null = null
  private wake: () => void = () => {}
  constructor(private readonly socket: TLSSocket, signal?: AbortSignal) {
    socket.setTimeout(15_000, () => this.end(new Error('The mail server did not answer in time')))
    socket.on('data', (d) => { this.buffer += d.toString('latin1'); if (this.buffer.length > LIMIT) this.end(new Error('The mail server sent too much')); this.wake() })
    socket.on('error', () => this.end(new Error('I could not reach the mail server')))
    socket.on('close', () => this.end(new Error('The mail server closed the connection')))
    signal?.addEventListener('abort', () => this.end(new Error('Stopped')), { once: true })
  }
  private end(error: Error): void { this.failed ??= error; this.socket.destroy(); this.wake() }
  write(text: string): void { this.socket.write(text) }
  async until(done: (text: string) => number): Promise<string> {
    for (;;) {
      const at = done(this.buffer)
      if (at >= 0) { const out = this.buffer.slice(0, at); this.buffer = this.buffer.slice(at); return out }
      if (this.failed) throw this.failed
      await new Promise<void>((r) => { this.wake = r })
    }
  }
  close(): void { this.failed ??= new Error('Closed'); this.socket.destroy() }
}

/** The end of the answer that starts with this tag, with literals ({123}) skipped so that a mail cannot fake it. */
export function endOf(text: string, tag: string): number {
  let at = 0
  for (;;) {
    const line = text.indexOf('\r\n', at)
    if (line < 0) return -1
    const literal = /\{(\d+)\}$/.exec(text.slice(at, line))
    if (text.startsWith(`${tag} `, at) && !literal) return line + 2
    at = literal ? line + 2 + Number(literal[1]) : line + 2
    if (at > text.length) return -1
  }
}
const quoted = (s: string) => { if (/[\r\n\0]/.test(s)) throw new Error('That contains characters a mail server does not accept'); return `"${s.replace(/[\\"]/g, '\\$&')}"` }

export async function readMail(host: MailHost, user: string, password: string, search: string, signal?: AbortSignal, open: Dial = dial): Promise<{ mails: Mail[]; total: number }> {
  const wire = new Wire(open(...host.imap), signal)
  let n = 0
  const command = async (text: string): Promise<string> => {
    const tag = `J${++n}`
    wire.write(`${tag} ${text}\r\n`)
    const answer = await wire.until((t) => endOf(t, tag))
    if (!new RegExp(`(?:^|\\r\\n)${tag} OK`).test(answer)) throw new Error(/^LOGIN/.test(text) ? 'The mail server did not accept the address and the app password' : 'The mail server refused that')
    return answer
  }
  try {
    await wire.until((t) => t.indexOf('\r\n') < 0 ? -1 : t.indexOf('\r\n') + 2)
    await command(`LOGIN ${quoted(user)} ${quoted(password.replace(/\s/g, ''))}`)
    // EXAMINE opens the inbox for reading only: nothing gets marked as read.
    await command('EXAMINE INBOX')
    let found: string
    if (!search) found = await command('UID SEARCH UNSEEN')
    else {
      const bytes = Buffer.from(search.replace(/[\r\n\0]/g, ' '), 'utf8'), tag = `J${++n}`
      wire.write(`${tag} UID SEARCH CHARSET UTF-8 TEXT {${bytes.length}}\r\n`)
      const go = await wire.until((t) => /(?:^|\r\n)\+[^\r\n]*\r\n/.test(t) ? t.length : endOf(t, tag))
      if (!/(?:^|\r\n)\+/.test(go)) throw new Error('The mail server refused that search')
      wire.write(`${bytes.toString('latin1')}\r\n`)
      found = await wire.until((t) => endOf(t, tag))
    }
    const ids = (/\* SEARCH([ \d]*)/.exec(found)?.[1] ?? '').trim().split(/\s+/).filter(Boolean).map(Number).sort((a, b) => b - a)
    const mails: Mail[] = []
    for (const id of ids.slice(0, 8)) {
      const answer = await command(`UID FETCH ${id} (BODY.PEEK[]<0.40000>)`)
      const literal = /\{(\d+)\}\r\n/.exec(answer)
      if (literal) mails.push(parseMail(answer.slice(literal.index + literal[0].length, literal.index + literal[0].length + Number(literal[1]))))
    }
    wire.write(`J${++n} LOGOUT\r\n`)
    return { mails, total: ids.length }
  } finally { wire.close() }
}

const charset = (bytes: Buffer, name: string): string => { try { return new TextDecoder(name || 'utf-8').decode(bytes) } catch { return bytes.toString('utf8') } }
const quotedPrintable = (s: string) => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([\da-f]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1')
export const decodeWords = (s: string): string => s.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)[^?]*\?([bq])\?([^?]*)\?=/gi, (_m, set: string, kind: string, text: string) => charset(/b/i.test(kind) ? Buffer.from(text, 'base64') : quotedPrintable(text.replace(/_/g, ' ')), set))
const headersOf = (raw: string) => { const all = new Map<string, string>(); for (const l of raw.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const m = /^([\w-]+):\s*(.*)$/.exec(l); if (m && !all.has(m[1]!.toLowerCase())) all.set(m[1]!.toLowerCase(), m[2]!) } return all }
const utf = (s: string) => /[\x80-\xff]/.test(s) ? Buffer.from(s, 'latin1').toString('utf8') : s
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" }
const strip = (html: string) => html.replace(/<(style|script|head)[\s\S]*?(?:<\/\1>|$)/gi, ' ').replace(/<(?:br|\/p|\/div|\/tr|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_m, e: string) => ENTITIES[e]!)

function bodyOf(raw: string, depth = 0): { text: string; html: boolean } | null {
  const cut = /\r?\n\r?\n/.exec(raw)
  if (!cut || depth > 5) return null
  const headers = headersOf(raw.slice(0, cut.index)), type = headers.get('content-type') ?? 'text/plain', body = raw.slice(cut.index + cut[0].length)
  const boundary = /^multipart\//i.test(type) && /boundary="?([^";]+)"?/i.exec(type)?.[1]
  if (boundary) {
    const parts = body.split(`--${boundary}`).slice(1).filter((p) => !p.startsWith('--')).map((p) => bodyOf(p.replace(/^\r?\n/, ''), depth + 1)).filter((p) => p !== null)
    return parts.find((p) => !p.html && p.text.trim()) ?? parts[0] ?? null
  }
  if (!/^text\//i.test(type) || /attachment/i.test(headers.get('content-disposition') ?? '')) return null
  const encoding = (headers.get('content-transfer-encoding') ?? '').toLowerCase(), bytes = encoding === 'base64' ? Buffer.from(body, 'base64') : encoding === 'quoted-printable' ? quotedPrintable(body) : Buffer.from(body, 'latin1')
  const text = charset(bytes, /charset="?([\w-]+)/i.exec(type)?.[1] ?? ''), html = /html/i.test(type)
  return { text: html ? strip(text) : text, html }
}
export function parseMail(raw: string): Mail {
  const h = headersOf(raw.split(/\r?\n\r?\n/, 1)[0]!), from = decodeWords(utf(h.get('from') ?? ''))
  return { from: from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || from, subject: decodeWords(utf(h.get('subject') ?? '')) || 'No subject', date: h.get('date') ?? '', text: (bodyOf(raw)?.text ?? '').replace(/https?:\/\/\S{60,}/g, '(link)').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 700) }
}

const ADDRESS = /^[^\s@<>,;:"()[\]\\]{1,64}@[a-z\d-]+(?:\.[a-z\d-]+)+$/i
export const isAddress = (s: string) => ADDRESS.test(s)
export const letter = (from: string, to: string, subject: string, text: string): string => [
  `From: <${from}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${Buffer.from(subject.replace(/\s+/g, ' ').slice(0, 45)).toString('base64')}?=`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
  Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n')
].join('\r\n')

export async function sendMail(host: MailHost, user: string, password: string, to: string, subject: string, text: string, signal?: AbortSignal, open: Dial = dial): Promise<void> {
  if (!isAddress(to) || !isAddress(user)) throw new Error('That is not a complete email address')
  const later = host.smtp[1] === 587 && open === dial, wire = new Wire(later ? await upgrade(...host.smtp) : open(...host.smtp), signal)
  const answer = async (expected: string, why = 'The mail server refused the message') => { const a = await wire.until((t) => { const m = /(?:^|\r\n)\d{3} [^\r\n]*\r\n/.exec(t); return m ? m.index + m[0].length : -1 }); if (!new RegExp(`(?:^|\\r\\n)${expected}\\d* `).test(a)) throw new Error(why) }
  try {
    if (!later) await answer('2')
    for (const [line, expected, why] of [['EHLO jarvis', '2'], [`AUTH PLAIN ${Buffer.from(`\0${user}\0${password.replace(/\s/g, '')}`).toString('base64')}`, '2', 'The mail server did not accept the address and the app password'], [`MAIL FROM:<${user}>`, '2'], [`RCPT TO:<${to}>`, '2', 'The mail server does not know that address'], ['DATA', '3'], [`${letter(user, to, subject, text)}\r\n.`, '2']] as [string, string, string?][]) { wire.write(`${line}\r\n`); await answer(expected, why) }
    wire.write('QUIT\r\n')
  } finally { wire.close() }
}
