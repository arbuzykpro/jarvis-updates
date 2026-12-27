type Tone = [frequency: number, start: number, length: number, loudness: number]
const SOUNDS = {
  listen: [[587, 0, 0.09, 0.5], [880, 0.07, 0.14, 0.6]],
  heard: [[880, 0, 0.07, 0.4], [659, 0.06, 0.12, 0.4]],
  done: [[659, 0, 0.1, 0.4], [988, 0.09, 0.22, 0.45]],
  alert: [[784, 0, 0.16, 0.8], [988, 0.17, 0.16, 0.8], [1319, 0.34, 0.4, 0.9]],
  error: [[330, 0, 0.14, 0.6], [247, 0.13, 0.26, 0.6]]
} satisfies Record<string, Tone[]>
export type SoundName = keyof typeof SOUNDS

/** Small tones, made on the spot instead of played from files. */
export class Sounds {
  private context: AudioContext | null = null
  private speaker = ''
  volume = 0.4

  async setSpeaker(id: string): Promise<void> {
    this.speaker = id === 'default' ? '' : id
    const context = this.context as (AudioContext & { setSinkId?(id: string): Promise<void> }) | null
    try { await context?.setSinkId?.(this.speaker) } catch { await context?.setSinkId?.('').catch(() => {}) }
  }
  play(name: SoundName): void {
    if (this.volume <= 0) return
    if (!this.context) { this.context = new AudioContext(); void this.setSpeaker(this.speaker || 'default') }
    const { context } = this
    if (context.state === 'suspended') void context.resume()
    const now = context.currentTime + 0.01
    for (const [frequency, start, length, loudness] of SOUNDS[name] as Tone[]) {
      const gain = context.createGain()
      const peak = loudness * this.volume * 0.22
      gain.gain.setValueAtTime(0, now + start)
      gain.gain.linearRampToValueAtTime(peak, now + start + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + length)
      gain.connect(context.destination)
      // A quiet octave above gives the tone a glassy edge.
      for (const [times, share] of [[1, 1], [2, 0.25]] as const) {
        const tone = context.createOscillator()
        const part = context.createGain()
        tone.frequency.value = frequency * times
        part.gain.value = share
        tone.connect(part).connect(gain)
        tone.start(now + start)
        tone.stop(now + start + length + 0.02)
      }
    }
  }
}
