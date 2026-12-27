export interface Star { id: string; text: string; kind: 'memory' | 'note' }

const COMMON = new Set('about after again also always been before being both could does doing don\'t each every from have having here into just like likes make many more most much need only other over really same should some such than that that\'s their them then there these they thing things this those through very want wants what when where which while will with would your user prefers'.split(' '))
export const keywords = (text: string): Set<string> => new Set((text.toLowerCase().match(/[\p{L}\p{N}']{4,}/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.length > 4 ? w.replace(/(?<!s)s$/, '') : w))

/** Joins entries that share words. Words that turn up almost everywhere join nothing. */
export function connect(items: { text: string }[]): [number, number][] {
  const words = items.map((i) => keywords(i.text))
  const users = new Map<string, number[]>()
  words.forEach((set, i) => { for (const w of set) users.set(w, [...(users.get(w) ?? []), i]) })
  const most = Math.max(4, items.length / 3)
  const pairs = new Map<string, [number, number]>()
  for (const list of users.values()) {
    if (list.length < 2 || list.length > most) continue
    list.slice(1).forEach((b, n) => { const a = list[n]!; pairs.set(`${a},${b}`, [a, b]) })
  }
  return [...pairs.values()]
}
