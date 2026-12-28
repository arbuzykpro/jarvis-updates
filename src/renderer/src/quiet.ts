import { lengthText, MAX_QUIET, minutesUntil, QUIET_CHOICES } from '../../shared/quiet'
import { el } from './dom'

/** Asks how long he should be quiet. */
export function askQuiet(start: (minutes: number) => void): void {
  document.getElementById('ask-quiet')?.remove()
  const box = el('dialog', { id: 'ask-quiet', ariaLabel: 'Quiet mode' })
  const status = el('p', { role: 'status' })
  const go = (minutes: number | null) => {
    if (!minutes || minutes < 1 || minutes > MAX_QUIET) { status.textContent = 'Choose between 1 minute and 12 hours.'; return }
    box.close()
    start(minutes)
  }
  const minutes = el('input', { type: 'number', min: '1', max: String(MAX_QUIET), placeholder: 'Minutes', ariaLabel: 'Minutes' })
  const until = el('input', { type: 'time', ariaLabel: 'Until' })
  minutes.oninput = () => { until.value = '' }
  until.oninput = () => { minutes.value = '' }
  const form = el('form', { onsubmit: (event) => { event.preventDefault(); go(until.value ? minutesUntil(until.value, Date.now()) : Math.round(Number(minutes.value))) } },
    el('label', {}, 'Minutes', minutes), el('label', {}, 'or until', until), el('button', { type: 'submit' }, 'Start'))
  box.append(el('header', {}, el('h1', {}, 'Quiet mode'), el('button', { type: 'button', onclick: () => box.close() }, 'Cancel')),
    el('section', {}, el('p', {}, 'No voice, no sounds and no pop-ups. When the time is over, I tell you what you missed.'),
      el('div', { className: 'lengths' }, ...QUIET_CHOICES.map((m) => el('button', { type: 'button', onclick: () => go(m) }, lengthText(m)))), form, status))
  box.addEventListener('close', () => box.remove())
  document.body.append(box)
  box.showModal()
}
