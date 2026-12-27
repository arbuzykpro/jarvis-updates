import { connect, type Star } from '../../shared/graph'
import { colour } from './theme'

interface Node extends Star { x: number; y: number; vx: number; vy: number; links: number; phase: number }
const MOST = 160

/** The Memory Map: every memory and note is a star, and those that share words pull each other together. */
export class MemoryMap {
  readonly canvas = document.createElement('canvas')
  private nodes: Node[] = []
  private links: [number, number][] = []
  private hover = -1
  private picked = ''
  private heat = 1
  private last = 0
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private readonly pick: (star: Star | null) => void) {
    this.canvas.className = 'map'
    this.canvas.setAttribute('role', 'img')
    this.canvas.onpointermove = (e) => { this.hover = this.at(e); this.canvas.style.cursor = this.hover >= 0 ? 'pointer' : '' }
    this.canvas.onpointerleave = () => { this.hover = -1 }
    this.canvas.onclick = (e) => { const star = this.nodes[this.at(e)]; this.picked = star?.id ?? ''; this.pick(star ?? null) }
    requestAnimationFrame(this.frame)
  }

  set(stars: Star[]): void {
    const known = new Map(this.nodes.map((n) => [n.id, n]))
    this.nodes = stars.slice(-MOST).map((s, i) => {
      const angle = i * 2.4
      const far = 0.12 + 0.32 * Math.sqrt(i / Math.max(1, stars.length))
      return { x: 0.5 + Math.cos(angle) * far, y: 0.5 + Math.sin(angle) * far, vx: 0, vy: 0, phase: i * 1.7, ...known.get(s.id), ...s, links: 0 }
    })
    this.links = connect(this.nodes)
    for (const [a, b] of this.links) { this.nodes[a]!.links++; this.nodes[b]!.links++ }
    this.canvas.ariaLabel = `Map of ${this.nodes.length} memories and notes with ${this.links.length} connections. The list below holds the same entries.`
    this.heat = 1
  }
  select(id: string): void { this.picked = id }

  private at(e: PointerEvent | MouseEvent): number {
    const box = this.canvas.getBoundingClientRect()
    let best = -1
    let near = 16 * (box.width / 460)
    this.nodes.forEach((n, i) => { const d = Math.hypot(n.x * box.width + box.left - e.clientX, n.y * box.height + box.top - e.clientY); if (d < near) { near = d; best = i } })
    return best
  }

  private settle(ratio: number): void {
    const { nodes, links } = this
    const room = Math.sqrt(0.16 / Math.max(6, nodes.length))
    for (const [i, a] of nodes.entries()) {
      a.vx += (0.5 - a.x) * 0.004
      a.vy += (0.5 - a.y) * 0.006
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]!
        const dx = (a.x - b.x) * ratio || 0.001
        const dy = a.y - b.y || 0.001
        const d = Math.max(0.01, Math.hypot(dx, dy))
        if (d > room * 3.4) continue
        const push = (room * room / (d * d)) * 0.0016
        a.vx += (dx / d) * push; a.vy += (dy / d) * push
        b.vx -= (dx / d) * push; b.vy -= (dy / d) * push
      }
    }
    for (const [i, j] of links) {
      const a = nodes[i]!
      const b = nodes[j]!
      const dx = (b.x - a.x) * ratio
      const dy = b.y - a.y
      const d = Math.max(0.01, Math.hypot(dx, dy))
      const pull = (d - room * 0.9) * 0.012
      a.vx += (dx / d) * pull; a.vy += (dy / d) * pull
      b.vx -= (dx / d) * pull; b.vy -= (dy / d) * pull
    }
    for (const n of nodes) {
      n.vx *= 0.86; n.vy *= 0.86
      n.x = Math.max(0.04, Math.min(0.96, n.x + n.vx * this.heat))
      n.y = Math.max(0.08, Math.min(0.92, n.y + n.vy * this.heat))
    }
    this.heat = Math.max(0, this.heat * 0.993 - 0.0004)
  }

  private readonly frame = (now: number): void => {
    // Ends by itself once the tab is left.
    if (this.last && !this.canvas.isConnected) return
    requestAnimationFrame(this.frame)
    this.last = now
    const box = this.canvas.getBoundingClientRect()
    if (!box.width || document.hidden) return
    const width = Math.round(box.width * devicePixelRatio)
    const height = Math.round(box.height * devicePixelRatio)
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height }
    if (this.heat > 0.02) this.settle(width / height)
    const g = this.canvas.getContext('2d')!
    const unit = width / 460
    const main = colour('--a')
    const warm = colour('--h')
    const time = this.calm ? 0 : now / 1000
    g.clearRect(0, 0, width, height)
    const spot = (n: Node) => [n.x * width + Math.sin(time * 0.5 + n.phase) * unit * 1.2, n.y * height + Math.cos(time * 0.4 + n.phase) * unit * 1.2] as const
    const focus = this.hover >= 0 ? this.hover : this.nodes.findIndex((n) => n.id === this.picked)
    for (const [a, b] of this.links) {
      const lit = a === focus || b === focus
      g.strokeStyle = `rgb(${main} / ${lit ? 0.9 : focus >= 0 ? 0.12 : 0.3})`
      g.lineWidth = unit * (lit ? 1.1 : 0.6)
      g.beginPath(); g.moveTo(...spot(this.nodes[a]!)); g.lineTo(...spot(this.nodes[b]!)); g.stroke()
    }
    this.nodes.forEach((n, i) => {
      const [x, y] = spot(n)
      const size = unit * (2 + Math.min(4, n.links) * 0.55) * (i === focus ? 1.5 : 1)
      const color = n.kind === 'note' ? warm : main
      const glow = g.createRadialGradient(x, y, 0, x, y, size * 4)
      glow.addColorStop(0, `rgb(${color} / ${0.42 + 0.14 * Math.sin(time * 1.4 + n.phase)})`)
      glow.addColorStop(1, `rgb(${color} / 0)`)
      g.fillStyle = glow
      g.beginPath(); g.arc(x, y, size * 4, 0, 7); g.fill()
      g.fillStyle = i === focus ? '#fff' : `rgb(${color})`
      g.beginPath(); g.arc(x, y, size, 0, 7); g.fill()
    })
    const n = this.nodes[focus]
    if (!n) return
    const label = n.text.length > 62 ? `${n.text.slice(0, 60)}…` : n.text
    g.font = `600 ${10 * unit}px 'Red Hat Display', sans-serif`
    const [x, y] = spot(n)
    const w = g.measureText(label).width + 12 * unit
    const left = Math.max(4, Math.min(width - w - 4, x - w / 2))
    const top = y > 34 * unit ? y - 28 * unit : y + 12 * unit
    g.fillStyle = 'rgb(1 8 16 / 0.92)'
    g.strokeStyle = `rgb(${main} / 0.6)`
    g.lineWidth = unit * 0.7
    g.beginPath(); g.roundRect(left, top, w, 17 * unit, 4 * unit); g.fill(); g.stroke()
    g.fillStyle = '#e8f7fc'
    g.textBaseline = 'middle'
    g.fillText(label, left + 6 * unit, top + 9 * unit)
  }
}
