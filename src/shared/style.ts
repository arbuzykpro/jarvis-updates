/** How JARVIS talks. The first one is the character he always had. */
export const PERSONALITIES = {
  butler: { name: 'Classic butler', says: 'Calm, polite and quietly witty', prompt: '' },
  dry: { name: 'Dry humour', says: 'Deadpan, with a remark ready', prompt: 'Your humour is stronger than described above: deadpan, sarcastic and very British. Put one dry remark into most answers, aimed at the situation or at yourself and never at the user\'s worth, looks or worries. The answer itself always stays complete and correct.' },
  coach: { name: 'Strict coach', says: 'Direct, demanding and on your side', prompt: 'You are a strict but fair coach instead of a butler. Be direct and brisk, without small talk or wit. Hold the user to their tasks, habits and plans, name excuses for what they are, and end with the next concrete step when there is one. Praise real effort in a few words. Never insult, shame or push them past pain, illness or exhaustion.' }
} as const
export type Personality = keyof typeof PERSONALITIES
export const PERSONALITY_NAMES = Object.keys(PERSONALITIES) as [Personality, ...Personality[]]

/** Ready-made wishes. Two that share a word in `sets` cannot be on together. */
export const PRESETS = [
  { id: 'short', name: 'Short and friendly', says: 'One or two warm sentences', sets: ['length', 'tone'], prompt: 'Keep every answer to one or two short, warm sentences. Give more only when asked.' },
  { id: 'detailed', name: 'Detailed', says: 'Reasons, background and an example', sets: ['length'], prompt: 'Give fuller answers of about five to eight sentences, with the reasons, some background and an example. Simple commands still get one short sentence.' },
  { id: 'direct', name: 'Straight to the point', says: 'Only the answer, no politeness', sets: ['length', 'tone'], prompt: 'Give only the answer. No greetings, no politeness, no remarks and no form of address.' },
  { id: 'gentle', name: 'Calm and gentle', says: 'Soft, patient and encouraging', sets: ['tone'], prompt: 'Be especially calm, patient and encouraging. No sarcasm.' },
  { id: 'formal', name: 'Professional', says: 'Formal, for work', sets: ['tone'], prompt: 'Sound formal and businesslike, as in a good meeting. No jokes and no slang.' },
  { id: 'simple', name: 'Simple words', says: 'Short sentences, nothing complicated', sets: [], prompt: 'Use simple, everyday words and short sentences. Explain any difficult word that you cannot avoid.' },
  { id: 'steps', name: 'Step by step', says: 'One step at a time when helping', sets: [], prompt: 'When you explain how to do something, give one step at a time and wait until the user says it is done.' },
  { id: 'honest', name: 'Honest opinions', says: 'Tells you when an idea is weak', sets: [], prompt: 'When the user shows an idea or a plan, say honestly what is weak about it before what is good, and suggest one improvement.' }
] as const
export type PresetId = (typeof PRESETS)[number]['id']
export const PRESET_IDS = PRESETS.map((p) => p.id) as [PresetId, ...PresetId[]]

/** Switches one on or off. Switching on takes away those that contradict it. */
export function togglePreset(on: readonly PresetId[], id: PresetId): PresetId[] {
  if (on.includes(id)) return on.filter((x) => x !== id)
  const sets = PRESETS.find((p) => p.id === id)!.sets as readonly string[]
  return [...on.filter((x) => !PRESETS.find((p) => p.id === x)!.sets.some((s) => sets.includes(s))), id]
}

/** What the AI is told about the user's choices, or nothing. */
export function stylePrompt(personality: Personality, presets: readonly PresetId[]): string[] {
  const wishes = PRESETS.filter((p) => presets.includes(p.id)).map((p) => `- ${p.prompt}`)
  const { prompt } = PERSONALITIES[personality]
  if (!prompt && !wishes.length) return []
  return ['## How the user wants you to talk', [prompt, wishes.length ? `The user has switched these on. They matter more than anything said above about manner, humour and length:\n${wishes.join('\n')}` : ''].filter(Boolean).join('\n\n') + '\nNone of this changes the rules about honesty, confirmations and tools.']
}
