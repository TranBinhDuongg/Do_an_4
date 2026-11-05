// AudioWorklet sends 16 kHz mono PCM16 in ~100 ms chunks; linear resampling retains phase between blocks.
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.samples = []; this.position = 0; this.output = []; }
  process(inputs, outputs) {
    for (const channel of outputs[0] || []) channel.fill(0); // Keep capture graph silent.
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) this.samples.push(sample);
    const ratio = sampleRate / 16000;
    while (this.position + 1 < this.samples.length) {
      const index = Math.floor(this.position), fraction = this.position - index;
      const value = this.samples[index] * (1 - fraction) + this.samples[index + 1] * fraction;
      this.output.push(Math.round(Math.max(-1, Math.min(1, value)) * (value < 0 ? 32768 : 32767)));
      this.position += ratio;
      if (this.output.length >= 1600) {
        const buffer = new ArrayBuffer(this.output.length * 2), view = new DataView(buffer);
        this.output.forEach((value, i) => view.setInt16(i * 2, value, true));
        this.port.postMessage(buffer, [buffer]); this.output = [];
      }
    }
    const consumed = Math.floor(this.position); this.samples.splice(0, consumed); this.position -= consumed;
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
