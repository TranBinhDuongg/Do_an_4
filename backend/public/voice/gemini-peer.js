export class GeminiAudio {
  constructor(owner) { this.owner = owner; this.sources = new Set(); this.nextTime = 0; this.closed = false; }
  async connect(result) {
    const owner = this.owner;
    await owner.context.audioWorklet.addModule(`${owner.base}/ui/pcm-capture.js`);
    this.capture = new AudioWorkletNode(owner.context, 'pcm-capture');
    this.input = owner.context.createMediaStreamSource(owner.local);
    this.input.connect(this.capture); this.capture.connect(owner.context.destination);
    const endpoint = new URL(result.path, new URL(owner.base, location.href));
    endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
    this.socket = new WebSocket(endpoint); this.socket.binaryType = 'arraybuffer';
    this.capture.port.onmessage = event => {
      if (this.ready && !this.closed && this.socket.readyState === WebSocket.OPEN && this.socket.bufferedAmount < 128000) this.socket.send(event.data);
    };
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { reject(new Error('Gemini chưa kết nối được. Hãy thử lại hoặc chờ nhân viên.')); }, 20000);
      this.socket.onopen = () => this.socket.send(JSON.stringify({ type: 'auth', token: owner.headers['X-Call-Token'] }));
      this.socket.onmessage = event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'ready') {
          clearTimeout(timeout); this.ready = true;
          if (owner.recorder.state === 'inactive') owner.recorder.start(1000);
          owner.connected = true;
          owner.onState('Đang nói chuyện với trợ lý Gemini · Giọng nói do AI tạo · Đang ghi âm');
          resolve();
        } else if (message.type === 'audio') this.play(message.data, message.sampleRate);
        else if (message.type === 'interrupted') this.interrupt();
        else if (message.type === 'error') { clearTimeout(timeout); reject(new Error(message.message)); if (this.ready) owner.fail(new Error(message.message)); }
        else if (message.type === 'ended') { clearTimeout(timeout); this.ended = true; }
      };
      this.socket.onerror = () => { clearTimeout(timeout); reject(new Error('Không mở được kênh âm thanh Gemini.')); };
      this.socket.onclose = () => {
        clearTimeout(timeout);
        if (!this.ready) reject(new Error('Kết nối Gemini đã đóng.'));
        else if (!this.closed && !owner.ending && !owner.closed) void owner.end();
      };
    });
  }
  play(data, rate = 24000) {
    if (this.closed) return;
    const binary = atob(data), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (!bytes.length || bytes.length % 2) return;
    const context = this.owner.context, view = new DataView(bytes.buffer);
    const buffer = context.createBuffer(1, bytes.length / 2, rate), samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    if (this.nextTime - context.currentTime > 4) this.interrupt();
    const source = context.createBufferSource(); source.buffer = buffer;
    source.connect(context.destination); source.connect(this.owner.mix);
    this.sources.add(source); source.onended = () => { this.sources.delete(source); source.disconnect(); };
    this.nextTime = Math.max(context.currentTime + 0.02, this.nextTime);
    // Backpressure: never queue seconds of stale speech when a tab is suspended.
    this.nextTime = Math.max(this.nextTime, context.currentTime + 0.02);
    source.start(this.nextTime); this.nextTime += buffer.duration;
  }
  interrupt() { for (const source of this.sources) { try { source.stop(); } catch { /* Already stopped. */ } } this.sources.clear(); this.nextTime = 0; }
  close() { this.closed = true; this.ready = false; this.input?.disconnect(); this.capture?.disconnect(); this.interrupt(); this.socket?.close(); }
}
