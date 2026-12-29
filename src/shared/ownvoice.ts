/** His own voices. They are made on this computer with Kokoro: free, without limit and without a key. */
export const OWN_VOICES = {
  gentleman: { name: 'Gentleman', mix: { fable: 0.5, george: 0.3, lewis: 0.2 }, speed: 0.97 },
  butler: { name: 'Butler (a bit slower)', mix: { george: 0.6, lewis: 0.4 }, speed: 0.95 },
  assistant: { name: 'Assistant', mix: { daniel: 0.5, george: 0.5 }, speed: 1 },
  george: { name: 'George', mix: { george: 1 }, speed: 1 },
  fable: { name: 'Fable', mix: { fable: 1 }, speed: 1 },
  daniel: { name: 'Daniel', mix: { daniel: 1 }, speed: 1 },
  lewis: { name: 'Lewis (the deepest)', mix: { lewis: 1 }, speed: 1 }
} as const satisfies Record<string, { name: string; mix: Record<string, number>; speed: number }>
export type OwnVoiceName = keyof typeof OWN_VOICES
export const OWN_VOICE_NAMES = Object.keys(OWN_VOICES) as [OwnVoiceName, ...OwnVoiceName[]]

export interface OwnVoiceStatus { state: 'missing' | 'loading' | 'ready'; percent: number; error: string | null }

/** Which of his voices can read this text aloud. Null means none, because it would sound wrong. */
export function voiceFor(text: string, language: string): 'en' | 'uk' | null {
  const letters = text.match(/\p{L}/gu) ?? []
  const cyrillic = letters.filter((c) => /\p{Script=Cyrillic}/u.test(c)).length, latin = letters.filter((c) => /\p{Script=Latin}/u.test(c)).length
  if (!letters.length) return language === 'uk' ? 'uk' : language === 'en' ? 'en' : null
  // Russian has letters of its own, and the Ukrainian voice would read them wrongly.
  if (cyrillic > letters.length * 0.5) return /[ыэъё]/i.test(text) ? null : 'uk'
  return latin >= letters.length * 0.8 && (language === 'en' || language === 'uk') ? 'en' : null
}
