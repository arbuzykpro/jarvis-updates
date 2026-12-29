/** A piece of the film of the iPhone's screen. `turn` says how the picture has to be turned, in the numbers of EXIF. */
export interface MirrorPart { kind: 'config' | 'key' | 'delta'; seq: number; turn: number; data: Uint8Array }
export const POST_KINDS = ['text', 'link', 'ask', 'show'] as const
/** `text` is put on the iPhone's clipboard, `link` is opened, `ask` is said to the JARVIS there, `show` asks for its screen. */
export type PostKind = (typeof POST_KINDS)[number]
export interface Post { id: string; at: number; kind: PostKind; text: string }
/** Only addresses of web pages may be opened. */
export function webLink(text: string): string | null {
  const plain = text.trim()
  if (/\s/.test(plain) || !/^(?:https?:\/\/|www\.)[^/]+\.[^/]/i.test(plain)) return null
  try { const url = new URL(/^www\./i.test(plain) ? `https://${plain}` : plain); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null } catch { return null }
}
export const MAX_POST = 5000
export interface IphoneTexts { title: string; wait: string; how: string[]; over: string; field: string; send: string; ask: string; top: string }
