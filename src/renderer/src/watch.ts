import type { Watching } from '../../shared/watch'
import { el } from './dom'

/** The small live picture in the corner while somebody sees the screen, with a button to end it. */
export class WatchPanel {
  private readonly picture = el('canvas', { width: 320, height: 180, ariaLabel: 'Live picture of your screen' })
  private readonly title = el('strong', {})
  private readonly text = el('p', {})
  private readonly box: HTMLElement
  private last = 0
  constructor(stop: () => void) {
    this.box = el('aside', { id: 'watch', hidden: true, ariaLabel: 'Live screen' }, this.picture, el('div', {}, el('i', {}), this.title), this.text, el('button', { type: 'button', onclick: stop }, 'Stop'))
    document.body.append(this.box)
  }
  update(state: Watching): void {
    this.box.hidden = !state.jarvis && !state.phone
    this.title.textContent = state.phone ? 'Live on your iPhone' : 'Watching live'
    this.text.textContent = state.until ? `I will tell you: ${state.until}` : state.phone ? 'Your iPhone sees this screen now.' : 'Ask me about anything on it.'
    if (this.box.hidden) this.picture.getContext('2d')!.clearRect(0, 0, this.picture.width, this.picture.height)
  }
  async draw(jpeg: Uint8Array): Promise<void> {
    const mine = ++this.last
    const image = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })).catch(() => null)
    if (!image) return
    if (mine === this.last && !this.box.hidden) {
      this.picture.height = Math.round(this.picture.width * image.height / image.width)
      this.picture.getContext('2d')!.drawImage(image, 0, 0, this.picture.width, this.picture.height)
    }
    image.close()
  }
}
