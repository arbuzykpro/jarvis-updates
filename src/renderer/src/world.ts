import { Atlas } from './atlas'
import { Cosmos } from './cosmos'
import { el } from './dom'
import { SCALES, type Scale } from '../../shared/scale'
import type { MapStory } from '../../shared/types'
import type { LiveName } from '../../shared/live'
import './world.css'

const STOP_MS = 9000
const TOLD_MS = 13_000

/** One map for everything: the Earth with its streets, and beyond it space on one side and the smallest things on the other. */
export class World {
  private atlas: Atlas | null = null
  private cosmos: Cosmos | null = null
  private readonly stage = el('div', { className: 'stage' })
  private readonly card = el('div', { className: 'card', hidden: true })
  private readonly strip = el('div', { className: 'strip' })
  private stops: Scale[] = []
  private step = -1
  private timer = 0

  constructor(root: HTMLElement) {
    root.classList.add('world')
    const chip = (id: string, text: string, run: () => void) => { const b = el('button', { type: 'button', onclick: run }, text); b.dataset.scale = id; return b }
    const chips = SCALES.map((s) => chip(s.id, s.short, () => { this.halt(); this.space().go(s.id) }))
    chips.splice(SCALES.findIndex((s) => s.id === 'person'), 0, chip('map', 'Map', () => { this.halt(); this.ground() }))
    this.strip.append(...chips)
    root.append(this.stage, this.card, this.strip)
    this.strip.addEventListener('wheel', (e) => { if (!e.deltaX) { e.preventDefault(); this.strip.scrollLeft += e.deltaY } }, { passive: false })
    this.ground()
  }
  remove(): void { this.halt(); this.atlas?.remove(); this.cosmos?.remove(); this.atlas = null; this.cosmos = null }

  private mark(id: string): void {
    for (const b of this.strip.children as Iterable<HTMLElement>) {
      const on = b.dataset.scale === id
      b.toggleAttribute('aria-current', on)
      if (on) this.strip.scrollTo({ left: b.offsetLeft - (this.strip.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' })
    }
  }
  /** The real map of the Earth. */
  private ground(): Atlas {
    if (this.atlas) return this.atlas
    this.cosmos?.remove()
    this.cosmos = null
    this.card.hidden = true
    const box = el('div', { className: 'atlas' })
    this.stage.replaceChildren(box)
    this.mark('map')
    return this.atlas = new Atlas(box, (out) => { const { cosmos, fresh } = this.open(); if (fresh) cosmos.put(out ? 'earth' : 'person', out ? 7.6 : 0.7) })
  }
  private space(): Cosmos {
    const { cosmos, fresh } = this.open()
    if (fresh) cosmos.put('earth')
    return cosmos
  }
  private open(): { cosmos: Cosmos; fresh: boolean } {
    if (this.cosmos) return { cosmos: this.cosmos, fresh: false }
    this.atlas?.remove()
    this.atlas = null
    const box = el('div', { className: 'cosmos' })
    this.stage.replaceChildren(box)
    this.cosmos = new Cosmos(box, { stop: (s) => this.tell(s), touched: () => this.halt(), earth: (above) => { setTimeout(() => { if (!this.cosmos) return; this.halt(); if (above) this.ground(); else this.cosmos.put('earth') }) } })
    if (!this.cosmos.works) box.append(el('p', { className: 'offline' }, 'This device cannot draw space.'))
    return { cosmos: this.cosmos, fresh: true }
  }
  private tell(s: Scale): void {
    this.card.hidden = false
    this.card.replaceChildren(el('h3', {}, s.name), el('b', {}, s.size), el('p', {}, s.text))
    this.mark(s.id)
  }

  show(story: MapStory): void { this.halt(); this.ground().show(story) }
  live(names: LiveName[]): void { this.halt(); this.ground().live(names) }
  /** Flies from one size or place in space to the next. */
  scale(ids: string[]): void {
    this.halt()
    this.stops = ids.flatMap((id) => SCALES.find((s) => s.id === id) ?? [])
    if (this.stops.length) this.tour(0)
  }
  private tour(i: number, stay = STOP_MS): void {
    clearTimeout(this.timer)
    this.timer = 0
    const stop = this.stops[i]
    if (!stop) return
    this.step = i
    this.space().go(stop.id)
    if (i + 1 < this.stops.length) this.timer = window.setTimeout(() => this.tour(i + 1), stay)
  }
  private halt(): void { clearTimeout(this.timer); this.timer = 0; this.stops = []; this.step = -1 }
  /** Follows what JARVIS is saying. */
  heard(text: string): void {
    if (this.atlas) { this.atlas.heard(text); return }
    if (!this.timer) return
    const named = (s: Scale) => new RegExp(`\\b(?:${s.words})\\b`, 'i').test(text)
    const next = this.stops.findIndex((s, i) => i > this.step && named(s))
    if (next >= 0) this.tour(next, TOLD_MS)
    else if (named(this.stops[this.step]!)) { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.tour(this.step + 1), TOLD_MS) }
  }
}
