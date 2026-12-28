import type { Workflow } from './types'

const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim()
/** Short answers must keep their usual meaning. */
const TAKEN = /^(?:yes|yeah|yep|no|nope|ok|okay|stop|cancel|jarvis|hey jarvis|sure|thanks|thank you|never mind|don't)$/
export const usablePhrase = (phrase: string): boolean => plain(phrase).length > 2 && !TAKEN.test(plain(phrase))

/** The routine these words start: one of its phrases, or "run" with its name. */
export function findRoutine(text: string, all: Workflow[]): Workflow | null {
  const said = plain(text).replace(/^(?:(?:hey|ok|okay) )?jarvis /, '').replace(/ (?:please|jarvis)$/, '').replace(/^please /, '')
  const byPhrase = all.find((w) => w.say?.some((p) => usablePhrase(p) && plain(p) === said))
  if (byPhrase) return byPhrase
  const named = /^(?:run|start|do|launch) (?:my |the )?(?:(?:routine|workflow) )?(.+?)(?: (?:routine|workflow))?$/.exec(said)?.[1]
  return named ? all.find((w) => plain(w.name) === named) ?? null : null
}

/** "Turn the volume to 10, pause the music and tell me the weather", one step each. `known` says whether something is a command of its own. */
export function splitSteps(text: string, known: (step: string) => boolean): string[] {
  return text.split(/\s*(?:;|,? and then |,? then |,(?: and)? )\s*/i).flatMap((part) => {
    const halves = part.split(/ and /i)
    return halves.length > 1 && halves.every(known) ? halves : [part]
  }).map((s) => s.replace(/^(?:please|you should|should) /i, '').replace(/[.!]+$/, '').trim()).filter(Boolean)
}

/** Reads "When I say good night, turn the volume to 10 and pause the music". */
export function spokenRoutine(text: string, known: (step: string) => boolean): { name: string; say: string[]; steps: string[] } | null {
  const named = /^(?:(?:make|create|add|save|teach (?:you|him)) )?(?:a |an |my )?(?:new )?(?:voice )?shortcut(?: called| named)? ["“']?([^"”:]{2,60}?)["”']?(?::| to| that| which) ?(.{3,300})$/i.exec(text)
  const m = named ? [text, undefined, named[1], named[2]] : /^(?:when(?:ever)?|if|every time) I say (?:["“']([^"”]{2,60})["”'],?|([^,:]{2,60})[,:]) ?(?:then )?(.{3,300})$/i.exec(text)
  if (!m) return null
  const phrase = (m[1] ?? m[2])!.replace(/[,.]$/, '').trim()
  // "When I say X, what do you do?" is a question.
  if (!usablePhrase(phrase) || /^(?:what|why|how|do you|does|did|are|is|will)\b/i.test(m[3]!)) return null
  const steps = splitSteps(m[3]!, known)
  return steps.length ? { name: phrase[0]!.toUpperCase() + phrase.slice(1), say: [phrase], steps: steps.slice(0, 20) } : null
}
