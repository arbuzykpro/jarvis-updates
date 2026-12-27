const WORDS: [RegExp, string][] = [
  [/(\d(?:[\d.]*\d)?)\s*(?:%|percent)\s+of\s+/g, '$1/100*'], [/\bplus\b/g, '+'], [/\b(?:minus|less)\b/g, '-'], [/\b(?:times|multiplied by)\b|[×x](?=\s*[\d(.-])/g, '*'],
  [/\b(?:divided by|over)\b|÷/g, '/'], [/\bsquared\b/g, '^2'], [/\bcubed\b/g, '^3'], [/\b(?:to the power of)\b|\*\*/g, '^'], [/\b(?:the )?square root of\b|√/g, 'r'], [/−/g, '-']
]

/** Works out a sum in numbers and simple words. Returns null for anything else. No code is ever run. */
export function calculate(text: string): number | null {
  let s = text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1')
  for (const [from, to] of WORDS) s = s.replace(from, to)
  s = s.replace(/\s+/g, '')
  if (!s || s.length > 200 || !/^[\d.+\-*/^()r%]+$/.test(s)) return null
  let i = 0
  const eat = (c: string) => s[i] === c && ++i > 0
  const sum = (): number => { let v = product(); for (;;) { if (eat('+')) v += product(); else if (eat('-')) v -= product(); else return v } }
  const product = (): number => { let v = sign(); for (;;) { if (eat('*')) v *= sign(); else if (eat('/')) v /= sign(); else return v } }
  const sign = (): number => eat('-') ? -sign() : eat('+') ? sign() : power()
  const power = (): number => { const v = atom(); return eat('^') ? v ** sign() : v }
  const atom = (): number => {
    if (eat('r')) return Math.sqrt(atom())
    let v: number
    if (eat('(')) { v = sum(); if (!eat(')')) throw new Error('bracket') }
    else {
      const number = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i))?.[0]
      if (!number) throw new Error('number')
      i += number.length
      v = Number(number)
    }
    return eat('%') ? v / 100 : v
  }
  try {
    const value = sum()
    return i === s.length && Number.isFinite(value) ? Number(value.toPrecision(12)) : null
  } catch { return null }
}
