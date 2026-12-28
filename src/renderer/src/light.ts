import { FRAGMENT, VERTEX } from './shaders'

export type Mode = 'idle' | 'listening' | 'thinking' | 'speaking'
const MODES: Mode[] = ['idle', 'listening', 'thinking', 'speaking']
const COUNT = 17000
const NAMES = ['W', 't', 'amp', 'R', 'px', 'boot', 'F', 'res', 'ctr', 'tilt', 'a', 'b', 'hot'] as const
type Rgb = [number, number, number]
export interface Place { x: number; y: number; r: number; dial: boolean }
export interface Mark { hour: number; past: boolean; text: string; time: string }
/** A panel that the names on the ring must not run into. */
export interface Wall { left: number; right: number; top: number; bottom: number }
export interface Look { mode: Mode; level: number; marks: Mark[]; focus: number | null; bad: boolean; wave: boolean; /** Something is being said below him. */ said: boolean; tilt: [number, number]; walls: Wall[]; scale: number }

/** JARVIS himself: thousands of points of light, with the hours of the day in a ring around him. */
export class Core {
  private gl: WebGLRenderingContext | null = null
  private at: Partial<Record<(typeof NAMES)[number], WebGLUniformLocation | null>> = {}
  private readonly c: CanvasRenderingContext2D
  private colours: { a: Rgb; b: Rgb; h: Rgb; line: string; hot: string } = { a: [0.3, 0.9, 1], b: [0.2, 0.5, 1], h: [1, 0.7, 0.4], line: '#4fe3ff', hot: '#ffb45c' }
  private w = 1; private h = 1; private dpr = 1
  private x = 0; private y = 0; private r = 0
  private mix = [1, 0, 0, 0]; private dial = 0; private focus = 0; private fraction = 1
  private t = 0; private boot = 0; private bad = 0; private tilt: [number, number] = [0, 0]
  amp = 0

  constructor(private readonly points: HTMLCanvasElement, private readonly lines: HTMLCanvasElement) {
    this.c = lines.getContext('2d')!
    // The graphics driver may restart, for example after sleep. Until it is back the browser
    // paints this canvas solid white, over everything below it, so it is hidden.
    points.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; points.style.visibility = 'hidden' })
    points.addEventListener('webglcontextrestored', () => this.setup())
    this.setup()
  }

  private setup(): void {
    const gl = this.points.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false })
    if (!gl) return
    const program = gl.createProgram()!
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.error('[core]', gl.getProgramInfoLog(program)); return }
    gl.useProgram(program)
    // In random order, so that the first few alone also make a whole sphere.
    const order = Array.from({ length: COUNT }, (_, i) => i)
    for (let i = COUNT - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!] }
    const data = new Float32Array(COUNT * 4)
    order.forEach((n, i) => { const y = 1 - 2 * (n + 0.5) / COUNT; const r = Math.sqrt(1 - y * y); const a = n * 2.399963; data.set([r * Math.cos(a), y, r * Math.sin(a), Math.random()], i * 4) })
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const p = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 4, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
    this.at = Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(program, n)]))
    this.gl = gl
    this.points.style.visibility = ''
  }

  recolour(): void {
    const style = getComputedStyle(document.documentElement)
    const hex = (name: string) => style.getPropertyValue(name).trim()
    const rgb = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as Rgb
    this.colours = { a: rgb(hex('--a')), b: rgb(hex('--b')), h: rgb(hex('--h')), line: hex('--a'), hot: hex('--h') }
  }

  restart(): void { this.boot = 0 }

  resize(): void {
    this.w = this.points.clientWidth; this.h = this.points.clientHeight; this.dpr = Math.min(devicePixelRatio || 1, 2)
    for (const canvas of [this.points, this.lines]) { canvas.width = this.w * this.dpr; canvas.height = this.h * this.dpr }
  }

  draw(dt: number, to: Place, look: Look, calm: boolean): void {
    const slow = calm ? 0.3 : 1
    this.t += dt * slow * (1 + this.mix[2]! * 1.2 + this.mix[3]! * 0.5)
    this.boot = Math.min(1, this.boot + dt / (calm ? 0.3 : 1.8))
    const ease = 1 - Math.exp(-dt * 5)
    if (!this.r) { this.x = to.x; this.y = to.y; this.r = to.r }
    this.x += (to.x - this.x) * ease; this.y += (to.y - this.y) * ease; this.r += (to.r - this.r) * ease
    MODES.forEach((m, i) => { this.mix[i]! += ((m === look.mode ? 1 : 0) - this.mix[i]!) * ease })
    this.bad += ((look.bad ? 1 : 0) - this.bad) * ease
    if (!calm) for (const i of [0, 1] as const) this.tilt[i] += (look.tilt[i] - this.tilt[i]) * ease * 0.5
    this.dial += ((to.dial ? 1 : 0) - this.dial) * (1 - Math.exp(-dt * (to.dial ? 4 : 16)))
    this.focus += ((look.focus === null ? 0 : 1) - this.focus) * ease
    if (look.focus !== null) this.fraction = look.focus
    const t = this.t
    const want = look.mode === 'speaking' ? Math.max(look.level, 0.3 + 0.6 * Math.abs(Math.sin(t * 5.1) * Math.sin(t * 2.3 + 1))) : look.mode === 'listening' ? 0.12 + look.level * 0.9 : look.mode === 'thinking' ? 0.15 : 0.03 + 0.03 * Math.sin(t * 1.4)
    this.amp += (want - this.amp) * (1 - Math.exp(-dt * 12))
    this.drawPoints()
    this.drawLines(look)
  }

  private drawPoints(): void {
    const { gl, at, dpr, r } = this
    if (!gl) return
    const { h } = this.colours
    const upset = (c: Rgb, to: Rgb) => c.map((v, i) => v + (to[i]! - v) * this.bad) as Rgb
    const a = upset(this.colours.a, [1, 0.45, 0.3])
    const b = upset(this.colours.b, [0.8, 0.1, 0.12])
    gl.viewport(0, 0, this.points.width, this.points.height)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform4f(at.W!, this.mix[0]!, this.mix[1]!, this.mix[2]!, this.mix[3]!)
    gl.uniform1f(at.t!, this.t); gl.uniform1f(at.amp!, this.amp); gl.uniform1f(at.R!, r * dpr)
    gl.uniform1f(at.px!, dpr * Math.max(0.75, Math.min(2.2, r / 105))); gl.uniform1f(at.boot!, 1 - (1 - this.boot) ** 3); gl.uniform1f(at.F!, this.focus)
    gl.uniform2f(at.res!, this.points.width, this.points.height); gl.uniform2f(at.ctr!, this.x * dpr, (this.h - this.y) * dpr); gl.uniform2f(at.tilt!, this.tilt[0] * 0.5, this.tilt[1] * 0.3)
    gl.uniform3f(at.a!, ...a); gl.uniform3f(at.b!, ...b); gl.uniform3f(at.hot!, ...h)
    gl.drawArrays(gl.POINTS, 0, Math.round(COUNT * Math.min(1, Math.max(0.06, (r / 105) ** 2))))
  }

  private drawLines(look: Look): void {
    const { c, x, y, t, amp } = this
    const { line, hot, b } = this.colours
    const show = Math.max(0, Math.min(1, this.boot * 2 - 1))
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    c.clearRect(0, 0, this.w, this.h)
    if (!show) return
    const R = this.r
    c.lineCap = 'round'
    if (look.wave) this.wave(show)
    c.globalCompositeOperation = 'lighter'
    const size = (0.55 + amp * 0.75) * R * 1.9
    const heart = c.createRadialGradient(x, y, 0, x, y, size)
    heart.addColorStop(0, '#fff'); heart.addColorStop(0.07, line); heart.addColorStop(0.32, `rgba(${b.map((v) => Math.round(v * 255))},.42)`); heart.addColorStop(1, 'transparent')
    c.globalAlpha = show * (0.42 + amp * 0.5); c.fillStyle = heart
    c.beginPath(); c.arc(x, y, size, 0, 7); c.fill()
    const clear = show * this.dial * (1 - this.focus)
    if (clear > 0.01) for (let j = 0; j < 3; j++) {
      const a = t * (j % 2 ? -0.35 : 0.22) * (1 + this.mix[2]! * 0.6) + j * 2
      c.globalAlpha = clear * [0.5, 0.28, 0.16][j]!; c.strokeStyle = line; c.lineWidth = [2, 1, 5][j]!
      for (const [from, length] of [[0, 0.9], [2.3, 0.35], [3.6, 1.3]] as const) { c.beginPath(); c.arc(x, y, R * (1.44 + j * 0.045), a + from, a + from + length); c.stroke() }
    }
    c.globalCompositeOperation = 'source-over'
    const ring = R * 1.62
    if (this.focus * this.dial > 0.02) {
      c.globalAlpha = show * this.focus * this.dial; c.strokeStyle = c.shadowColor = line; c.lineWidth = 3; c.shadowBlur = 22
      c.beginPath(); c.arc(x, y, ring, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.fraction); c.stroke(); c.shadowBlur = 0
    }
    if (clear <= 0.01) { c.globalAlpha = 1; return }
    const angle = (hour: number) => hour / 24 * Math.PI * 2 - Math.PI / 2
    const point = (radius: number, a: number): [number, number] => [x + radius * Math.cos(a), y + radius * Math.sin(a)]
    const now = new Date()
    const hour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600
    c.strokeStyle = line
    for (let i = 0; i < 96 * show; i++) {
      const a = angle(i / 4); const full = i % 4 === 0
      c.globalAlpha = clear * (i / 4 < hour ? 0.24 : full ? 0.9 : 0.5); c.lineWidth = full ? 1.6 : 1
      c.beginPath(); c.moveTo(...point(ring, a)); c.lineTo(...point(ring + (i % 24 === 0 ? 15 : full ? 9 : 4) * look.scale, a)); c.stroke()
    }
    c.fillStyle = line; const u = look.scale
    c.font = `600 ${14 * u}px Rajdhani`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.globalAlpha = clear * 0.75
    for (const i of [0, 6, 12, 18]) c.fillText(String(i).padStart(2, '0'), ...point(ring + 27 * u, angle(i)))
    const a = angle(hour)
    const trail = c.createConicGradient(a - 1.1, x, y)
    trail.addColorStop(0, 'transparent'); trail.addColorStop(1.1 / 6.2832, line); trail.addColorStop(1.1 / 6.2832 + 0.0001, 'transparent')
    c.globalAlpha = clear * 0.75; c.strokeStyle = trail; c.lineWidth = 3
    c.beginPath(); c.arc(x, y, ring + 21 * u, a - 1.1, a); c.stroke()
    c.globalAlpha = clear; c.fillStyle = '#fff'; c.shadowColor = line; c.shadowBlur = 20
    c.beginPath(); c.arc(...point(ring + 21 * u, a), 4.5, 0, 7); c.fill(); c.shadowBlur = 0
    for (const mark of look.marks) {
      const k = angle(mark.hour)
      c.save(); c.translate(...point(ring + 6, k)); c.rotate(k + Math.PI / 4)
      c.globalAlpha = clear * (mark.past ? 0.4 : 1); c.fillStyle = mark.past ? line : hot
      if (!mark.past) { c.shadowColor = hot; c.shadowBlur = 14 }
      c.fillRect(-4.5 * u, -4.5 * u, 9 * u, 9 * u); c.restore()
    }
    this.names(look, clear, ring)
    c.globalAlpha = 1
  }

  /** The names of today's entries, written beside the ring where there is room. */
  private names(look: Look, clear: number, ring: number): void {
    const { c, x, y } = this
    const u = look.scale
    const taken = { left: [] as number[], right: [] as number[] }
    // The next ones matter most, so they get their place first.
    for (const mark of look.marks.toSorted((a, b) => Number(a.past) - Number(b.past) || a.hour - b.hour)) {
      const k = mark.hour / 24 * Math.PI * 2 - Math.PI / 2
      const side = Math.cos(k) < 0 ? -1 : 1
      const [ex, ey] = [x + (ring + 44 * u) * Math.cos(k), y + (ring + 44 * u) * Math.sin(k)]
      const used = side < 0 ? taken.left : taken.right
      if (ey < 26 * u || ey > this.h - (look.said ? 230 : 150) * u || used.some((other) => Math.abs(other - ey) < 38 * u)) continue
      const from = ex + side * 25 * u
      const walls = look.walls.filter((w) => ey > w.top - 24 * u && ey < w.bottom + 24 * u)
      const end = side < 0 ? Math.max(90 * u, ...walls.filter((w) => w.left < x).map((w) => w.right)) : Math.min(this.w - 16 * u, ...walls.filter((w) => w.left > x).map((w) => w.left))
      const room = (end - from) * side - 12 * u
      if (room < 40 * u) continue
      used.push(ey)
      c.globalAlpha = clear * (mark.past ? 0.45 : 1)
      c.strokeStyle = mark.past ? this.colours.line : this.colours.hot; c.lineWidth = 1
      c.beginPath(); c.moveTo(x + (ring + 14 * u) * Math.cos(k), y + (ring + 14 * u) * Math.sin(k)); c.lineTo(ex, ey); c.lineTo(ex + side * 18 * u, ey); c.stroke()
      c.textAlign = side < 0 ? 'right' : 'left'
      c.fillStyle = '#e8f7fc'; c.font = `500 ${14 * u}px 'Red Hat Display'`
      let name = mark.text
      while (name.length > 2 && c.measureText(name).width > Math.min(room, 190 * u)) name = `${name.replace(/…$/, '').slice(0, -1).trimEnd()}…`
      c.fillText(name, from, ey - 8 * u)
      c.fillStyle = mark.past ? this.colours.line : this.colours.hot; c.font = `600 ${15 * u}px Rajdhani`
      c.fillText(mark.time, from, ey + 9 * u)
    }
    c.globalAlpha = 1
  }

  /** The line along the bottom that moves with the voice. */
  private wave(show: number): void {
    const { c, w, h, t } = this
    const fade = c.createLinearGradient(0, 0, w, 0)
    fade.addColorStop(0, 'transparent'); fade.addColorStop(0.5, this.colours.line); fade.addColorStop(1, 'transparent')
    c.strokeStyle = fade
    const tall = Math.min(26, h * 0.035) * (0.12 + this.amp)
    for (let j = 0; j < 3; j++) {
      c.globalAlpha = show * [0.9, 0.4, 0.2][j]!; c.lineWidth = [1.8, 1.2, 1][j]!
      c.beginPath()
      for (let px = 0; px <= w + 6; px += 6) {
        const at = px / w * 1400
        c.lineTo(px, h * 0.94 + Math.exp(-(((px - w / 2) / (w * 0.2)) ** 2)) * tall * Math.sin(at * 0.021 * (1 + j * 0.35) + t * (3 + j) + j) * Math.sin(at * 0.007 - t))
      }
      c.stroke()
    }
  }
}
