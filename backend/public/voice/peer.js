// Shared by the reporter browser and dispatcher. No audio leaves the device before consent.
export class VoicePeer {
  constructor({ base = '/api/voice', headers = {}, onState = () => {}, onFinished = () => {} } = {}) {
    this.base = base; this.headers = headers; this.onState = onState; this.onFinished = onFinished;
    this.cursor = 0; this.candidates = []; this.closed = false;
    this.audio = new Audio(); this.audio.autoplay = true; this.audio.playsInline = true;
  }
  async request(path, body, method) {
    const response = await fetch(`${this.base}${path}`, { method: method || (body ? 'POST' : 'GET'),
      headers: { ...this.headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path.endsWith('/ai') ? 45000 : 20000) });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) {
      if (response.status === 429) {
        const seconds = Number(response.headers.get('Retry-After'));
        throw new Error(`${result?.message || 'Bạn đã gọi nhiều lần. Vui lòng chờ trước khi thử lại.'}${seconds > 0 ? ` Có thể thử lại sau khoảng ${Math.ceil(seconds / 60)} phút.` : ''}`);
      }
      throw new Error(result?.message || 'Máy chủ chưa xử lý được cuộc gọi. Vui lòng thử lại.');
    }
    return result.data;
  }
  async prepare(record = false) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('Gọi thoại cần HTTPS (hoặc localhost) và trình duyệt hỗ trợ micro/WebRTC.');
    if (record && !window.MediaRecorder) throw new Error('Trình duyệt này chưa hỗ trợ ghi âm. Hãy dùng Chrome hoặc Edge mới.');
    const config = await this.request('/config');
    this.config = config;
    this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    if (this.closed) { this.local.getTracks().forEach(track => track.stop()); throw new Error('Cuộc gọi đã đóng.'); }
    this.pc = new RTCPeerConnection({ iceServers: config.iceServers });
    this.local.getTracks().forEach(track => this.pc.addTrack(track, this.local));
    if (record) await this.prepareRecording();
    this.pc.ontrack = event => {
      this.remote = event.streams[0] || new MediaStream([event.track]);
      this.audio.srcObject = this.remote;
      void this.audio.play().catch(() => this.onState('Bấm “Bật loa” để nghe người gọi.'));
      if (this.mix && !this.remoteMixed) { this.context.createMediaStreamSource(this.remote).connect(this.mix); this.remoteMixed = true; }
    };
    this.pc.onicecandidate = event => {
      if (event.candidate && !this.closed && !this.switching && !this.aiMode) void this.send({ type: 'ice', candidate: event.candidate.toJSON() }).catch(error => { if (!this.switching && !this.aiMode) this.fail(error); });
    };
    this.pc.onconnectionstatechange = () => {
      if (this.switching) return;
      if (this.pc.connectionState === 'connected') {
        this.connected = true; this.onState(this.recorder ? 'Đang nói chuyện · Đang ghi âm hai chiều' : 'Đang nói chuyện · Cuộc gọi được ghi âm');
        if (this.recorder?.state === 'inactive') this.recorder.start(1000);
      } else if (this.pc.connectionState === 'failed') this.fail(new Error('Không kết nối được âm thanh. Kết nối khác mạng có thể cần TURN.'));
      else if (this.pc.connectionState === 'disconnected') this.onState('Kết nối âm thanh bị gián đoạn…');
    };
    this.maximum = setTimeout(() => { this.onState('Đã đạt giới hạn 10 phút.'); void this.end(); }, config.maxDurationSeconds * 1000);
    this.connectTimeout = setTimeout(() => { if (!this.connected) this.fail(new Error('Hết thời gian kết nối cuộc gọi.')); }, 90000);
  }
  async prepareRecording() {
      if (!window.MediaRecorder) throw new Error('Trình duyệt chưa hỗ trợ ghi âm. Hãy dùng Chrome hoặc Edge mới.');
      this.context = new AudioContext(); await this.context.resume();
      this.mix = this.context.createMediaStreamDestination();
      this.context.createMediaStreamSource(this.local).connect(this.mix);
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Không có định dạng ghi âm phù hợp.');
      this.recorder = new MediaRecorder(this.mix.stream, { mimeType, audioBitsPerSecond: 64000 });
      this.chunks = []; this.bytes = 0;
      this.recorder.ondataavailable = event => { if (event.data.size) { this.chunks.push(event.data); this.bytes += event.data.size; if (this.bytes > 23 * 1024 * 1024) void this.end(); } };
  }
  async call(details) {
    try {
      if (typeof details.name !== 'string' || !details.name.trim()) throw new Error('Vui lòng nhập tên của bạn.');
      if (typeof details.phone !== 'string' || !/^[+0-9 ()-]{8,24}$/.test(details.phone) || !/^[0-9]{8,15}$/.test(details.phone.replace(/\D/g, ''))) throw new Error('Số liên hệ cần từ 8 đến 15 chữ số. Hãy nhập số để trung tâm gọi lại.');
      await this.prepare();
      this.callInfo = await this.request('/calls', details);
      this.aiConsent = details.aiConsent === true;
      this.headers['X-Call-Token'] = this.callInfo.token;
      if (this.closed) { await this.request(`/calls/${this.callInfo.id}/end`, {}); throw new Error('Cuộc gọi đã hủy.'); }
      const offer = await this.pc.createOffer(); await this.pc.setLocalDescription(offer);
      await this.send({ type: 'offer', sdp: offer.sdp });
      this.onState('Đang chờ nhân viên tiếp nhận…'); this.poll();
      return this.callInfo;
    } catch (error) { await this.end(); throw error; }
  }
  async answer(call) {
    try {
      await this.prepare(true);
      await this.request(`/calls/${call.id}/claim`, {});
      this.callInfo = call;
      this.onState('Đang kết nối với người gọi…'); this.poll();
    } catch (error) { await this.end(); throw error; }
  }
  send(payload) { return this.request(`/calls/${this.callInfo.id}/signals`, payload); }
  async poll() {
    if (this.closed) return;
    try {
      const call = await this.request(`/calls/${this.callInfo.id}?after=${this.cursor}`);
      if (this.closed) return;
      if (call.status === 'ended') { await this.finish(); return; }
      if (call.status === 'ringing' && this.aiConsent && this.config.aiVoiceAvailable && !this.aiAttempted && Date.now() - Date.parse(call.createdAt) >= this.config.aiWaitSeconds * 1000) await this.connectAI();
      if (this.aiMode || this.switching) { this.pollErrors = 0; if (!this.closed) this.timer = setTimeout(() => this.poll(), 800); return; }
      for (const event of call.signals) {
        if (this.closed) return;
        const payload = event.payload;
        if (payload.type === 'offer') {
          await this.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
          const answer = await this.pc.createAnswer(); await this.pc.setLocalDescription(answer);
          await this.send({ type: 'answer', sdp: answer.sdp });
        } else if (payload.type === 'answer') await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
        else this.candidates.push(payload.candidate);
        if (this.pc.remoteDescription) while (this.candidates.length) await this.pc.addIceCandidate(this.candidates.shift());
        this.cursor = event.seq;
      }
      this.pollErrors = 0;
    } catch (error) {
      if (this.closed) return;
      this.onState(`Đường truyền báo hiệu lỗi: ${error.message}`);
      if ((this.pollErrors = (this.pollErrors || 0) + 1) >= 3) { this.fail(error); return; }
    }
    if (!this.closed) this.timer = setTimeout(() => this.poll(), 800);
  }
  async connectAI() {
    if (this.config.aiProvider === 'gemini') return this.connectGemini();
    this.aiAttempted = true; this.switching = true;
    this.onState('Chưa có nhân viên nhận. Đang chuyển sang trợ lý AI…');
    const human = this.pc;
    const ai = new RTCPeerConnection();
    try {
      await this.prepareRecording();
      this.local.getTracks().forEach(track => ai.addTrack(track, this.local));
      ai.ontrack = human.ontrack;
      this.channel = ai.createDataChannel('oai-events');
      this.channel.onopen = () => { void this.request(`/calls/${this.callInfo.id}/ai/ready`, {}).catch(error => this.fail(error)); };
      this.channel.onmessage = event => {
        try { const data = JSON.parse(event.data); if (data.type === 'error') this.onState('Trợ lý AI gặp sự cố; nội dung đã ghi sẽ được giữ lại.'); } catch { /* Ignore malformed provider events. */ }
      };
      const offer = await ai.createOffer(); await ai.setLocalDescription(offer);
      const result = await this.request(`/calls/${this.callInfo.id}/ai`, { sdp: offer.sdp });
      if (this.closed) { ai.close(); return; }
      this.aiMode = true; this.callInfo.handledBy = 'ai';
      human.onicecandidate = null; human.onconnectionstatechange = null; human.close();
      this.pc = ai;
      ai.onconnectionstatechange = () => {
        if (ai.connectionState === 'connected') { this.connected = true; this.onState('Đang nói chuyện với trợ lý AI · Giọng nói do AI tạo · Đang ghi âm'); if (this.recorder.state === 'inactive') this.recorder.start(1000); }
        else if (ai.connectionState === 'failed') this.fail(new Error('Mất kết nối âm thanh với AI.'));
      };
      await ai.setRemoteDescription({ type: 'answer', sdp: result.sdp });
      clearTimeout(this.connectTimeout); clearTimeout(this.maximum);
      this.maximum = setTimeout(() => { void this.end(); }, result.maxSeconds * 1000);
    } catch (error) {
      ai.close();
      if (this.aiMode) { this.fail(error); return; }
      this.onState(`${error.message} · Tiếp tục chờ nhân viên.`);
      if (this.context) await this.context.close().catch(() => {});
      this.context = null; this.recorder = null; this.mix = null; this.remoteMixed = false;
    } finally { this.switching = false; }
  }
  async connectGemini() {
    this.aiAttempted = true; this.switching = true;
    this.onState('Chưa có nhân viên nhận. Đang kết nối trợ lý Gemini…');
    const human = this.pc;
    try {
      await this.prepareRecording();
      const { GeminiAudio } = await import('./gemini-peer.js');
      const result = await this.request(`/calls/${this.callInfo.id}/ai`, {});
      if (this.closed) { await this.request(`/calls/${this.callInfo.id}/end`, {}); return; }
      this.gemini = new GeminiAudio(this);
      await this.gemini.connect(result);
      if (this.closed) { this.gemini.close(); return; }
      this.aiMode = true; this.callInfo.handledBy = 'ai';
      human.onicecandidate = null; human.onconnectionstatechange = null; human.close();
      clearTimeout(this.connectTimeout); clearTimeout(this.maximum);
      this.maximum = setTimeout(() => { void this.end(); }, result.maxSeconds * 1000);
      this.onState('Đang nói chuyện với trợ lý Gemini · Giọng nói do AI tạo · Đang ghi âm');
    } catch (error) {
      this.gemini?.close(); this.gemini = null;
      this.onState(`${error.message} · Tiếp tục chờ nhân viên.`);
      if (this.context) await this.context.close().catch(() => {});
      this.context = null; this.recorder = null; this.mix = null; this.remoteMixed = false;
    } finally { this.switching = false; }
  }
  mute() { const track = this.local?.getAudioTracks()[0]; if (track) track.enabled = !track.enabled; return track ? !track.enabled : false; }
  play() { return this.gemini ? this.context.resume() : this.audio.play(); }
  fail(error) { this.onState(error.message); void this.end(); }
  async end() {
    if (this.closed || this.ending) return;
    this.ending = true;
    // Release the microphone immediately even if the end request loses its network.
    this.local?.getTracks().forEach(track => track.stop());
    if (this.callInfo) await this.request(`/calls/${this.callInfo.id}/end`, {}).catch(error => this.onState(`Không gửi được kết thúc: ${error.message}`));
    await this.finish();
  }
  async finish() {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timer); clearTimeout(this.maximum); clearTimeout(this.connectTimeout);
    let recording;
    if (this.recorder && this.recorder.state !== 'inactive') {
      recording = await new Promise(resolve => {
        this.recorder.onstop = () => resolve(new Blob(this.chunks, { type: this.recorder.mimeType.split(';')[0] }));
        this.recorder.stop();
      });
    }
    this.local?.getTracks().forEach(track => track.stop());
    this.gemini?.close();
    this.pc?.close(); this.audio.pause(); this.audio.srcObject = null;
    if (this.context) await this.context.close().catch(() => {});
    await this.onFinished(recording, this.callInfo);
  }
}
