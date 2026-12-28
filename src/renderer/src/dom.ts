type Child = Node | string
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
/** Bundled icon markup only, never text from outside. */
export function svg(markup: string): HTMLElement {
  const i = el('i')
  i.innerHTML = markup
  return i
}
/** A button that asks once more before it acts. */
export function twice(label: string, action: () => void, name = label): HTMLButtonElement {
  let timer = 0
  let sure = false
  const button = el('button', { type: 'button', className: 'quiet', ariaLabel: name, onclick: () => {
    if (sure) { clearTimeout(timer); action(); return }
    sure = true
    button.textContent = 'Sure?'
    timer = window.setTimeout(() => { sure = false; button.textContent = label }, 2500)
  } }, label)
  return button
}
