import { Core } from './core'
import type { Hud } from './hud'
import { Lights } from './lights'

export type Mood = 'boot' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'

interface Look { glow: number; turn: number; sweep: number; react: number }
const LOOKS: Record<Mood, Look> = {
  boot: { glow: 0.3, turn: 0.5, sweep: 0.2, react: 0 },
  idle: { glow: 0.25, turn: 0.12, sweep: 0.07, react: 0 },
  listening: { glow: 0.8, turn: 0.2, sweep: 0.14, react: 1 },
  thinking: { glow: 0.65, turn: 1.5, sweep: 0.5, react: 0 },
  speaking: { glow: 0.55, turn: 0.3, sweep: 0.18, react: 1 },
  error: { glow: 0.15, turn: 0.04, sweep: 0.03, react: 0 }
}
/** Time constant. A change is about 95% complete after three of these, roughly 450 ms. */
const BLEND = 0.15
const BOOT_STEP = 110
const MAX_SCALE = 3

/** Runs the animation loop and blends between moods. */
export class Stage {
  private readonly lights: Lights
  private core: Core | null = null
  private look: Look = { ...LOOKS.boot }
  private mood: Mood = 'boot'
  private level = 0
  private sweep = 0
  private spin = 0
  private time = 0
  private boot = 0
  private last = 0
  private visible = true
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)')
  /** Loudness of the microphone or of JARVIS's voice, 0 to 1, read on every frame. */
  readLevel: () => number = () => 0
  intensity = 1

  constructor(private readonly hud: Hud) {
    const find = (id: string) => hud.root.querySelector<HTMLCanvasElement>(`#${id}`)!
    this.lights = new Lights(find('lights'), hud.root)
    const canvas = find('core')
    try { this.core = new Core(canvas) } catch (error) { console.warn('3D graphics are unavailable:', (error as Error).message) }
    canvas.addEventListener('webglcontextlost', () => { canvas.style.visibility = 'hidden' })
    canvas.addEventListener('webglcontextrestored', () => { canvas.style.visibility = '' })
    hud.root.addEventListener('layout', () => this.resize())
    this.resize()
    requestAnimationFrame(this.frame)
  }

  setMood(mood: Mood): void {
    const { root } = this.hud
    this.mood = mood
    root.classList.toggle('error', mood === 'error')
    if (mood !== 'boot') { root.classList.remove('off'); return }
    // Switch everything off at once, then on in sequence, starting with the core.
    this.boot = 0
    const parts = [...root.children].filter((n): n is HTMLElement => n instanceof HTMLElement && n.id !== 'lights')
    parts.forEach((n) => { n.style.transitionDelay = '0s' })
    root.classList.add('off')
    void root.offsetWidth
    parts.forEach((n, i) => { n.style.transitionDelay = `${i * (this.reduced.matches ? 0 : BOOT_STEP)}ms` })
    root.classList.remove('off')
    setTimeout(() => parts.forEach((n) => { n.style.transitionDelay = '' }), parts.length * BOOT_STEP + 600)
  }
  recolour(): void { this.core?.recolour() }
  setVisible(visible: boolean): void { this.visible = visible }

  private resize(): void {
    const scale = Math.min(MAX_SCALE, this.hud.zoom * devicePixelRatio)
    this.lights.resize(scale)
    this.core?.resize(scale)
  }

  private readonly frame = (now: number): void => {
    // Hidden in the tray: check back now and then, and draw nothing.
    if (!this.visible || document.hidden) { setTimeout(() => requestAnimationFrame(this.frame), 500); return }
    requestAnimationFrame(this.frame)
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    const calm = this.reduced.matches
    const pace = calm ? 0.12 : 1
    const mix = 1 - Math.exp(-dt / BLEND)
    for (const key of Object.keys(this.look) as (keyof Look)[]) this.look[key] += (LOOKS[this.mood][key] - this.look[key]) * mix
    const heard = this.readLevel() * this.look.react * (calm ? 0.5 : 1)
    this.level += (heard - this.level) * (1 - Math.exp(-dt / (heard > this.level ? 0.035 : 0.16)))
    this.time += dt * pace
    this.sweep += dt * this.look.sweep * pace
    this.spin += dt * this.look.turn * pace * 60
    this.boot = Math.min(1, this.boot + dt / 2.6)

    const glow = this.look.glow * this.intensity
    const level = this.level * this.intensity
    const style = this.hud.root.style
    style.setProperty('--glow', glow.toFixed(3))
    style.setProperty('--level', level.toFixed(3))
    style.setProperty('--spin', `${this.spin.toFixed(1)}deg`)
    this.core?.draw(dt, { glow, turn: this.look.turn, level }, calm)
    if (!document.body.classList.contains('mini')) this.lights.draw({ stars: this.hud.stars, viewing: this.hud.root.classList.contains('viewing'), busy: this.hud.busy, time: this.time, sweep: this.sweep, glow, level, boot: this.boot ** 3 })
  }
}
