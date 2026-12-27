import workletUrl from './capture-worklet.js?url'
import type { FromWorker, MicMode, ToWorker, WakeOptions } from './listen.worker'

/** Opens the microphone only while it is needed, and feeds it to the listening worker. */
export class Microphone {
  private readonly worker = new Worker(new URL('./listen.worker.ts', import.meta.url), { type: 'module' })
  private context: AudioContext | null = null
  private stream: MediaStream | null = null
  private device = ''
  private wanted: MicMode = 'off'
  private opening: Promise<void> | null = null
  mode: MicMode = 'off'

  constructor(onMessage: (message: FromWorker) => void, private readonly allow: () => Promise<boolean>, private readonly onLost: () => void) {
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (this.mode === 'off') return
      if (data.type === 'utterance' || data.type === 'timeout' || data.type === 'learned') this.mode = 'off'
      if (data.type === 'barge') this.mode = 'listen'
      onMessage(data)
    }
    this.worker.onerror = (e) => onMessage({ type: 'failed', message: e.message })
  }

  async setMode(mode: MicMode, device: string, wake: WakeOptions): Promise<void> {
    this.wanted = mode
    if (mode === 'off') { this.close(); return }
    if (this.stream && this.device !== device) this.close()
    this.wanted = mode
    if (!this.stream) {
      try { await (this.opening ??= this.open(device)) } finally { this.opening = null }
      // Something else may have been requested while the device was opening.
      const wanted = this.wanted as MicMode
      if (wanted !== mode) { if (wanted === 'off') this.close(); return }
    }
    this.mode = mode
    this.send({ type: 'mode', mode, wake })
  }
  finish(): void { this.send({ type: 'finish' }) }

  private send(message: ToWorker, transfer: Transferable[] = []): void { this.worker.postMessage(message, transfer) }

  private async open(device: string): Promise<void> {
    if (!(await this.allow())) throw new Error('permission')
    const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    if (device !== 'default') audio.deviceId = { exact: device }
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio }) } catch (error) {
      // The chosen microphone was unplugged: fall back to the system default.
      if (device === 'default' || (error as Error).name === 'NotAllowedError') throw error
      delete audio.deviceId
      stream = await navigator.mediaDevices.getUserMedia({ audio })
    }
    const context = new AudioContext({ sampleRate: 16000 })
    await context.audioWorklet.addModule(workletUrl)
    const node = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0 })
    const channel = new MessageChannel()
    node.port.postMessage(channel.port1, [channel.port1])
    this.send({ type: 'port', port: channel.port2 }, [channel.port2])
    context.createMediaStreamSource(stream).connect(node)
    stream.getAudioTracks()[0]!.onended = () => { if (this.stream === stream) { this.close(); this.onLost() } }
    this.context = context
    this.stream = stream
    this.device = device
  }

  private close(): void {
    this.mode = 'off'
    this.wanted = 'off'
    this.send({ type: 'mode', mode: 'off' })
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.context?.close()
    this.stream = null
    this.context = null
  }
}
