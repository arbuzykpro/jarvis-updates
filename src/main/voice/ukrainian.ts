// How Ukrainian text is written out in letters, because the Ukrainian voice knows no digits and no Latin letters.
const ONES = ['', 'один', 'два', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять", 'десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', "п'ятнадцять", 'шістнадцять', 'сімнадцять', 'вісімнадцять', "дев'ятнадцять"]
const TENS = ['', '', 'двадцять', 'тридцять', 'сорок', "п'ятдесят", 'шістдесят', 'сімдесят', 'вісімдесят', "дев'яносто"]
const HUNDREDS = ['', 'сто', 'двісті', 'триста', 'чотириста', "п'ятсот", 'шістсот', 'сімсот', 'вісімсот', "дев'ятсот"]
const HOURS = ['нуль', 'перша', 'друга', 'третя', 'четверта', "п'ята", 'шоста', 'сьома', 'восьма', "дев'ята", 'десята', 'одинадцята', 'дванадцята', 'тринадцята', 'чотирнадцята', "п'ятнадцята", 'шістнадцята', 'сімнадцята', 'вісімнадцята', "дев'ятнадцята", 'двадцята', 'двадцять перша', 'двадцять друга', 'двадцять третя']
type Gender = 'm' | 'f' | 'n'

/** The form of a word after a number: 1 година, 2 години, 5 годин. */
const form = (n: number, [one, few, many]: readonly [string, string, string]) => n % 100 > 10 && n % 100 < 20 ? many : n % 10 === 1 ? one : n % 10 > 1 && n % 10 < 5 ? few : many

function below(n: number, gender: Gender): string[] {
  const rest = n % 100, last = rest < 20 ? rest : rest % 10
  const one = last === 1 ? { m: 'один', f: 'одна', n: 'одне' }[gender] : last === 2 && gender === 'f' ? 'дві' : ONES[last]!
  return [HUNDREDS[Math.floor(n / 100)]!, rest < 20 ? '' : TENS[Math.floor(rest / 10)]!, one].filter(Boolean)
}
export function number(n: number, gender: Gender = 'm'): string {
  if (n === 0) return 'нуль'
  if (n >= 1e12) return String(n).split('').map((d) => number(Number(d))).join(' ')
  const out: string[] = []
  for (const [size, g, words] of [[1e9, 'm', ['мільярд', 'мільярди', 'мільярдів']], [1e6, 'm', ['мільйон', 'мільйони', 'мільйонів']], [1e3, 'f', ['тисяча', 'тисячі', 'тисяч']]] as const) {
    const part = Math.floor(n / size) % 1000
    if (part) out.push(...(part === 1 ? [] : below(part, g)), form(part, words))
  }
  return [...out, ...below(n % 1000, gender)].join(' ')
}
/** Which form of one and two the next word asks for. */
const genderOf = (word: string): Gender =>
  /^(?:годин|хвилин|секунд|гривн|справ|задач|поді[яїй]|нотат|програм|сторін|вкладк|пісн|пісен|звич|людин|тисяч|відповід|помилк|верс|зір|зірк|гр[аи]|кімнат|ноч|ніч)/.test(word) ? 'f'
    : /^(?:нагадуванн|завданн|повідомленн|питанн|оновленн|місц|міст|відео|фото|слов|правил|посиланн|зображенн)/.test(word) ? 'n' : 'm'

/** Names he says often. Others are written out letter by letter. */
const NAMES: Record<string, string> = {
  jarvis: 'джарвіс', google: 'гугл', chrome: 'хром', youtube: 'ютуб', steam: 'стім', discord: 'діскорд', spotify: 'спотіфай', windows: 'віндовс', iphone: 'айфон', minecraft: 'майнкрафт', gmail: 'джімейл', telegram: 'телеграм',
  whatsapp: 'вотсап', instagram: 'інстаграм', tiktok: 'тікток', netflix: 'нетфлікс', github: 'гітхаб', groq: 'грок', gemini: 'джеміні', claude: 'клод', openai: 'оупен ей ай', apple: 'епл', microsoft: 'майкрософт', edge: 'едж', word: 'ворд', excel: 'ексель', firefox: 'файрфокс', roblox: 'роблокс', fortnite: 'фортнайт', tailscale: 'тейлскейл', wifi: 'вайфай', html: 'ейч ті ем ел', pc: 'пі сі', usb: 'ю ес бі', cpu: 'сі пі ю', gpu: 'джі пі ю', pdf: 'пі ді еф', ai: 'ей ай', ok: 'окей', sir: 'сер'
}
const PAIRS: [RegExp, string][] = [[/sch/g, 'ш'], [/tch/g, 'ч'], [/sh/g, 'ш'], [/ch/g, 'ч'], [/th/g, 'т'], [/ph/g, 'ф'], [/ck/g, 'к'], [/ee|ea/g, 'і'], [/oo/g, 'у'], [/qu/g, 'кв'], [/ya/g, 'я'], [/yu/g, 'ю'], [/c(?=[eiy])/g, 'с'], [/(?<=[a-zа-яіїєґ]{2})e\b/g, '']]
const LETTERS: Record<string, string> = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'ґ', h: 'г', i: 'і', j: 'дж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'кс', y: 'і', z: 'з' }
function latin(word: string): string {
  const w = word.toLowerCase(), known = NAMES[w]
  if (known) return known
  let s = w.normalize('NFD').replace(/\p{M}/gu, '')
  for (const [from, to] of PAIRS) s = s.replace(from, to)
  return s.replace(/[a-z]/g, (c) => LETTERS[c]!)
}

const UNITS: [RegExp, [string, string, string], Gender][] = [
  [/^%/, ['відсоток', 'відсотки', 'відсотків'], 'm'], [/^°(?:\s?[CС](?![\p{L}]))?/u, ['градус', 'градуси', 'градусів'], 'm'], [/^(?:ГБ|GB)(?!\p{L})/u, ['гігабайт', 'гігабайти', 'гігабайтів'], 'm'], [/^(?:МБ|MB)(?!\p{L})/u, ['мегабайт', 'мегабайти', 'мегабайтів'], 'm'],
  [/^км\/год/, ['кілометр на годину', 'кілометри на годину', 'кілометрів на годину'], 'm'], [/^м\/с/, ['метр на секунду', 'метри на секунду', 'метрів на секунду'], 'm'], [/^км(?!\p{L})/u, ['кілометр', 'кілометри', 'кілометрів'], 'm'], [/^хв(?!\p{L})\.?/u, ['хвилина', 'хвилини', 'хвилин'], 'f'], [/^год(?!\p{L})\.?/u, ['година', 'години', 'годин'], 'f'], [/^грн(?!\p{L})\.?/u, ['гривня', 'гривні', 'гривень'], 'f'], [/^₴/, ['гривня', 'гривні', 'гривень'], 'f'], [/^\$/, ['долар', 'долари', 'доларів'], 'm'], [/^€/, ['євро', 'євро', 'євро'], 'm']
]
const digits = (s: string) => s.replace(/^0+(?=\d)/, (z) => z.replaceAll('0', 'нуль ')).replace(/\d+/, (d) => number(Number(d)))

export function writtenUkrainian(text: string): string {
  let s = text.replace(/[’‘ʼ`´]/g, "'").replace(/[“”„«»"()[\]]/g, ' ').replace(/[\u00a0\u202f]/g, ' ').replace(/(?<=\d) (?=\d{3}(?!\d))/g, '').replace(/([$€₴])\s?(\d+(?:[.,]\d+)?)/g, '$2$1')
  s = s.replace(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g, (_m, h: string, m: string) => `${HOURS[Number(h)]!}${m === '00' ? ' нуль нуль' : ` ${m[0] === '0' ? 'нуль ' : ''}${number(Number(m), 'f')}`}`)
  s = s.replace(/(?<=\d)\s?[-–]\s?(?=\d)/g, ' — ').replace(/(?<![\p{L}\d])[-−](?=\d)/gu, 'мінус ')
  s = s.replace(/(\d+)(?:[.,](\d+))?/g, (_m, whole: string, part: string | undefined, at: number, all: string) => {
    const after = all.slice(at + _m.length), space = /^\s?/.exec(after)![0].length, next = after.slice(space)
    const unit = UNITS.find(([r]) => r.test(next))
    if (part) return `${digits(whole)} кома ${digits(part)}${unit ? ' ' : ''}`
    return whole[0] === '0' && whole.length > 1 ? digits(whole) : number(Number(whole), unit ? unit[2] : genderOf(next.toLowerCase())) + (unit ? '\u0001' + whole + '\u0002' : '')
  })
  // The unit follows its number in the right form. After a decimal number it stands in the form for one part.
  s = s.replace(/\u0001(\d+)\u0002\s?(\S.*)/g, function again(_m, n: string, rest: string): string { const u = UNITS.find(([r]) => r.test(rest))!; return ' ' + form(Number(n), u[1]) + rest.replace(u[0], '').replace(/\u0001(\d+)\u0002\s?(\S.*)/g, again) })
  for (const [r, words, g] of UNITS) s = s.replace(new RegExp('(?<= )' + r.source.slice(1), r.flags + 'g'), g === 'm' ? words[1].replace(/^(\S+)и(?= |$)/, '$1а') : words[1])
  return s.replace(/[A-Za-zÀ-ž]+(?:-[Ff]i\b)?/g, (w) => latin(w.replace('-', ''))).replace(/&/g, ' і ').replace(/\+/g, ' плюс ').replace(/=/g, ' дорівнює ').replace(/№\s?/g, 'номер ')
    .toLowerCase().replace(/ы/g, 'и').replace(/э/g, 'е').replace(/ё/g, 'йо').replace(/ъ/g, '')
    .replace(/…/g, '.').replace(/–/g, '—').replace(/[^\p{Script=Cyrillic}\p{M} !',\-.:;?—\n]/gu, ' ').replace(/\s+/g, ' ').replace(/ ([,.!?;:])/g, '$1').trim()
}

/** What the model takes at once: sentences, and long ones cut at a comma or a word. */
export function pieces(text: string, max = 260): string[] {
  const out: string[] = []
  for (let s of text.split(/(?<=[.!?])\s+/)) {
    while (s.length > max) { const cut = Math.max(s.lastIndexOf(', ', max) + 1, 0) || s.lastIndexOf(' ', max); const to = cut > 20 ? cut : max; out.push(s.slice(0, to).trim()); s = s.slice(to).trim() }
    if (/\p{L}/u.test(s)) out.push(s)
  }
  return out
}
const SOUNDS = [..."_^$ !',-.:;?абвгґдеєжзиіїйклмнопрстуфхцчшщьюя\u0301\u0306\u0308—"]
/** The numbers the model takes: every letter, with a gap after each. */
export const letters = (text: string): number[] => [1, 0, ...[...text.normalize('NFD')].flatMap((c) => { const i = SOUNDS.indexOf(c); return i > 2 ? [i, 0] : [] }), 2]
