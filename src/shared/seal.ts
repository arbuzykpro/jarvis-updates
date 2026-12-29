import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { managedNonce } from '@noble/ciphers/utils.js'

/** Encrypts the messages between phone and computer. `side` stops a message from being sent back to where it came from. */
const cipher = (key: Uint8Array, side: string) => managedNonce(xchacha20poly1305)(key, new TextEncoder().encode(`jarvis-link-1:${side}`))
const to64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }
const from64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export const seal = (key: Uint8Array, side: 'phone' | 'pc', value: unknown): string => to64(cipher(key, side).encrypt(new TextEncoder().encode(JSON.stringify(value))))
/** Throws when the message was not made with this key, or was changed on the way. */
export const unseal = (key: Uint8Array, side: 'phone' | 'pc', text: string): unknown => JSON.parse(new TextDecoder().decode(cipher(key, side).decrypt(from64(text))))

/** The same for bytes, for the live screen. `stream` names the one answer they belong to. */
export const sealBytes = (key: Uint8Array, stream: string, value: Uint8Array): Uint8Array => cipher(key, `live:${stream}`).encrypt(value)
export const unsealBytes = (key: Uint8Array, stream: string, value: Uint8Array): Uint8Array => cipher(key, `live:${stream}`).decrypt(value)

export interface Pairing { name: string; hosts: string[]; port: number; key: string }
export const pairingCode = (p: Pairing): string => `JARVIS1:${to64(new TextEncoder().encode(JSON.stringify([p.name, p.hosts, p.port, p.key]))).replace(/=+$/, '')}`
export function readPairing(code: string): Pairing {
  try {
    const [name, hosts, port, key] = JSON.parse(new TextDecoder().decode(from64(/^\s*JARVIS1:([\w+/]+)\s*$/.exec(code)![1]!)))
    if (typeof name !== 'string' || !Array.isArray(hosts) || !hosts.length || hosts.length > 12 || !hosts.every((h) => typeof h === 'string' && /^[\w.-]{1,120}$/.test(h)) || !Number.isInteger(port) || port < 1 || port > 65535 || keyBytes(key).length !== 32) throw 0
    return { name, hosts, port, key }
  } catch { throw new Error('That is not a JARVIS Link code.') }
}
export const keyBytes = (key: string) => from64(key)
export const keyText = (key: Uint8Array) => to64(key)
