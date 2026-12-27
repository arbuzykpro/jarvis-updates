import type { Hud } from './hud'
import { Core, type Mode } from './light'

export type Mood = 'boot' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'
const MODES: Record<Mood, Mode> = { boot: 'idle', idle: 'idle', listening: 'listening', thinking: 'thinking', speaking: 'speaking', error: 'idle' }
/** Faster screens gain nothing visible, only heat. */
const FRAME = 1000 / 66

/** Runs the animation loop. JARVIS stands in the middle at home and beside the title in a tab. */
export class Stage {
  private readonly core: Core
  private readonly glow = document.getElementById('glow')!
  private readonly talk = document.getElementById('talk')!
  private mood: Mood = 'boot'
  private level = 0
  private last = 0
  private visible = true
  private shown = ''
  private light = ''
  private tilt: [number, number] = [0, 0]
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)')
  /** Loudness of the microphone or of JARVIS's voice, 0 to 1, read on every frame. */
  readLevel: () => number = () => 0
  /** Called on every drawn frame, for words that light up as they are spoken. */
  onFrame: () => void = () => {}
  intensity = 1

  constructor(private readonly hud: Hud) {
    this.core = new Core(document.getElementById('points') as HTMLCanvasElement, document.getElementById('lines') as HTMLCanvasElement)
    this.core.recolour()
    hud.root.addEventListener('layout', () => this.core.resize())
    this.core.resize()
    addEventListener('pointermove', (e) => { this.tilt = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5] })
    requestAnimationFrame(this.frame)
  }

  setMood(mood: Mood): void {
    this.mood = mood
    this.hud.root.classList.toggle('off', mood === 'boot')
    if (mood === 'boot') this.core.restart()
  }
  recolour(): void { this.core.recolour() }
  setVisible(visible: boolean): void { this.visible = visible }

  private readonly frame = (now: number): void => {
    // Hidden in the tray: check back now and then, and draw nothing.
    if (!this.visible || document.hidden) { setTimeout(() => requestAnimationFrame(this.frame), 500); return }
    requestAnimationFrame(this.frame)
    if (now - this.last < FRAME - 1) return
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    const heard = this.readLevel() * this.intensity
    this.level += (heard - this.level) * (1 - Math.exp(-dt / (heard > this.level ? 0.035 : 0.16)))
    const place = this.hud.place()
    const focus = this.hud.focusLeft()
    this.core.draw(dt, place, {
      mode: MODES[this.mood], level: this.level, focus, bad: this.mood === 'error', wave: this.hud.home && !this.hud.mini, said: document.body.classList.contains('said'), tilt: this.tilt, scale: this.hud.zoom,
      marks: place.dial && focus === null ? this.hud.marks : [], walls: this.hud.walls
    }, this.reduced.matches)
    const light = (this.core.amp * this.intensity).toFixed(1)
    if (light !== this.light) { this.light = light; this.hud.root.style.setProperty('--v', light) }
    this.glow.style.opacity = (0.32 + this.core.amp * 0.55 * this.intensity).toFixed(2)
    const spot = `${Math.round(place.x)}px ${Math.round(place.y)}px ${Math.round(place.r)}px`
    if (spot !== this.shown) {
      this.shown = spot
      const [x, y, r] = spot.split(' ') as [string, string, string]
      for (const node of [this.glow, this.talk]) { node.style.setProperty('--cx', x); node.style.setProperty('--cy', y); node.style.setProperty('--r', r) }
    }
    this.onFrame()
  }
}
