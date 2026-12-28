import type { Clip } from '../shared/types'

const MOST = 100
const DAYS = 7 * 86_400_000
const MAX_TEXT = 20_000

/** Whether a number passes the check that every payment card passes. */
function card(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i])
    if (i % 2) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0
}

/** Guesses whether a copied text is a password, a key, a card number or a one-time code. Rather too careful than not enough. */
export function looksSecret(text: string): boolean {
  const t = text.trim()
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) return true
  if (/\b(?:sk-|gsk_|sk_|rk_|pk_live|ghp_|gho_|github_pat_|glpat-|xox[abprs]-|AIza|AKIA|ya29\.|eyJ[\w-]+\.)[\w-]{8,}/.test(t)) return true
  if (/(?:password|passwort|passcode|пароль|contraseña|mot de passe|hasło|pin|cvv|secret|token|api[ _-]?key)\s*[:=]\s*\S+/i.test(t)) return true
  if (/^[\d -]{13,25}$/.test(t) && card(t.replace(/\D/g, ''))) return true
  if (/^[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?$/.test(t)) return true
  // One-time codes and PINs.
  if (/^\d{4,8}$/.test(t) || /^\d{3}[ -]\d{3}$/.test(t)) return true
  if (/\s/.test(t) || t.length < 8 || t.length > 200) return false
  // Addresses, paths, names of files and people's mail are not passwords.
  if (/^(?:https?:\/\/|www\.|[a-z]:\\|[./~\\])/i.test(t) || /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(t) || /^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,6}(?:[/?#]\S*)?$/i.test(t)) return false
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(t)).length
  return kinds >= 3 || (kinds === 2 && /\d/.test(t) && t.length >= 12)
}

interface Board { text(): Promise<string>; /** Marked by a password manager as not to be kept. */ hidden(): Promise<boolean> }
interface Box { load(): Clip[]; save(clips: Clip[]): void }

/** What the user has copied, on this computer only. Nothing here is ever given to an AI. */
export class Clips {
  private all: Clip[] = []
  private last: string | null = null
  private timer: NodeJS.Timeout | undefined
  private busy = false
  constructor(private readonly board: Board, private readonly box: Box, private readonly changed: () => void, private readonly id: () => string) {}

  get on(): boolean { return this.timer !== undefined }
  set(on: boolean): void {
    if (on === this.on) return
    if (!on) { clearInterval(this.timer); this.timer = undefined; this.all = []; return }
    this.all = this.box.load()
    // What was copied before he was asked to keep it is none of his business.
    this.last = null
    this.timer = setInterval(() => void this.look(), 1500)
  }
  async look(now = Date.now()): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const text = await this.board.text()
      const first = this.last === null
      if (text === this.last) return
      this.last = text
      if (first || !text.trim() || text.length > MAX_TEXT || looksSecret(text) || await this.board.hidden()) return
      // Copied again in the meantime: what was checked may not be what was read.
      if (await this.board.text() !== text) { this.last = ''; return }
      this.keep([{ id: this.id(), text, at: now }, ...this.all.filter((c) => c.text !== text)], now)
    } catch { /* another program holds the clipboard; the next look is soon */ } finally { this.busy = false }
  }
  /** He has put this there himself, so it is not new. */
  own(text: string): void { this.last = text }
  list(now = Date.now()): Clip[] { return this.all.filter((c) => c.at > now - DAYS) }
  find(words: string): Clip[] {
    const q = words.toLowerCase().trim()
    if (/^(?:link|url|address|website|web address)s?$/.test(q)) return this.list().filter((c) => /https?:\/\/|www\./i.test(c.text))
    return this.list().filter((c) => q.split(/\s+/).every((w) => c.text.toLowerCase().includes(w)))
  }
  remove(id: string): void { this.keep(this.all.filter((c) => c.id !== id)) }
  clear(): void { this.keep([]) }
  private keep(clips: Clip[], now = Date.now()): void {
    this.all = clips.filter((c) => c.at > now - DAYS).slice(0, MOST)
    this.box.save(this.all)
    this.changed()
  }
}
