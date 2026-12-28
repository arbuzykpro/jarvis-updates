import { ACCENTS, ACCENT_NAMES, compare, PAUSE_NAMES, PAUSE_TEXT, PRACTICE, withCorrection, type AccentName, type Correction, type PauseName } from '../../shared/accent'
import type { Settings } from '../../shared/types'
import { el } from './dom'

interface Host {
  settings: () => Settings
  change: (patch: Partial<Settings>) => Promise<string | null>
  /** Records one sentence. Null when nothing was said. */
  record: () => Promise<ArrayBuffer | null>
  hear: (wav: ArrayBuffer) => Promise<{ text: string } | { error: string }>
  open: () => boolean
}

let count = 0
const line = (label: string, control: HTMLElement, hint: string) => { control.id = `accent-${++count}`; return el('div', { className: 'row' }, el('label', { htmlFor: control.id }, label), control, el('small', {}, hint)) }

/** Settings for people who speak with an accent: which one, a test, and words that are regularly misheard. */
export function accentSection(host: Host): HTMLElement {
  const names = ACCENT_NAMES.filter((a) => a !== 'none' && a !== 'other').toSorted((a, b) => ACCENTS[a].name.localeCompare(ACCENTS[b].name))
  const accent = el('select', { onchange: () => void pick() }, ...(['none', ...names, 'other'] as AccentName[]).map((a) => el('option', { value: a }, ACCENTS[a].name)))
  accent.value = host.settings().accent
  const picked = el('p', { role: 'status' })
  const pick = async () => {
    const chosen = accent.value as AccentName
    // Left to guess, a service often takes accented English for another language.
    const fix = chosen !== 'none' && host.settings().speechLanguage === 'auto'
    await host.change({ accent: chosen, ...(fix ? { speechLanguage: 'en' as const } : {}) })
    accent.closest('dialog')?.dispatchEvent(new Event('language'))
    picked.textContent = fix ? 'I also set the speech language to English, because Automatic often mistakes accented English for another language. Change it above if you mostly speak another one.' : ''
  }
  const pause = el('select', { onchange: () => void host.change({ pause: pause.value as PauseName }) }, ...PAUSE_NAMES.map((p) => el('option', { value: p }, PAUSE_TEXT[p])))
  pause.value = host.settings().pause

  // --- corrections ---
  const list = el('ul')
  const status = el('p', { role: 'status' })
  const heard = el('input', { type: 'text', maxLength: 80, placeholder: 'He hears', ariaLabel: 'What he hears' })
  const meant = el('input', { type: 'text', maxLength: 80, placeholder: 'I mean', ariaLabel: 'What you mean' })
  const show = () => {
    const { corrections } = host.settings()
    list.replaceChildren(...corrections.toReversed().map((c) => el('li', {}, el('span', {}, `“${c.heard}” means “${c.meant}”`), el('button', { type: 'button', onclick: () => void host.change({ corrections: host.settings().corrections.filter((x) => x.heard !== c.heard) }).then(show) }, 'Remove'))))
  }
  const add = async (c: Correction): Promise<boolean> => {
    const next = withCorrection(host.settings().corrections, c.heard, c.meant)
    if (!next) { status.textContent = 'Fill in both, with two different things.'; return false }
    const error = await host.change({ corrections: next })
    status.textContent = error ?? `From now on, “${c.heard}” means “${c.meant}”.`
    show()
    return !error
  }
  const say = el('button', { type: 'button', onclick: () => void fill() }, 'Say it')
  const form = el('form', { onsubmit: (e) => { e.preventDefault(); void add({ heard: heard.value, meant: meant.value }).then((ok) => { if (ok) heard.value = meant.value = '' }) } }, heard, meant, say, el('button', { type: 'submit' }, 'Add'))

  // --- recording, shared by the test and the button above ---
  let busy = false
  const listen = async (tell: (text: string) => void): Promise<string | null> => {
    if (busy) return null
    if (host.settings().muted) { tell('JARVIS is muted. Unmute him first, above.'); return null }
    busy = true
    try {
      tell('Listening. Speak now.')
      const wav = await host.record()
      if (!wav) { tell('I heard nothing. Check the microphone and try again.'); return null }
      tell('One moment…')
      const answer = await host.hear(wav)
      if ('error' in answer) { tell(answer.error); return null }
      if (!answer.text) { tell('No words were recognised. Try again, a little louder.'); return null }
      return answer.text
    } finally { busy = false }
  }
  const fill = async () => {
    const text = await listen((t) => { status.textContent = t })
    if (!text) return
    heard.value = text.replace(/[.!?]+$/, '').slice(0, 80)
    status.textContent = 'That is what he hears. Now write what you mean, and press Add.'
    meant.focus()
  }

  // --- the test ---
  const stage = el('div', { className: 'test' })
  const begin = el('button', { type: 'button', onclick: () => step(0, 0, 0) }, 'Test how well he understands me')
  const step = (i: number, right: number, of: number) => {
    if (i >= PRACTICE.length) {
      const part = of ? Math.round(100 * right / of) : 0
      stage.replaceChildren(el('b', {}, `He understood ${right} of ${of} words, ${part}%.`), el('p', {}, part >= 95 ? 'Excellent. You need nothing more.' : part >= 80 ? 'Good. The AI works out most of the rest from the context.' : 'That is not enough yet. Try another listening service: add a Groq, OpenAI or ElevenLabs key and choose it above. A headset also helps a lot.'), el('div', { className: 'buttons' }, el('button', { type: 'button', onclick: () => step(0, 0, 0) }, 'Test again'), el('button', { type: 'button', onclick: () => stage.replaceChildren(begin) }, 'Close')))
      return
    }
    const sentence = PRACTICE[i]!
    const note = el('p', { role: 'status' }, 'Press the button, then read the sentence aloud in your normal voice.')
    const found = el('div')
    const next = el('button', { type: 'button', onclick: () => step(i + 1, right, of) }, 'Skip')
    const go = el('button', { type: 'button', onclick: () => void read() }, 'Read it aloud')
    const read = async () => {
      const text = await listen((t) => { note.textContent = t })
      if (!text || !stage.isConnected || !host.open()) return
      const result = compare(sentence, text)
      note.textContent = `He heard: “${text}” That is ${result.right} of ${result.of} words.`
      found.replaceChildren(...result.wrong.slice(0, 4).map((c) => { const b = el('button', { type: 'button', onclick: () => void add(c).then((ok) => { if (ok) { b.disabled = true; b.textContent = 'Remembered' } }) }, `“${c.heard}” always means “${c.meant}”`); return b }))
      if (result.wrong.length) found.append(el('small', {}, 'Choose this only for words you never say yourself, or he will replace them when you do mean them.'))
      go.textContent = 'Read it again'
      next.textContent = i + 1 < PRACTICE.length ? 'Next' : 'Finish'
      next.onclick = () => step(i + 1, right + result.right, of + result.of)
    }
    stage.replaceChildren(el('small', {}, `Sentence ${i + 1} of ${PRACTICE.length}`), el('b', {}, sentence), note, found, el('div', { className: 'buttons' }, go, next))
  }
  stage.append(begin)
  show()

  return el('section', { id: 'set-accent' }, el('h2', {}, 'Accent'),
    line('My accent', accent, 'He then expects the mix-ups that are typical for it, and works out what you mean instead of taking every word literally.'), picked,
    line('When I pause', pause, 'How long he waits before he takes your sentence as finished. Choose more if he cuts you off while you look for a word.'),
    stage,
    el('div', { className: 'row' }, el('span', {}, 'Misheard words'), el('div', { className: 'words' }, list, form, status, el('small', {}, 'If he always gets a name or phrase wrong, tell him once. With “Say it” you can see what he hears.'))),
    el('p', {}, 'If “Hey Jarvis” does not react to you, teach him your own wake word above. He learns it from your voice, so the accent does not matter.'))
}
