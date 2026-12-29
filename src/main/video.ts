import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'

/** The live screen as real video, for the phone. Everything stays in memory. */
export interface Tier { width: number; fps: number; kbit: number }
/** From sharp to small. */
export const TIERS: Tier[] = [
  { width: 1920, fps: 60, kbit: 12_000 }, { width: 1280, fps: 60, kbit: 6000 }, { width: 1280, fps: 60, kbit: 2500 }, { width: 960, fps: 30, kbit: 1100 }, { width: 720, fps: 20, kbit: 500 }
]
const HOME = 1, AWAY = 2

/** Takes the pictures out of the FLV that ffmpeg writes. Unlike bare H.264 it says how long each one is, so nothing has to wait for the next. */
export class Flv {
  private held: Buffer = Buffer.alloc(0)
  private begun = false
  constructor(private readonly config: (avcc: Buffer) => void, private readonly picture: (key: boolean, data: Buffer) => void) {}
  push(chunk: Buffer): void {
    this.held = this.held.length ? Buffer.concat([this.held, chunk]) : chunk
    if (!this.begun) {
      if (this.held.length < 13) return
      if (this.held.toString('latin1', 0, 3) !== 'FLV') throw new Error('That is no video.')
      this.held = this.held.subarray(13)
      this.begun = true
    }
    while (this.held.length >= 11) {
      const size = this.held.readUIntBE(1, 3)
      if (this.held.length < size + 15) return
      const type = this.held[0]!, body = this.held.subarray(11, 11 + size)
      this.held = this.held.subarray(size + 15)
      if (type !== 9 || size < 6 || (body[0]! & 15) !== 7) continue
      if (body[1] === 0) this.config(Buffer.from(body.subarray(5)))
      else if (body[1] === 1) this.picture(body[0]! >> 4 === 1, Buffer.from(body.subarray(5)))
    }
  }
}

/** What films and compresses. Which one works depends on the graphics cards, so they are tried in this order. */
const WAYS: { card: number; coder: string[]; load?: string }[] = [
  ...[0, 1].flatMap((card) => [
    { card, coder: ['h264_nvenc', '-preset', 'p1', '-tune', 'ull', '-zerolatency', '1', '-delay', '0'] },
    { card, coder: ['h264_amf', '-usage', 'ultralowlatency', '-latency', '1'] }
  ]),
  { card: 0, coder: ['libopenh264'], load: ',hwdownload,format=bgra,format=yuv420p' }
]
export interface Where { /** Changes when another screen has to be filmed. */ id: string; width: number; height: number; /** Which screen, in the words of ffmpeg. */ source: string }
export function videoArgs(way: number, tier: Tier, where: Where): string[] {
  const { card, coder, load = '' } = WAYS[way]!
  const width = Math.min(tier.width, where.width) & ~1, height = Math.round(width * where.height / where.width / 2) * 2
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-init_hw_device', `d3d11va=g:${card}`,
    '-filter_complex', `gfxcapture=${where.source}:width=${width}:height=${height}:resize_mode=scale:max_framerate=${tier.fps}${load}`,
    '-fps_mode', 'passthrough', '-c:v', ...coder, '-b:v', `${tier.kbit}k`, '-maxrate', `${tier.kbit}k`, '-bufsize', `${Math.round(tier.kbit / 4)}k`, '-bf', '0', '-g', '600',
    '-flags', '+global_header', '-flush_packets', '1', '-f', 'flv', 'pipe:1']
}

export interface Film { stop(): void }
export class ScreenVideo {
  /** The way that worked last. */
  private way = 0
  private broken = false
  constructor(private readonly file: string, readonly where: () => Promise<Where>, private readonly open: typeof spawn = spawn) {}
  get ready(): boolean { return !this.broken && existsSync(this.file) }

  /** Films until it is stopped. Null when this computer cannot do it. */
  async start(tier: Tier, where: Where, take: (kind: 'config' | 'key' | 'delta', data: Buffer) => void, ended: () => void): Promise<Film | null> {
    for (let n = 0; n < WAYS.length; n++) {
      const way = (this.way + n) % WAYS.length
      const film = await this.attempt(way, tier, where, take, ended)
      if (film) { this.way = way; return film }
    }
    this.broken = true
    console.warn('[video] nothing here can compress the screen, so the phone gets pictures')
    return null
  }
  private attempt(way: number, tier: Tier, where: Where, take: (kind: 'config' | 'key' | 'delta', data: Buffer) => void, ended: () => void): Promise<Film | null> {
    return new Promise((resolve) => {
      let child: ChildProcess
      let state: 'starting' | 'running' | 'over' = 'starting'
      let config: Buffer | null = null
      const over = () => { const was = state; state = 'over'; clearTimeout(late); child?.kill(); if (was === 'starting') resolve(null); else if (was === 'running') ended() }
      const late = setTimeout(over, 3500)
      const film: Film = { stop: () => { state = 'over'; child.kill() } }
      const flv = new Flv((avcc) => { config = avcc; if (state === 'running') take('config', avcc) }, (key, data) => {
        if (state === 'over') return
        if (state === 'starting') {
          if (!key || !config) return
          state = 'running'
          clearTimeout(late)
          resolve(film)
          take('config', config)
        }
        take(key ? 'key' : 'delta', data)
      })
      try { child = this.open(this.file, videoArgs(way, tier, where), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { over(); return }
      child.stdout!.on('data', (chunk: Buffer) => { try { flv.push(chunk) } catch { over() } })
      child.on('error', over)
      child.on('exit', over)
    })
  }
}

/** Decides how much the connection can carry, from how much longer than the way itself the pictures take. */
export class VideoPace {
  tier: number
  /** The phone shows the picture enlarged. */
  sharp = false
  private shortest = Infinity
  private lag = 0
  private changed = 0
  private good = 0
  private rest = 6000
  constructor(light: boolean) { this.tier = light ? AWAY : HOME }
  /** Returns the new tier when it changes. */
  arrived(took: number, now = Date.now()): number | null {
    this.shortest = Math.min(this.shortest, took)
    this.lag = this.lag ? this.lag * 0.85 + took * 0.15 : took
    this.changed ||= now
    const over = this.lag - this.shortest
    if (over > 180) { this.good = 0; return now - this.changed > 1200 ? this.go(1, now) : null }
    if (over > 70) { this.good = 0; return null }
    this.good ||= now
    if (!this.sharp && !this.tier) return this.go(1, now)
    return now - this.good > this.rest && this.tier > (this.sharp ? 0 : HOME) ? this.go(-1, now) : null
  }
  /** Nothing gets through any more. */
  stuck(now = Date.now()): number | null { return now - this.changed > 1200 ? this.go(1, now) : null }
  private go(by: number, now: number): number | null {
    const next = this.tier + by
    if (next >= TIERS.length) return null
    // After it was too much, it takes longer each time before he tries more again.
    if (by > 0 && this.lag - this.shortest > 180) this.rest = Math.min(120_000, this.rest * 2)
    this.changed = now
    this.good = 0
    this.lag = 0
    return (this.tier = next)
  }
}
