/** What JARVIS knows about himself. Both texts are the project's own files, so he is never behind them. */
import changelogFile from '../../CHANGELOG.md?raw'
import readmeFile from '../../README.md?raw'

export interface Release { version: string; date: string; changes: string[] }

export function readChangelog(text: string): Release[] {
  return text.replaceAll('\r', '').split(/^## /m).slice(1).flatMap((part) => {
    const [, version, date] = /^(\d+\.\d+\.\d+) \((\d{4}-\d\d-\d\d)\)/.exec(part) ?? []
    return version ? [{ version, date: date!, changes: [...part.matchAll(/^- (.+)$/gm)].map((m) => m[1]!) }] : []
  })
}

export const RELEASES = readChangelog(changelogFile)
export const VERSION = RELEASES[0]!.version

/** The guide in small pieces: a paragraph, a point or a row of a table, each with its heading. */
export function readGuide(text: string): { heading: string; text: string }[] {
  return text.replaceAll('\r', '').replace(/^```[\s\S]*?^```$/gm, '').split(/^#{2,3} /m).slice(1).flatMap((part) => {
    const [heading = '', ...lines] = part.split('\n')
    return lines.map((l) => l.trim()).filter((l) => l && !/^[|\s-]+$/.test(l))
      .map((l) => ({ heading, text: l.replace(/^[-*] |^\d+\. |^\| | \|$/g, '').replace(/ \| /g, ': ').replace(/\*\*|`/g, '') }))
  })
}
const GUIDE = readGuide(readmeFile)

const COMMON = new Set('a about an and any are at be by can could do does for from get has have he help his how i if in is it its jarvis let make me my of off on or our please show so tell that the there this to turn up use used using want was we what when where which who why will with work works you your yourself'.split(' '))
/** Words by their beginning, so that "reminders" also finds "reminder" and "pairing" finds "pair". */
const stems = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => /^(?:phone|mobile)s?$/.test(w) ? 'iphone' : w).map((w) => w.length > 3 ? w.replace(/(?:ing|ers?|ed|es|e|s)$/, '') : w))

/** The pieces that share the most words with the question. Rare words count more, those only in the title less. */
export function best<T>(items: T[], text: (item: T) => string, question: string, most: number, title: (item: T) => string = () => ''): T[] {
  const wanted = [...stems(question)]
  const inText = items.map((item) => stems(text(item)))
  const inTitle = items.map((item) => stems(title(item)))
  const words = inText.map((s, i) => new Set([...s, ...inTitle[i]!]))
  const worth = new Map(wanted.map((w) => [w, Math.log(1 + items.length / (1 + words.filter((s) => s.has(w)).length))]))
  return items.map((item, i) => ({ item, i, score: wanted.reduce((n, w) => n + worth.get(w)! * ((inText[i]!.has(w) ? 1 : 0) + (inTitle[i]!.has(w) ? 0.5 : 0)), 0) }))
    .filter((x) => x.score > 0).toSorted((a, b) => b.score - a.score || a.i - b.i).slice(0, most).map((x) => x.item)
}

/** The release a question names, such as "1.7" or "version 1.6.2". */
export function namedRelease(question: string): Release[] {
  const named = /\b(\d+\.\d+(?:\.\d+)?)\b/.exec(question)?.[1]
  return named ? RELEASES.filter((r) => r.version === named || r.version.startsWith(`${named}.`)) : []
}

export function lookUpSelf(question: string): { version: string; guide: string[]; changelog: Release[]; newest: string; oldest: string } {
  const named = namedRelease(question)
  const found = named.length ? named : [...new Set([...RELEASES.slice(0, 2), ...best(RELEASES, (r) => r.changes.join(' '), question, 2)])]
  const guide = best(GUIDE, (g) => g.text, question, 5, (g) => g.heading).map((g) => `${g.heading}: ${g.text}`)
  // The least fitting release goes first, so that the answer stays whole.
  while (found.length > 1 && JSON.stringify([guide, found]).length > 6500) found.pop()
  return {
    version: VERSION,
    guide,
    changelog: found.toSorted((a, b) => RELEASES.indexOf(a) - RELEASES.indexOf(b)),
    newest: RELEASES[0]!.version, oldest: RELEASES.at(-1)!.version
  }
}

/** The changes of a version as something to say. Empty when there is no such version. */
export function sayRelease(which = VERSION): string {
  const found = namedRelease(which)
  if (!found.length) return ''
  const changes = found.flatMap((r) => r.changes)
  return `${which === VERSION ? `This is version ${VERSION}. New in it` : `New in version ${which}`}: ${changes.slice(0, 5).join(' ')}${changes.length > 5 ? ' The rest is in Settings, under Updates.' : ''}`
}

/** A complete request for Claude, which does not know this conversation. */
export function claudeRequest(request: string, repository: string): string {
  return [
    `I want to change JARVIS, my desktop assistant (I use version ${VERSION}).${repository ? ` The code is in the GitHub repository ${repository}.` : ''}`,
    `What I want: ${request.trim()}`,
    'Before you change anything, get the newest version of the code and read README.md and CHANGELOG.md. When it works, run the tests, raise the version in package.json and add the change to CHANGELOG.md in plain words, because JARVIS reads that file himself. Ask me before you upload, publish or install anything.'
  ].join('\n\n')
}
