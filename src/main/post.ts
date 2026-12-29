import { randomUUID } from 'node:crypto'
import { MAX_POST, webLink, type Post, type PostKind } from '../shared/mirror'

const DAY = 86_400_000
/** What waits for the iPhone. Only in memory, and for a day at most. */
export class PostBox {
  private waiting: Post[] = []
  constructor(private readonly added: () => void = () => {}) {}
  add(kind: PostKind, text: string, now = Date.now()): void {
    const plain = text.trim().slice(0, MAX_POST)
    if (kind !== 'show' && !plain) throw new Error('There is nothing to send.')
    const link = kind === 'link' ? webLink(plain) : null
    if (kind === 'link' && !link) throw new Error('That is not the address of a web page.')
    // Asking twice for the screen is once enough.
    this.waiting = [...this.waiting.filter((p) => kind !== 'show' || p.kind !== 'show'), { id: randomUUID(), at: now, kind, text: link ?? plain }].slice(-30)
    this.added()
  }
  list(now = Date.now()): Post[] { return (this.waiting = this.waiting.filter((p) => now - p.at < (p.kind === 'show' ? 5 * 60_000 : DAY))) }
  done(ids: string[]): void { this.waiting = this.waiting.filter((p) => !ids.includes(p.id)) }
  clear(): void { this.waiting = [] }
}
