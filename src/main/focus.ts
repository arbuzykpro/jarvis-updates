/** A focus session or a quiet time. JARVIS keeps his announcements to himself until it is over. */
export class Focus {
  private held: string[] = []
  private timer: NodeJS.Timeout | undefined
  running: { from: number; until: number } | null = null
  constructor(private readonly over: (minutes: number, held: string[], finished: boolean) => void) {}

  start(minutes: number): void {
    clearTimeout(this.timer)
    const now = Date.now()
    this.running = { from: this.running?.from ?? now, until: now + minutes * 60_000 }
    this.wait()
  }
  /** Goes on after a restart. */
  resume(from: number, until: number): void {
    clearTimeout(this.timer)
    this.running = { from, until }
    this.wait()
  }
  /** Returns false when no session was running. */
  stop(finished = false): boolean {
    if (!this.running) return false
    clearTimeout(this.timer)
    const minutes = Math.max(1, Math.round((Date.now() - this.running.from) / 60_000))
    const held = this.held
    this.running = null
    this.held = []
    this.over(minutes, held, finished)
    return true
  }
  /** Keeps a line for later. Returns false when it may be spoken now. */
  hold(line: string): boolean {
    if (!this.running) return false
    this.held.push(line)
    return true
  }
  private wait(): void {
    // The clock decides, so a session that ends while the computer sleeps is over when it wakes.
    this.timer = setTimeout(() => { if (Date.now() >= (this.running?.until ?? 0)) this.stop(true); else this.wait() }, Math.min(5000, Math.max(20, (this.running?.until ?? 0) - Date.now())))
  }
}
