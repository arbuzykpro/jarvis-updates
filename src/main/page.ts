import { lookup } from 'node:dns'
import http, { type IncomingMessage } from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'

// Two lists, because one would apply the IPv6 rules to every IPv4 address as well.
const blocked = new BlockList()
const blocked6 = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) blocked.addSubnet(net, bits)
// Everything outside the public range 2000::/3, and the tunnels in it that can carry a private address.
for (const [net, bits] of [['::', 3], ['4000::', 2], ['8000::', 1], ['2002::', 16], ['2001::', 32]] as const) blocked6.addSubnet(net, bits, 'ipv6')

/** False for this computer, the home network and other addresses that are not on the public internet. */
export function isPublic(address: string): boolean {
  const kind = isIP(address)
  return kind === 6 ? !blocked6.check(address, 'ipv6') : kind === 4 && !blocked.check(address)
}

const MAX_BYTES = 3_000_000
const refuse = () => new Error('That address is not on the public internet.')

function fetchOnce(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && !isPublic(host)) return Promise.reject(refuse())
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'http:' ? http : https).get(url, {
      signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; desktop-assistant)', Accept: 'text/html,text/plain;q=0.9,application/xml;q=0.8', 'Accept-Encoding': 'gzip, br, deflate' },
      // Checked here, at the moment of connecting, so a name cannot point somewhere else afterwards.
      lookup: (name, options, done) => lookup(name, { ...options, all: true }, (error, found) => {
        if (error) { done(error, ''); return }
        const list = found as unknown as { address: string; family: number }[]
        if (!list.length || list.some((a) => !isPublic(a.address))) { done(refuse(), ''); return }
        if ((options as { all?: boolean }).all) done(null, list as never)
        else done(null, list[0]!.address, list[0]!.family)
      })
    }, resolve)
    request.on('error', reject)
  })
}

/** Reads a public page as text. */
export async function readUrl(address: URL, signal: AbortSignal): Promise<{ url: string; type: string; body: string }> {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  let url = address
  for (let hop = 0; hop < 5; hop++) {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw refuse()
    const response = await fetchOnce(url, limit)
    const { statusCode = 0, headers } = response
    if (statusCode >= 300 && statusCode < 400 && headers.location) { response.destroy(); url = new URL(headers.location, url); continue }
    if (statusCode !== 200) { response.destroy(); throw new Error(`The site answered with error ${statusCode}.`) }
    const type = headers['content-type'] ?? 'text/html'
    if (!/text\/|xml|json/.test(type)) { response.destroy(); throw new Error('That is a file, not a page I can read.') }
    const parts: Buffer[] = []
    let size = 0
    for await (const part of response) { parts.push(part as Buffer); size += (part as Buffer).length; if (size > MAX_BYTES) { response.destroy(); throw new Error('That page is too large.') } }
    let bytes: Uint8Array = Buffer.concat(parts)
    const packed = headers['content-encoding']
    const o = { maxOutputLength: MAX_BYTES * 4 }
    if (packed === 'gzip') bytes = gunzipSync(bytes, o)
    else if (packed === 'br') bytes = brotliDecompressSync(bytes, o)
    else if (packed === 'deflate') bytes = inflateSync(bytes, o)
    const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8'
    let decoder: TextDecoder
    try { decoder = new TextDecoder(charset) } catch { decoder = new TextDecoder() }
    return { url: url.href, type, body: decoder.decode(bytes) }
  }
  throw new Error('That address keeps redirecting.')
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', pound: '£', euro: '€' }
export const unescapeHtml = (s: string): string => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? all
  const code = hex ? parseInt(hex, 16) : Number(dec)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
})

/** The readable part of a page, without menus, scripts and markup. */
export function pageText(html: string): { title: string; text: string } {
  const title = unescapeHtml(/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim()
  const clean = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ')
  const main = /<article\b[^>]*>([\s\S]*)<\/article>/i.exec(clean)?.[1] ?? /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(clean)?.[1] ?? /<body\b[^>]*>([\s\S]*)/i.exec(clean)?.[1] ?? clean
  const text = unescapeHtml(main.replace(/<(?:br|\/p|\/h\d|\/li|\/div|\/tr)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
  return { title, text }
}
