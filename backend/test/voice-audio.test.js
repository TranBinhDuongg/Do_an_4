const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('micro capture converts common device sample rates to bounded 16 kHz PCM16 chunks', () => {
  for (const rate of [44100, 48000]) {
    let Processor; const chunks = [];
    class AudioWorkletProcessor { constructor() { this.port = { postMessage: buffer => chunks.push(buffer) }; } }
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/voice/pcm-capture.js'), 'utf8'), { AudioWorkletProcessor, sampleRate: rate, registerProcessor: (name, implementation) => { Processor = implementation; } });
    const capture = new Processor();
    for (let consumed = 0; consumed < rate; consumed += 128) {
      const input = new Float32Array(Math.min(128, rate - consumed)).fill(0.5), output = new Float32Array(128).fill(1);
      capture.process([[input]], [[output]]);
      assert.equal(output.every(value => value === 0), true); // Capture must not play the microphone back into the speaker.
    }
    const samples = chunks.reduce((count, chunk) => count + chunk.byteLength / 2, 0);
    assert.ok(samples >= 14400 && samples <= 16000);
    assert.equal(chunks.every(chunk => chunk.byteLength === 3200), true);
    assert.equal(new DataView(chunks[0]).getInt16(0, true), 16384);
    assert.ok(capture.samples.length < 5);
  }
});
