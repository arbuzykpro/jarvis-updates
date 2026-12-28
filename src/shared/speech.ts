import type { UiLanguage } from './language'

type Rule = [RegExp, string | ((m: string[]) => string)]
interface Words { numbers: Record<string, number>; units: [RegExp, string][]; half: RegExp; rules: Rule[]; yes: RegExp; no: RegExp; when: RegExp; join: RegExp }

/** How the plain commands sound in each language, and what they are in English, where they are understood. */
const D = '(.{1,40}?)'
const r = (source: string) => new RegExp(`^(?:${source})$`, 'iu')
const LANGS: Record<Exclude<UiLanguage, 'en'>, Words> = {
  uk: {
    numbers: { 'одну': 1, 'один': 1, 'одна': 1, 'дві': 2, 'два': 2, 'три': 3, 'чотири': 4, "п'ять": 5, 'шість': 6, 'сім': 7, 'вісім': 8, "дев'ять": 9, 'десять': 10, "п'ятнадцять": 15, 'двадцять': 20, 'тридцять': 30, 'сорок': 40, "п'ятдесят": 50 },
    units: [[/^годин[уиа]?$/, 'hours'], [/^хвилин[уиа]?$|^хв$/, 'minutes'], [/^секунд[уиа]?$/, 'seconds']], half: /^пів ?години$|^півгодини$/,
    yes: r('так|да|добре|звісно|давай|підтверджую|ага'), no: r('ні|не треба|скасуй|не потрібно'),
    when: /^коли я (?:кажу|скажу)[, ]+(?:["“«]([^"”»]{2,60})["”»]|([^,:]{2,60}?))[,:] ?(.{3,300})$/iu, join: / (?:і|й|та) /iu,
    rules: [
      [r('(?:покажи|дивися на|дивись на|стеж за) (?:мені )?(?:мій |мої[мй] )?екран(?:ом)?(?: наживо)?'), 'show me my screen'], [r('що (?:зараз )?на (?:моєму )?екрані'), "what's on my screen"], [r('(?:перестань|досить|припини) (?:дивитися|стежити)(?: на (?:мій )?екран)?'), 'stop watching'],
      [r('(?:котра|яка) (?:зараз )?година|скільки (?:зараз )?часу|котра зараз година'), 'what time is it'],
      [r('яке сьогодні число|який сьогодні день|яка сьогодні дата'), 'what is the date'],
      [r(`(?:постав|встанови|запусти|увімкни|заведи)(?:те)? таймер на ${D}|таймер на ${D}`), ([, a, b]) => `set a timer for {d:${a ?? b}}`],
      [r('(?:скасуй|зупини|вимкни)(?:те)? таймер'), 'cancel my timer'],
      [r(`нагадай(?:те)?(?: мені)? через ((?:пів ?години|\\S+ \\S+?|годину|хвилину))[, ]+(.{1,280})`), ([, a, t]) => `remind me in {d:${a}} to ${t}`],
      [r('нагадай(?:те)?(?: мені)? (?:(завтра|сьогодні|щодня|у будні) )?(?:о|об|в|на) (\\d{1,2}(?:[:.]\\d{2})?)(?: (?:годині|годину))?[, ]+(.{1,280})'), ([, day, at, t]) => `remind me ${day ? `{day:${day}} ` : ''}at {t:${at}} to ${t}`],
      [r('які (?:в мене|у мене|мої) нагадування|мої нагадування|покажи нагадування'), 'what are my reminders'],
      [r('(?:відклади|нагадай пізніше|пізніше)'), 'snooze'],
      [r("(?:додай|запиши)(?:те)? (?:до (?:моїх )?(?:завдань|справ|списку справ)|завдання|справу):? (.{1,280})"), ([, t]) => `add a task: ${t}`],
      [r("(?:додай|запиши)(?:те)? (.{1,280}?) (?:до|в|у) (?:моїх |мої |список )?(?:завдань|справ|завдання|справи)"), ([, t]) => `add a task: ${t}`],
      [r('(?:які|покажи|прочитай)(?: в мене| у мене)? (?:мої )?(?:завдання|справи)|мої (?:завдання|справи)|що мені (?:треба )?(?:зробити|робити)'), 'what are my tasks'],
      [r('(?:запиши|зроби|додай)(?:те)? нотатку:? (.{1,2000})|нотатка:? (.{1,2000})'), ([, a, b]) => `take a note: ${a ?? b}`],
      [r("запам'ятай(?:те)?,? що (.{2,290})"), ([, t]) => `remember that ${t}`],
      [r('(?:відкрий|запусти|увімкни)(?:те)? (?:програму |сайт |гру )?(.{2,60})'), ([, t]) => `open ${t}`],
      [r('(?:закрий|заверши)(?:те)? (?:програму |гру )?(.{2,60})'), ([, t]) => `close ${t}`],
      [r('(?:яка|скажи|розкажи)(?: зараз| сьогодні)?(?: про)? погод[ауи](?: сьогодні| зараз)?|погода'), 'what is the weather'],
      [r('(?:чи )?(?:буде|піде)(?: завтра)? дощ(?: завтра)?|завтра буде дощ'), ([m]) => `will it rain ${/завтра/i.test(m!) ? 'tomorrow' : 'today'}`],
      [r('(?:постав|зроби|встанови)(?:те)? гучність (?:на )?(\\d{1,3})(?: ?%| відсотк\\p{L}+)?|гучність (?:на )?(\\d{1,3})(?: ?%)?'), ([, a, b]) => `set the volume to ${a ?? b}`],
      [r('(?:зроби )?(?:голосніше|гучніше)|додай гучності'), 'volume up'], [r('(?:зроби )?тихіше'), 'volume down'],
      [r('вимкни звук'), 'mute the volume'], [r('увімкни звук'), 'unmute the volume'],
      [r('(?:постав|зупини)(?:те)? (?:музику|відео|пісню)(?: на паузу)?|пауза'), 'pause the music'], [r('(?:продовж|увімкни|грай) музику'), 'play the music'],
      [r('наступна (?:пісня|композиція)'), 'next song'], [r('попередня (?:пісня|композиція)'), 'previous song'],
      [r('згорни (?:все|всі вікна|усе|усі вікна)'), 'minimise everything'], [r('(?:поверни|розгорни) (?:все|вікна|усі вікна|усе)'), 'bring back my windows'],
      [r('(?:увімкни )?тихий режим|не турбуй(?:те)?(?: мене)?'), 'quiet mode'],
      [r(`(?:увімкни )?тихий режим на ${D}|не турбуй(?:те)?(?: мене)? ${D}|(?:у|в) мене урок(?: на)? ${D}|помовчи ${D}`), ([, a, b, c, d]) => `quiet mode for {d:${(a ?? b ?? c ?? d)!}}`],
      [r('(?:увімкни )?тихий режим до (\\d{1,2}[:.]\\d{2})'), ([, t]) => `quiet mode until {t:${t}}`],
      [r('(?:вимкни|заверши) тихий режим|можеш говорити'), 'end quiet mode'],
      [r(`(?:почни|увімкни) фокус(?: на ${D})?|фокус на ${D}`), ([, a, b]) => a ?? b ? `start focus for {d:${a ?? b}}` : 'start focus'],
      [r('(?:заверши|вимкни|зупини) фокус'), 'stop focus'],
      [r('огляд дня|який у мене день|брифінг'), 'brief me'], [r('вечірній підсумок|підсумок дня'), 'evening review'],
      [r('(?:які )?новини|що нового у світі'), "what's the news"], [r('скільки (?:лишилося )?(?:заряду|батареї)|заряд батареї'), 'battery'],
      [r("чому (?:мій )?(?:комп'ютер|ноутбук) (?:такий )?повільний|що (?:займає|їсть) (?:всю )?пам'ять"), 'what is using my memory'],
      [r('мої команди|які в мене команди'), 'what are my shortcuts'], [r('покажи буфер обміну|що я копіював'), 'show my clipboard'],
      [r('що ти (?:вмієш|можеш)|допомога'), 'what can you do'], [r('стоп|припини|досить'), 'stop']
    ]
  },
  de: {
    numbers: { ein: 1, eine: 1, einer: 1, einen: 1, zwei: 2, drei: 3, vier: 4, 'fünf': 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, 'fünfzehn': 15, zwanzig: 20, 'dreißig': 30, vierzig: 40, 'fünfzig': 50 },
    units: [[/^stunden?$/, 'hours'], [/^minuten?$|^min$/, 'minutes'], [/^sekunden?$/, 'seconds']], half: /^(?:eine )?halbe stunde$/,
    yes: r('ja|ja bitte|okay|sicher|mach das|gern|bestätigt'), no: r('nein|nein danke|abbrechen|lass es'),
    when: /^wenn ich (?:["“„]([^"”“]{2,60})["”“]|([^,:]{2,60}?)) sage[,:]? ?(.{3,300})$/iu, join: / und /iu,
    rules: [
      [r('wie spät ist es(?: jetzt)?|wie viel uhr ist es'), 'what time is it'], [r('welcher tag ist heute|welches datum (?:haben wir|ist heute)'), 'what is the date'],
      [r(`(?:stelle?|setze?|starte) (?:einen )?timer (?:auf|für|von) ${D}|timer (?:auf|für) ${D}`), ([, a, b]) => `set a timer for {d:${a ?? b}}`],
      [r('(?:zeige? mir|schau auf|beobachte) (?:meinen|den) bildschirm(?: live)?'), 'show me my screen'], [r('was ist auf (?:meinem|dem) bildschirm'), "what's on my screen"], [r('(?:hör auf zu(?:zu)?schauen|schau nicht mehr zu)'), 'stop watching'],
      [r('(?:stoppe?|lösche?|beende) (?:den |meinen )?timer'), 'cancel my timer'],
      [r('erinnere? mich in ((?:einer halben stunde|\\S+ \\S+)) (?:an |daran,? )?(.{1,280})'), ([, a, t]) => `remind me in {d:${a!.replace(/einer halben/i, 'eine halbe')}} to ${t}`],
      [r('erinnere? mich (?:(heute|morgen|täglich|jeden tag|werktags) )?um (\\d{1,2}(?:[:.]\\d{2})?)(?: uhr)? (?:an |daran,? )?(.{1,280})'), ([, day, at, t]) => `remind me ${day ? `{day:${day}} ` : ''}at {t:${at}} to ${t}`],
      [r('(?:was sind |zeig(?:e)? )?meine erinnerungen'), 'what are my reminders'], [r('später erinnern|schlummern'), 'snooze'],
      [r('füge? (.{1,280}?) (?:zu|zur) (?:meinen |meiner )?(?:aufgaben(?:liste)?|to-?do-?liste) hinzu'), ([, t]) => `add a task: ${t}`], [r('neue aufgabe:? (.{1,280})'), ([, t]) => `add a task: ${t}`],
      [r('(?:was sind |zeig(?:e)? )?meine aufgaben|was (?:muss|soll) ich (?:heute )?(?:noch )?(?:tun|machen)'), 'what are my tasks'],
      [r('(?:notiere?|notiz):? (.{1,2000})'), ([, t]) => `take a note: ${t}`], [r('merke? dir,? dass (.{2,290})'), ([, t]) => `remember that ${t}`],
      [r('(?:öffne|starte) (?:das programm |die website )?(.{2,60})'), ([, t]) => `open ${t}`], [r('(?:schließe?|beende) (?:das programm )?(.{2,60})'), ([, t]) => `close ${t}`],
      [r('wie (?:ist|wird) das wetter(?: heute)?|wetter'), 'what is the weather'], [r('(?:regnet es|wird es)(?: (morgen|heute))?(?: regnen)?'), ([, d]) => `will it rain ${/morgen/i.test(d ?? '') ? 'tomorrow' : 'today'}`],
      [r('(?:stelle?|setze?|mach) (?:die )?lautstärke auf (\\d{1,3})(?: ?%| prozent)?|lautstärke (?:auf )?(\\d{1,3})(?: ?%| prozent)?'), ([, a, b]) => `set the volume to ${a ?? b}`],
      [r('(?:mach )?lauter'), 'volume up'], [r('(?:mach )?leiser'), 'volume down'], [r('(?:schalte )?(?:den )?ton aus'), 'mute the volume'], [r('(?:schalte )?(?:den )?ton (?:an|ein)'), 'unmute the volume'],
      [r('(?:pausiere?|stoppe?) (?:die )?musik|pause'), 'pause the music'], [r('(?:spiele?|starte) (?:die )?musik(?: ab| weiter)?'), 'play the music'], [r('nächste[sr]? (?:lied|song)'), 'next song'], [r('(?:vorheriges|letztes) (?:lied|song)'), 'previous song'],
      [r('(?:minimiere alles|alles minimieren|minimiere alle fenster)'), 'minimise everything'], [r('(?:hole? )?(?:alle |die )?fenster (?:zurück|wiederherstellen)'), 'bring back my windows'],
      [r('ruhemodus(?: an)?|nicht stören'), 'quiet mode'], [r(`ruhemodus (?:für|auf) ${D}|sei ${D} still|ich habe ${D} unterricht`), ([, a, b, c]) => `quiet mode for {d:${(a ?? b ?? c)!}}`], [r('ruhemodus bis (\\d{1,2}[:.]\\d{2})(?: uhr)?'), ([, t]) => `quiet mode until {t:${t}}`],
      [r('(?:beende den )?ruhemodus (?:aus|beenden)|beende den ruhemodus|du kannst wieder sprechen'), 'end quiet mode'],
      [r(`(?:starte )?fokus(?: für ${D})?`), ([, a]) => a ? `start focus for {d:${a}}` : 'start focus'], [r('(?:beende (?:den )?fokus|fokus beenden)'), 'stop focus'],
      [r('(?:gib mir einen )?überblick|briefing'), 'brief me'], [r('abendrückblick|tagesrückblick'), 'evening review'], [r('was gibt es neues|nachrichten'), "what's the news"], [r('(?:wie voll ist der )?akku(?:stand)?'), 'battery'],
      [r('warum ist (?:mein|der) (?:computer|laptop|pc) so langsam|was (?:braucht|frisst) (?:den |meinen )?speicher'), 'what is using my memory'], [r('(?:was sind )?meine kurzbefehle'), 'what are my shortcuts'], [r('zeig(?:e)? (?:die )?zwischenablage|was habe ich kopiert'), 'show my clipboard'],
      [r('was kannst du(?: alles)?|hilfe'), 'what can you do'], [r('stopp|halt|aufhören'), 'stop']
    ]
  },
  es: {
    numbers: { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50 },
    units: [[/^horas?$/, 'hours'], [/^minutos?$|^min$/, 'minutes'], [/^segundos?$/, 'seconds']], half: /^media hora$/,
    yes: r('sí|si|sí por favor|vale|claro|adelante|hazlo|confirmo'), no: r('no|no gracias|cancela|déjalo'),
    when: /^cuando (?:yo )?diga (?:["“«]([^"”»]{2,60})["”»]|([^,:]{2,60}?))[,:] ?(.{3,300})$/iu, join: / y /iu,
    rules: [
      [r('(?:muéstrame|enséñame|mira|vigila) (?:mi|la) pantalla(?: en directo)?'), 'show me my screen'], [r('qué hay en (?:mi|la) pantalla'), "what's on my screen"], [r('deja de (?:mirar|vigilar)(?: (?:mi|la) pantalla)?'), 'stop watching'],
      [r('qué hora es|dime la hora'), 'what time is it'], [r('qué (?:día|fecha) es(?: hoy)?'), 'what is the date'],
      [r(`(?:pon|inicia|programa)(?:me)? (?:un )?temporizador (?:de|para|a) ${D}|temporizador (?:de|para) ${D}`), ([, a, b]) => `set a timer for {d:${a ?? b}}`],
      [r('(?:cancela|para|quita) (?:el |mi )?temporizador'), 'cancel my timer'],
      [r('recuérdame (?:en|dentro de) ((?:media hora|\\S+ \\S+)) (?:que )?(.{1,280})'), ([, a, t]) => `remind me in {d:${a}} to ${t}`],
      [r('recuérdame (?:(hoy|mañana|cada día|todos los días|entre semana) )?a las? (\\d{1,2}(?:[:.]\\d{2})?) (?:que )?(.{1,280})'), ([, day, at, t]) => `remind me ${day ? `{day:${day}} ` : ''}at {t:${at}} to ${t}`],
      [r('(?:cuáles son |dime |muestra )?mis recordatorios'), 'what are my reminders'], [r('posponer?|más tarde'), 'snooze'],
      [r('(?:añade|agrega|pon) (.{1,280}?) (?:a|en) (?:mis tareas|mi lista(?: de tareas)?|la lista)'), ([, t]) => `add a task: ${t}`], [r('nueva tarea:? (.{1,280})'), ([, t]) => `add a task: ${t}`],
      [r('(?:cuáles son |dime |muestra )?mis tareas|qué tengo que hacer(?: hoy)?'), 'what are my tasks'],
      [r('(?:anota|toma nota|nota):? (.{1,2000})'), ([, t]) => `take a note: ${t}`], [r('recuerda que (.{2,290})'), ([, t]) => `remember that ${t}`],
      [r('(?:abre|inicia) (?:el programa |la web )?(.{2,60})'), ([, t]) => `open ${t}`], [r('cierra (?:el programa )?(.{2,60})'), ([, t]) => `close ${t}`],
      [r('qué tiempo hace(?: hoy)?|cómo está el tiempo|el tiempo'), 'what is the weather'], [r('(?:va a llover|lloverá)(?: (hoy|mañana))?'), ([, d]) => `will it rain ${/mañana/i.test(d ?? '') ? 'tomorrow' : 'today'}`],
      [r('(?:pon|sube|baja|ajusta) el volumen al? (\\d{1,3})(?: ?%| por ciento)?|volumen al? (\\d{1,3})(?: ?%)?'), ([, a, b]) => `set the volume to ${a ?? b}`],
      [r('más alto|sube el volumen'), 'volume up'], [r('más bajo|baja el volumen'), 'volume down'], [r('(?:quita|apaga) el sonido'), 'mute the volume'], [r('(?:activa|enciende) el sonido'), 'unmute the volume'],
      [r('(?:pausa|para) la música|pausa'), 'pause the music'], [r('(?:reproduce|sigue con|pon) (?:la )?música'), 'play the music'], [r('siguiente canción'), 'next song'], [r('canción anterior'), 'previous song'],
      [r('minimiza (?:todo|todas las ventanas)'), 'minimise everything'], [r('restaura (?:todo|las ventanas)'), 'bring back my windows'],
      [r('modo (?:silencio|silencioso)|no me molestes'), 'quiet mode'], [r(`modo (?:silencio|silencioso) (?:durante|de|por) ${D}|no me molestes (?:durante|en) ${D}|tengo clase (?:durante|de) ${D}|cállate ${D}`), ([, a, b, c, d]) => `quiet mode for {d:${(a ?? b ?? c ?? d)!}}`], [r('modo silencio hasta las? (\\d{1,2}[:.]\\d{2})'), ([, t]) => `quiet mode until {t:${t}}`],
      [r('(?:termina|quita|desactiva) (?:el )?(?:modo )?silencio|ya puedes hablar'), 'end quiet mode'],
      [r(`(?:inicia|empieza) (?:el )?enfoque(?: (?:durante|de) ${D})?`), ([, a]) => a ? `start focus for {d:${a}}` : 'start focus'], [r('(?:termina|para) (?:el )?enfoque'), 'stop focus'],
      [r('resumen del día|mi resumen'), 'brief me'], [r('repaso de la noche|repaso del día'), 'evening review'], [r('(?:qué )?noticias(?: hay)?'), "what's the news"], [r('(?:cuánta )?batería(?: queda)?'), 'battery'],
      [r('por qué va (?:tan )?lento (?:mi|el) (?:ordenador|portátil)|qué (?:usa|gasta) (?:la |mi )?memoria'), 'what is using my memory'], [r('(?:cuáles son )?mis atajos'), 'what are my shortcuts'], [r('(?:muestra|enseña) (?:el )?portapapeles|qué he copiado'), 'show my clipboard'],
      [r('qué (?:sabes|puedes) hacer|ayuda'), 'what can you do'], [r('para|basta|detente'), 'stop']
    ]
  }
}
const DAY: Record<string, string> = { 'завтра': 'tomorrow', 'сьогодні': 'today', 'щодня': 'every day', 'у будні': 'every weekday', heute: 'today', morgen: 'tomorrow', 'täglich': 'every day', 'jeden tag': 'every day', werktags: 'every weekday', hoy: 'today', 'mañana': 'tomorrow', 'cada día': 'every day', 'todos los días': 'every day', 'entre semana': 'every weekday' }

/** "дві години" to "2 hours". Null when it is no length of time. */
function length(text: string, w: Words): string | null {
  const s = text.toLowerCase().trim()
  if (w.half.test(s)) return 'half an hour'
  const words = s.split(/\s+/)
  const unit = (x?: string) => x && w.units.find(([test]) => test.test(x))?.[1]
  const alone = words.length === 1 && unit(words[0])
  if (alone) return `1 ${alone.slice(0, -1)}`
  if (words.length !== 2) return null
  const n = w.numbers[words[0]!] ?? Number(words[0]), u = unit(words[1])
  return u && Number.isFinite(n) ? `${n} ${n === 1 ? u.slice(0, -1) : u}` : null
}

/** The same command in English, or null when it is none of the plain ones. */
export function toEnglish(text: string, lang: UiLanguage): string | null {
  if (lang === 'en') return null
  const w = LANGS[lang]
  const clean = text.replace(/[’‘ʼ]/g, "'").replace(/\s+/g, ' ').replace(/[¿¡]/g, '').trim().replace(/^(?:(?:hey|привіт|гей|hallo|hola|oye),? )?(?:jarvis|джарвіс)[,.!:]? +/iu, '')
    .replace(/^(?:будь ласка|bitte|por favor),? /iu, '').replace(/[.!?]+$/, '').replace(/,? (?:будь ласка|bitte|por favor|jarvis|джарвіс)$/iu, '').trim()
  if (!clean || clean.length > 320) return null
  if (w.yes.test(clean)) return 'yes'
  if (w.no.test(clean)) return 'no'
  const when = w.when.exec(clean)
  // The steps stay in the user's words, and are understood when they run.
  if (when) return `when I say "${when[1] ?? when[2]}", ${when[3]!.split(w.join).every((s) => simple(s, w) !== null) ? when[3]!.split(w.join).join(', ') : when[3]}`
  return simple(clean, w)
}
function simple(clean: string, w: Words): string | null {
  for (const [test, to] of w.rules) {
    const m = test.exec(clean)
    if (!m) continue
    let ok = true
    const out = (typeof to === 'string' ? to : to(m)).replace(/\{(d|t|day):([^}]*)\}/g, (_, kind: string, value: string) => {
      const v = kind === 'd' ? length(value, w) : kind === 'day' ? DAY[value.toLowerCase()] : /[:.]/.test(value) ? value.replace('.', ':') : `${value}:00`
      // Here 8:00 and 12:00 mean what a 24-hour clock says.
      if (kind === 't' && v) { const h = Number(v.split(':')[0]); return h > 12 ? v : h === 12 ? `${v} pm` : h ? `${v} am` : v.padStart(5, '0') }
      if (!v) ok = false
      return v ?? ''
    })
    if (ok) return out
  }
  return null
}
