const { GoogleGenAI } = require('@google/genai');
const { WebSocketServer } = require('ws');
const { randomUUID } = require('node:crypto');
const AppError = require('../utils/app-error');
const { aiSettings } = require('./voice-ai-settings');
const { instructions } = require('./voice-realtime');

class VoiceGeminiLive {
  constructor(service, jobs, { settings = aiSettings, clientFactory = () => new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) } = {}) {
    this.service = service; this.jobs = jobs; this.settings = settings; this.clientFactory = clientFactory; this.sessions = new Map();
  }
  async start(call) {
    const config = this.settings();
    if (!config.available) throw new AppError('Gemini thoại chưa được cấu hình.', 503);
    this.service.reserveAI(call, config.waitSeconds, config.maxConcurrent);
    call.ai.provider = 'gemini'; await this.service.save(call);
    const session = { stopping: false, lastSeen: Date.now(), partial: {}, inputBytes: 0 };
    this.sessions.set(call.id, session);
    session.connectTimeout = setTimeout(() => { void this.failBeforeConnect(call, session).catch(() => {}); }, 15000); session.connectTimeout.unref();
    return { transport: 'websocket', path: `/api/voice/calls/${call.id}/ai/socket`, maxSeconds: config.maxSeconds };
  }
  async failBeforeConnect(call, session) {
    if (session.stopping) return;
    session.stopping = true; session.live?.close(); session.browser?.close(); this.sessions.delete(call.id);
    if (call.status !== 'ended') { call.status = 'ringing'; call.handledBy = null; call.ai.state = 'failed'; call.ai.error = 'Chưa kết nối được Gemini. Cuộc gọi tiếp tục chờ nhân viên.'; this.service.distribute(); await this.service.save(call); }
  }
  attachServer(server) {
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
    server.on('upgrade', (req, socket, head) => {
      const match = /^\/api\/voice\/calls\/([a-f0-9-]{36})\/ai\/socket$/.exec(req.url || '');
      if (!match) return;
      const origin = req.headers.origin;
      const allowed = [process.env.CLIENT_URL || 'http://localhost:5173', ...(process.env.MOBILE_WEB_ORIGINS || '').split(',').map(value => value.trim())];
      let sameHost = false;
      try { sameHost = new URL(origin).host === req.headers.host; } catch { /* Missing origin is rejected. */ }
      if (!origin || !sameHost && !allowed.includes(origin) || sockets.clients.size >= 60) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      sockets.handleUpgrade(req, socket, head, ws => this.acceptSocket(ws, match[1]));
    });
    this.socketServer = sockets;
  }
  acceptSocket(ws, id) {
    let authenticated = false;
    const authTimeout = setTimeout(() => ws.close(1008, 'Authentication required'), 5000); authTimeout.unref();
    ws.on('error', () => {});
    ws.on('message', async (bytes, binary) => {
      try {
        if (!authenticated) {
          if (binary) return ws.close(1008, 'Authentication required');
          const data = JSON.parse(bytes.toString());
          const call = this.service.get(id);
          this.service.authorize(call, data.token, null);
          const session = this.sessions.get(id);
          if (data.type !== 'auth' || call.status !== 'ai_connecting' || !session || session.browser) return ws.close(1008, 'Session unavailable');
          authenticated = true; clearTimeout(authTimeout); session.browser = ws;
          await this.connect(call, session);
          return;
        }
        const session = this.sessions.get(id);
        if (!session?.live || session.stopping) return;
        if (!binary || bytes.length % 2 || bytes.length > 32000) return ws.close(1008, 'Only PCM audio is allowed');
        // Bound ingress to roughly twice real-time PCM, including a short burst allowance.
        session.inputBytes += bytes.length;
        if (session.inputBytes > (Date.now() - session.audioStartedAt) / 1000 * 64000 + 128000) return ws.close(1008, 'Audio rate exceeded');
        session.lastSeen = Date.now();
        session.live.sendRealtimeInput({ audio: { data: bytes.toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
      } catch {
        this.send(ws, { type: 'error', message: 'Không kết nối được Gemini. Nội dung đã nhận vẫn được giữ.' });
        const session = this.sessions.get(id), call = this.service.calls.get(id);
        if (session && call) {
          if (call.status === 'ai_connecting') await this.failBeforeConnect(call, session).catch(() => {});
          else await this.stop(call, 'error').catch(() => {});
        }
        ws.close(1011, 'AI connection failed');
      }
    });
    ws.on('close', () => {
      clearTimeout(authTimeout);
      const session = this.sessions.get(id), call = this.service.calls.get(id);
      if (session?.browser === ws && !session.stopping && call) {
        if (call.status === 'ai_connecting') void this.failBeforeConnect(call, session).catch(() => {});
        else void this.stop(call, 'caller_disconnected').catch(() => {});
      }
    });
  }
  send(ws, data) { if (ws?.readyState === 1 && ws.bufferedAmount < 1024 * 1024) ws.send(JSON.stringify(data)); }
  async connect(call, session) {
    const config = this.settings();
    const live = await this.clientFactory().live.connect({ model: config.model,
      config: { responseModalities: ['AUDIO'], systemInstruction: instructions, inputAudioTranscription: {}, outputAudioTranscription: {},
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
      callbacks: {
        onmessage: message => this.handleMessage(call, session, message),
        onerror: () => { if (!session.stopping && call.status === 'ai_active') void this.stop(call, 'provider_error').catch(() => {}); },
        onclose: () => { if (!session.stopping && call.status === 'ai_active') void this.stop(call, 'provider_disconnected').catch(() => {}); },
      },
    });
    if (session.stopping || call.status !== 'ai_connecting') { live.close(); return; }
    session.live = live; clearTimeout(session.connectTimeout);
    call.status = 'ai_active'; call.acceptedAt = new Date().toISOString(); call.ai.state = 'active';
    session.audioStartedAt = Date.now(); session.lastSeen = Date.now();
    await this.service.save(call);
    this.send(session.browser, { type: 'ready', maxSeconds: config.maxSeconds });
    live.sendClientContent({ turns: [{ role: 'user', parts: [{ text: 'Hãy bắt đầu: giới thiệu bạn là trợ lý AI, thông báo đang ghi âm và hỏi địa điểm con vật. Chỉ hỏi một câu.' }] }], turnComplete: true });
    session.timeout = setTimeout(() => { void this.stop(call, 'time_limit').catch(() => {}); }, config.maxSeconds * 1000); session.timeout.unref();
    session.watchdog = setInterval(() => { if (Date.now() - session.lastSeen > 30000) void this.stop(call, 'caller_disconnected').catch(() => {}); }, 5000); session.watchdog.unref();
  }
  handleMessage(call, session, message) {
    if (call.status === 'ended') return;
    const content = message.serverContent;
    if (!content) return;
    if (content.interrupted) this.send(session.browser, { type: 'interrupted' });
    for (const part of content.modelTurn?.parts || []) {
      if (!session.stopping && part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/pcm')) this.send(session.browser, { type: 'audio', data: part.inlineData.data, sampleRate: 24000 });
    }
    for (const [role, chunk] of [['caller', content.inputTranscription], ['assistant', content.outputTranscription]]) {
      if (!chunk?.text) continue;
      let turn = session.partial[role];
      if (!turn) {
        if (call.ai.turns.length >= 200) { void this.stop(call, 'transcript_limit').catch(() => {}); return; }
        turn = { id: randomUUID(), role, text: '', receivedAt: new Date().toISOString() }; session.partial[role] = turn; call.ai.turns.push(turn);
      }
      turn.text = (turn.text + chunk.text).slice(0, 6000);
      if (call.ai.turns.reduce((count, item) => count + item.text.length, 0) > 50000) { void this.stop(call, 'transcript_limit').catch(() => {}); return; }
      void this.service.save(call).catch(() => {});
    }
    if (content.turnComplete || content.interrupted) session.partial = {};
  }
  touch(call) { const session = this.sessions.get(call.id); if (session) session.lastSeen = Date.now(); }
  greet() { /* Gemini greets after its authenticated socket is ready. */ }
  async stop(call, reason = 'completed') {
    const session = this.sessions.get(call.id);
    if (session?.stopPromise) return session.stopPromise;
    if (!session && call.status === 'ended') return;
    const finish = async () => {
      if (session) {
        session.stopping = true;
        clearTimeout(session.timeout); clearTimeout(session.connectTimeout); clearInterval(session.watchdog);
        if (session.live) {
          try { session.live.sendRealtimeInput({ audioStreamEnd: true }); } catch { /* Already disconnected. */ }
          await new Promise(resolve => setTimeout(resolve, 500));
          session.live.close();
        }
        this.send(session.browser, { type: 'ended' }); session.browser?.close(); this.sessions.delete(call.id);
      }
      if (call.ai) { call.ai.state = 'ended'; call.ai.endReason = reason; }
      await this.service.end(call);
      if (call.ai?.turns.some(turn => turn.role === 'caller' && turn.text.trim())) this.jobs.enqueue(call);
    };
    const promise = finish(); if (session) session.stopPromise = promise; return promise;
  }
}
module.exports = { VoiceGeminiLive };
