/** Collects microphone samples into 512-sample blocks and posts them straight to the listening worker. */
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(512)
    this.used = 0
    this.port.onmessage = (event) => { this.out = event.data }
  }
  process(inputs) {
    const input = inputs[0][0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      this.block[this.used++] = input[i]
      if (this.used === 512) {
        this.out?.postMessage(this.block, [this.block.buffer])
        this.block = new Float32Array(512)
        this.used = 0
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
