import { LOCALES, tr, type UiLanguage } from '../../shared/language'

/** What a text was in English, and what is shown for it now. */
interface Kept { from: string; to: string }
const texts = new WeakMap<Text, Kept>()
const attributes = new WeakMap<Element, Record<string, Kept>>()
const ATTRIBUTES = ['title', 'aria-label', 'placeholder']
let lang: UiLanguage = 'en'
let watching = false

export const locale = (): string => LOCALES[lang]
export const t = (text: string): string => tr(text, lang)

/** Words the user wrote, and what JARVIS said, stay exactly as they are. */
const own = (e: Element | null) => !!e?.closest('[translate="no"], script, style, #subtitles')

function text(node: Text): void {
  if (own(node.parentElement)) return
  const had = texts.get(node)
  const from = had && node.data === had.to ? had.from : node.data
  if (!had && lang === 'en') return
  const to = tr(from, lang)
  texts.set(node, { from, to })
  if (node.data !== to) node.data = to
}
function attribute(e: Element, name: string): void {
  const value = e.getAttribute(name)
  if (value === null || own(e)) return
  const all = attributes.get(e) ?? {}
  const had = all[name]
  if (!had && lang === 'en') return
  const from = had && value === had.to ? had.from : value
  const to = tr(from, lang)
  attributes.set(e, { ...all, [name]: { from, to } })
  if (value !== to) e.setAttribute(name, to)
}
function all(root: Node): void {
  if (root instanceof Text) { text(root); return }
  if (!(root instanceof Element) || own(root)) return
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let n: Node | null = root; n; n = walk.nextNode()) {
    if (n instanceof Text) text(n)
    else if (n instanceof Element) for (const a of ATTRIBUTES) attribute(n, a)
  }
}

/** Every text is written in English in the code, and put into the chosen language as soon as it appears. */
export function setLanguage(next: UiLanguage): void {
  const first = !watching
  if (next === lang) return
  lang = next
  document.documentElement.lang = next
  watching = true
  if (first) new MutationObserver((changes) => {
    if (lang === 'en') return
    for (const c of changes) {
      if (c.type === 'childList') c.addedNodes.forEach(all)
      else if (c.type === 'characterData') text(c.target as Text)
      else attribute(c.target as Element, c.attributeName!)
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES })
  all(document.body)
}
