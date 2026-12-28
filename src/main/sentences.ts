const ABBREVIATION = /(?:^|[\s(])(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|approx|no|e\.g|i\.e|a\.m|p\.m|[a-z])\.$/i
const MIN_LENGTH = 10
/** The opening clause may go early, at a comma, so that speech starts sooner. */
const EARLY_CLAUSE = 60
const SHORT_CLAUSE = 18

/** Splits streamed text into sentences as soon as each one is complete. */
export class SentenceSplitter {
  private buffer = ''
  private first = true
  /** `eager` is for the voice made on this computer: the shorter the first piece, the sooner he speaks. */
  constructor(private readonly eager = false) {}

  push(text: string): string[] {
    this.buffer += text
    const out: string[] = []
    for (let cut = this.findEnd(); cut > 0; cut = this.findEnd()) {
      out.push(this.buffer.slice(0, cut).trim())
      this.buffer = this.buffer.slice(cut)
      this.first = false
    }
    return out
  }
  flush(): string[] {
    const rest = this.buffer.trim()
    this.buffer = ''
    this.first = true
    return rest ? [rest] : []
  }
  private findEnd(): number {
    const ends = /[.!?…]+["'”’)\]]*(?=\s)|[。！？۔؟]+["'”’」)\]]*|\n+/g
    for (let m = ends.exec(this.buffer); m; m = ends.exec(this.buffer)) {
      const end = m.index + m[0].length
      const sentence = this.buffer.slice(0, end)
      if (sentence.trim().length < MIN_LENGTH && !/[。！？\n]$/.test(sentence)) continue
      if (m[0] === '.' && ABBREVIATION.test(sentence)) continue
      return (this.first && this.eager && this.shortClause(end)) || end
    }
    if (this.first && this.buffer.length > EARLY_CLAUSE + 20) {
      const comma = this.buffer.slice(EARLY_CLAUSE).search(/[,;:]\s/)
      if (comma >= 0) return EARLY_CLAUSE + comma + 1
    }
    return 0
  }
  /** The first comma that leaves enough words on both sides to sound natural. */
  private shortClause(end: number): number {
    for (const m of this.buffer.slice(0, end).matchAll(/[,;:]\s/g)) if (m.index >= SHORT_CLAUSE && end - m.index > SHORT_CLAUSE) return m.index + 1
    return 0
  }
}

/** Removes anything that should not be read aloud, whatever the model produced. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/【[^】]*】/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s/]+)\S*/g, '$1')
    .replace(/^\s*(?:[-*•]|#{1,6}|\d+\.)\s+/gm, '')
    .replace(/[*_`#~|]+/g, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}
