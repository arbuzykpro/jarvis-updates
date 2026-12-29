/** Groq's free plan counts every word sent within a minute. All tools together would use up most of it, so a question takes along only those it may need. */
export interface Spec { name: string; description: string; parameters: Record<string, unknown> }

/** Needed in any conversation. */
const ALWAYS = ['confirm_action', 'suggest_memory', 'remember', 'set_reminder', 'add_todo', 'get_weather', 'look_up', 'open_app', 'see_screen']
const HINTS: [RegExp, string[]][] = [
  [/\b(?:e?-?mails?|gmail|inbox|icloud|yahoo|calendar|schedule|appointments?|youtube|spotify|songs?|music|last\.?fm|todoist|notion|trello|github|discord|telegram|slack|bluesky|steam|chess|lichess|home assistant|lamps?|lights?|feed|rss|ntfy|webhook|zapier)\b|пошт|лист|календар|пісн|музик|лампу|світло|kalender|musik|lied|lampe|licht|correo|calendario|canci|música|luz/iu, ['connected_app']],
  [/\b(?:buy|shop|price|cheap|cost|best|review|product|search|web|internet|online|latest|current|who won|release|euro|dollar)|купи|ціна|кошту|магазин|найкращ|інтернет|пошук|знайди|kauf|preis|beste|suche|laden|compra|precio|mejor|tienda|busca/iu, ['web_search', 'read_page']],
  [/\b(?:files?|folder|download|find|where|pdf|photo|picture|video)|файл|папк|завантаж|знайди|datei|ordner|finde|archivo|carpeta|encuentra/iu, ['find_files']],
  [/\b(?:when(?:ever)?|if|every|automatic|rules?)\b|коли|якщо|правил|wenn|regel|cuando|regla/iu, ['automatic_rule']],
  [/\b(?:slow|lag|hot|freez|speed)|повільн|гальму|langsam|lento/iu, ['pc_doctor']],
  [/\b(?:map|where|countr|cit(?:y|ies)|war|histor|travel|journey|earthquake|planet|moon|mars|sun|stars?|galax|univers|atom|cell|molecul|space|happen)|карт|\bде\b|країн|міст[оаі]|війн|істор|подорож|планет|зір|галакт|всесвіт|атом|космос|karte|\bwo\b|länder|stadt|krieg|geschicht|reise|erdbeben|stern|weltall|mapa|dónde|país|ciudad|guerra|viaje|terremoto|estrella|espacio/iu, ['show_map', 'show_scale', 'live_world']],
  [/click|press|button|\btype\b|write|window|minimi|maximi|close|open|launch|start|\bplay\b|scroll|switch|натисн|кнопк|напиш|вікн|закри|відкри|запуст|згорн|klick|drück|taste|schreib|fenster|schließ|öffne|starte|pulsa|clic|botón|escrib|ventana|cierra|abre|inicia/iu, ['click', 'read_window', 'type_text', 'press_keys', 'window', 'minimize', 'close_app', 'open_website']],
  [/screen|watch|екран|дивись|стеж|bildschirm|schau|pantalla|mira/iu, ['watch_screen', 'show_screen', 'watch_iphone']],
  [/\b(?:build|make|create|code|program|develop|game|script|agents?|research)\b|збуд|створ|зроби|напиши|\bгр[ауи]\b|програм|скрипт|агент|bau|erstell|programmier|spiel|skript|agent|crea|haz|programa|juego|investiga/iu, ['start_agent']],
  [/\bprojects?\b|проєкт|projekt|proyecto/iu, ['delete_project', 'show_projects']],
  [/i ?phone|mobile|айфон|телефон|handy|telefon|móvil|teléfono/iu, ['iphone', 'send_file', 'watch_iphone', 'automatic_rule']],
  [/volume|loud|quiet|mute|music|song|track|pause|\bplay\b|skip|next|гучн|тих|музик|пісн|пауз|laut|leise|stumm|musik|lied|volumen|silencio|música|canción/iu, ['volume', 'media', 'quiet_mode']],
  [/task|to-?do|\blist|remind|note|done|finish|habit|timer|minutes|cancel|delete|remove|snooze|calendar|event|appointment|завдан|справ|список|нагад|нотат|звич|таймер|скасу|видали|календар|поді|aufgabe|liste|erinner|notiz|gewohnheit|lösch|kalender|termin|tarea|lista|recuerd|recordator|nota|hábito|temporizador|borra|calendario|cita/iu, ['set_timer', 'list_todos', 'complete_todo', 'delete_todo', 'list_reminders', 'cancel_reminder', 'snooze_reminder', 'add_note', 'list_notes', 'delete_note', 'habit', 'calendar_events', 'add_event']],
  [/forget|remember about|забудь|vergiss|olvida/iu, ['forget']],
  [/battery|processor|cpu|memory|\bram\b|disk|shut ?down|turn off|sleep|restart|\block\b|slow|lag|clipboard|copy|copied|file|send|screen time|how long|батаре|пам.ят|вимкн|перезавантаж|заблок|повільн|буфер|скопіюй|файл|akku|speicher|herunterfahr|neustart|sperr|langsam|kopier|datei|batería|memoria|apaga|reinicia|bloquea|lento|copia|archivo/iu, ['system_status', 'power', 'top_programs', 'copy_text', 'show_clipboard', 'send_file', 'screen_time']],
  [/news|headline|page|website|\bsite\b|article|\bread\b|document|\bpdf\b|https?:|\.(?:com|org|net)|новин|сторінк|сайт|стат+т|прочита|документ|nachricht|seite|artikel|lies|dokument|noticia|página|artículo|\blee\b|documento/iu, ['news', 'read_page', 'open_website', 'ask_document']],
  [/calculat|how much|percent|plus|minus|times|divid|\d\s*[-+*/x×÷]\s*\d|порахуй|скільки|відсот|rechne|wie viel|prozent|calcula|cuánto|por ciento/iu, ['calculate']],
  [/what time|what day|\bdate\b|time in|котра|дат[аи]|uhrzeit|datum|qué hora|fecha/iu, ['get_time']],
  [/jarvis|setting|version|update|changelog|theme|colou?r|shortcut|routine|workflow|focus|\bfix\b|\bbug\b|how do i|can you|what can|налаштув|верс|онов|тем[аиу]|кол[іь]р|рутин|фокус|виправ|вмієш|einstellung|design|farbe|ablauf|konzentr|kannst|ajuste|versión|actualiza|tema|rutina|concentra|puedes/iu, ['about_jarvis', 'ask_claude', 'theme', 'shortcuts', 'save_routine', 'list_workflows', 'focus_session']]
]
/** Parts of the instructions that are of no use without this tool. */
const PARTS: [string, string][] = [['## The map', 'show_map'], ['## Using other programs', 'click']]
export const MORE = 'more_tools'
const SMALL = 6000

/** The tools for one question. The others are named, and the model can fetch them. */
export class Slim {
  private readonly open: Set<string>
  constructor(private readonly all: Spec[], text: string) {
    this.open = JSON.stringify(all).length < SMALL ? new Set(all.map((t) => t.name)) : new Set([...ALWAYS, ...HINTS.flatMap(([words, names]) => words.test(text) ? names : [])])
  }
  private get closed(): Spec[] { return this.all.filter((t) => !this.open.has(t.name)) }
  get tools(): Spec[] {
    const closed = this.closed.map((t) => t.name)
    return [...this.all.filter((t) => this.open.has(t.name)), ...(closed.length ? [{
      name: MORE, description: `You have more tools than are described here: ${closed.join(', ')}. If one of them fits the request, call this first with its name, then use it.`,
      parameters: { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } }, required: ['names'] }
    }] : [])]
  }
  /** Unlocks every tool that is named in the text. */
  unlock(text: string): string {
    const found = this.closed.filter((t) => new RegExp(`(?<![a-z_])${t.name}(?![a-z_])`).test(text)).map((t) => t.name)
    for (const name of found) this.open.add(name)
    return JSON.stringify(found.length ? { ready: found, next: 'Use it now.' } : { error: 'There is no such tool.' })
  }
  instructions(stable: string): string {
    const parts = stable.split(/\n\n(?=## )/)
    return parts.filter((p) => { const need = PARTS.find(([title]) => p.startsWith(`${title}\n`)); return !need || this.open.has(need[1]) }).join('\n\n')
  }
}
