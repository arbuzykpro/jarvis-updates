import './iphone.css'
import type { IphoneApi } from '../../preload/iphone'
import type { MirrorPart } from '../../shared/mirror'
import { el } from './dom'

const api = (window as unknown as { iphone: IphoneApi }).iphone
const picture = el('canvas', { width: 9, height: 19, hidden: true })
const pen = picture.getContext('2d', { alpha: false })!
const say = el('div', { id: 'say' })
const field = el('textarea', { maxLength: 5000 })
const send = el('button', { type: 'submit' }), ask = el('button', { type: 'button' })
const top = el('input', { type: 'checkbox', onchange: () => api.top(top.checked) }), topText = el('span')
const said = el('p', { role: 'status' })
document.body.append(el('div', { id: 'stage' }, picture, say), el('form', { onsubmit: (e: Event) => { e.preventDefault(); void post('send') } }, field, send, ask, el('label', {}, top, topText), said))
ask.onclick = () => void post('ask')
field.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void post('send') } }

let late = 0
async function post(kind: 'send' | 'ask'): Promise<void> {
  const text = field.value.trim()
  if (!text) { field.focus(); return }
  said.textContent = await api.post(kind, text)
  field.value = ''
  clearTimeout(late)
  late = window.setTimeout(() => { said.textContent = '' }, 7000)
}

let decoder: VideoDecoder | null = null
let turns = new Map<number, number>()
/** The film can be followed only from a whole picture on. */
let whole = false
function reset(): void { const old = decoder; decoder = null; whole = false; turns = new Map(); try { old?.close() } catch { /* already closed */ } }
function draw(image: VideoFrame, turn: number): void {
  const w = image.displayWidth, h = image.displayHeight, side = turn === 6 || turn === 8
  const width = side ? h : w, height = side ? w : h
  if (picture.width !== width || picture.height !== height) { picture.width = width; picture.height = height }
  pen.setTransform(1, 0, 0, 1, width / 2, height / 2)
  pen.rotate(turn === 6 ? Math.PI / 2 : turn === 8 ? -Math.PI / 2 : turn === 3 ? Math.PI : 0)
  pen.drawImage(image, -w / 2, -h / 2)
  if (picture.hidden || !say.hidden) { picture.hidden = false; picture.classList.remove('old'); say.hidden = true }
}
function take({ kind, seq, turn, data }: MirrorPart): void {
  try {
    if (kind === 'config') {
      reset()
      const mine = decoder = new VideoDecoder({ output: (image) => { if (decoder === mine) draw(image, turns.get(image.timestamp) ?? 1); turns.delete(image.timestamp); image.close() }, error: () => { if (decoder === mine) { reset(); api.whole() } } })
      mine.configure({ codec: `avc1.${[...data.subarray(1, 4)].map((b) => b.toString(16).padStart(2, '0')).join('')}`, description: data, optimizeForLatency: true })
      return
    }
    if (!decoder || (!whole && kind !== 'key')) return
    whole = true
    turns.set(seq, turn)
    decoder.decode(new EncodedVideoChunk({ type: kind, timestamp: seq, data }))
  } catch { reset(); api.whole() }
}

api.onStart(({ texts, theme }) => {
  for (const [name, value] of Object.entries(theme)) document.documentElement.style.setProperty(name, value)
  const steps = () => el('ol', {}, ...texts.how.map((line) => el('li', {}, line)))
  picture.ariaLabel = texts.title; field.placeholder = texts.field; field.ariaLabel = texts.field; send.textContent = texts.send; ask.textContent = texts.ask; topText.textContent = texts.top
  api.onLive((on) => {
    reset()
    say.hidden = false
    if (!on && !picture.hidden) picture.classList.add('old')
    say.replaceChildren(el('h1', {}, on || picture.hidden ? texts.wait : texts.over), ...(on ? [] : [steps()]))
  })
  api.onPart(take)
})
api.ready()
