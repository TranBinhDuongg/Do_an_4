const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const express = require('express');
const { WebSocket } = require('ws');
const { VoiceService } = require('../src/services/voice.service');
const { createVoiceRouter } = require('../src/routes/voice.routes');
const { VoiceAnalysisJobs } = require('../src/services/voice-analysis-jobs');
const { analyzeGemini } = require('../src/services/voice-gemini-analysis');
const { fields } = require('../src/services/voice-analysis');

const data = { name: 'Người thử AI', phone: '0900000000', consent: true, aiConsent: true };
const fakeResult = () => ({ transcript: 'Người báo: Một chó bị thương ở chợ X.', draft: Object.fromEntries(fields.map(key => [key, key === 'priority' ? 'Cao' : key === 'callerAtScene' ? 'Chưa rõ' : key === 'location' ? 'Chợ X' : 'Thông tin thử'])) });
async function fixture(t, { failLive = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-ai-'));
  let clock = Date.now(), callbacks, audioBytes = 0, closed = false, analyzeCount = 0;
  const service = new VoiceService(directory, { now: () => clock }); await service.ready;
  const live = { sendClientContent: () => {}, sendRealtimeInput: payload => { if (payload.audio) audioBytes += Buffer.from(payload.audio.data, 'base64').length; }, close: () => { closed = true; } };
  const clientFactory = () => ({ live: { connect: async options => { if (failLive) throw new Error('Provider unavailable'); callbacks = options.callbacks; return live; } } });
  const app = express(); app.use(express.json());
  const router = createVoiceRouter({ service, dispatcherAuth: (req, res, next) => {
    if (req.get('Authorization') !== 'Bearer staff') return next(Object.assign(new Error('Unauthorized'), { statusCode: 401 }));
    req.user = { id: '1', name: 'Nhân viên thử' }; next();
  }, analyze: async () => { analyzeCount++; return fakeResult(); }, realtimeOptions: { clientFactory, settings: () => ({ provider: 'gemini', configured: true, available: true, autoAnalyze: true, waitSeconds: 20, maxSeconds: 180, maxConcurrent: 2, model: 'test-live' }) } });
  app.use('/api/voice', router);
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); router.attachServer(server);
  t.after(async () => { await router.shutdown(); await new Promise(resolve => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const request = async (url, body, token, staff = false) => {
    const response = await fetch(`${origin}/api/voice${url}`, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-Call-Token': token } : {}), ...(staff ? { Authorization: 'Bearer staff' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  };
  return { service, request, origin, advance: ms => { clock += ms; }, emit: message => callbacks.onmessage(message), stats: () => ({ audioBytes, closed, analyzeCount }), directory };
}
const until = async predicate => { for (let n = 0; n < 100; n++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Timed out'); };

test('Gemini fallback requires explicit consent and waiting; one human/AI winner', async t => {
  const f = await fixture(t);
  const noConsent = (await f.request('/calls', { ...data, aiConsent: false })).body.data;
  f.advance(21000);
  assert.equal((await f.request(`/calls/${noConsent.id}/ai`, {}, noConsent.token)).status, 403);
  const call = (await f.request('/calls', data)).body.data;
  assert.equal((await f.request(`/calls/${call.id}/ai`, {}, call.token)).status, 409);
  assert.equal((await f.request(`/calls/${call.id}/ai`, {}, 'wrong')).status, 403);
  f.advance(21000);
  const response = await f.request(`/calls/${call.id}/ai`, {}, call.token);
  assert.equal(response.status, 200); assert.equal(response.body.data.transport, 'websocket');
  assert.equal((await f.request(`/calls/${call.id}/claim`, {}, null, true)).status, 409);
  assert.equal((await f.request(`/calls/${call.id}/ai`, {}, call.token)).status, 409);
});

test('authenticated PCM bridge saves provider transcripts, ends the session and auto-analyzes', async t => {
  const f = await fixture(t);
  const call = (await f.request('/calls', data)).body.data; f.advance(21000);
  const setup = (await f.request(`/calls/${call.id}/ai`, {}, call.token)).body.data;
  const ws = new WebSocket(f.origin.replace('http:', 'ws:') + setup.path, { origin: f.origin });
  const messages = [];
  ws.on('message', value => messages.push(JSON.parse(value)));
  await new Promise(resolve => ws.once('open', resolve));
  ws.send(JSON.stringify({ type: 'auth', token: call.token }));
  await until(() => messages.some(message => message.type === 'ready'));
  ws.send(Buffer.alloc(3200)); await until(() => f.stats().audioBytes === 3200);
  f.emit({ serverContent: { inputTranscription: { text: 'Một chó bị thương ' } } });
  f.emit({ serverContent: { inputTranscription: { text: 'ở chợ X.' }, outputTranscription: { text: 'Bạn đang ở chợ nào?' }, turnComplete: true } });
  f.emit({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.alloc(100).toString('base64'), mimeType: 'audio/pcm;rate=24000' } }] }, interrupted: true } });
  await until(() => messages.some(message => message.type === 'audio'));
  assert.equal((await f.request(`/calls/${call.id}`, null, call.token)).body.data.ai.turns[0].text, 'Một chó bị thương ở chợ X.');
  assert.equal((await f.request(`/calls/${call.id}/analyze`, {}, call.token)).status, 401);
  await f.request(`/calls/${call.id}/end`, {}, call.token);
  await until(() => f.service.get(call.id).analysisState?.status === 'completed');
  assert.equal(f.stats().closed, true); assert.equal(f.stats().analyzeCount, 1);
  assert.equal(f.service.get(call.id).analysis.source, 'realtime');
  assert.equal((await f.request(`/calls/${call.id}/analyze`, {}, null, true)).status, 200);
  assert.equal(f.stats().analyzeCount, 1);
  const restored = new VoiceService(f.directory); await restored.ready;
  assert.equal(restored.get(call.id).ai.turns.length, 2); assert.equal(restored.get(call.id).analysis.requiresReview, true);
});

test('Gemini failure releases the call back to the human queue', async t => {
  const f = await fixture(t, { failLive: true });
  const call = (await f.request('/calls', data)).body.data; f.advance(21000);
  const setup = (await f.request(`/calls/${call.id}/ai`, {}, call.token)).body.data;
  const ws = new WebSocket(f.origin.replace('http:', 'ws:') + setup.path, { origin: f.origin });
  await new Promise(resolve => ws.once('open', resolve)); ws.send(JSON.stringify({ type: 'auth', token: call.token }));
  await new Promise(resolve => ws.once('close', resolve));
  assert.equal(f.service.get(call.id).status, 'ringing');
  assert.equal((await f.request(`/calls/${call.id}/claim`, {}, null, true)).status, 200);
});

test('Gemini structured analysis validates output and preserves unknown fields', async () => {
  let received;
  const expected = fakeResult(); expected.draft.phone = ''; expected.draft.reporter = '';
  const result = await analyzeGemini(null, null, 'Người báo: Một chó bị thương ở chợ X.', { client: { models: { generateContent: async body => { received = body; return { text: JSON.stringify(expected) }; } } } });
  assert.equal(result.draft.phone, ''); assert.equal(result.draft.reporter, ''); assert.equal(result.provider, 'gemini');
  assert.equal(received.config.responseMimeType, 'application/json');
  await assert.rejects(analyzeGemini(Buffer.from('x'), 'audio/webm', null, { client: { models: { generateContent: async () => ({ text: 'not-json' }) } } }), { statusCode: 502 });
  await assert.rejects(analyzeGemini(Buffer.from('x'), 'audio/webm', null, { client: { models: { generateContent: async () => ({ text: '{"transcript":"test","draft":null}' }) } } }), { statusCode: 502 });
});

test('analysis errors are persisted for retry without invented results', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-job-'));
  const service = new VoiceService(directory); await service.ready;
  t.after(async () => { await Promise.allSettled(service.writes.values()); await fs.rm(directory, { recursive: true, force: true }); });
  const created = await service.create(data), call = service.get(created.id);
  call.ai = { turns: [{ role: 'caller', text: 'Có một con chó.' }] }; await service.end(call);
  const jobs = new VoiceAnalysisJobs(service, async () => { throw Object.assign(new Error('Hết hạn mức'), { statusCode: 429 }); });
  await assert.rejects(jobs.run(call), { statusCode: 429 });
  assert.equal(call.analysis, null); assert.equal(call.analysisState.status, 'failed');
  jobs.analyze = async () => fakeResult(); await jobs.run(call); assert.equal(call.analysisState.status, 'completed');
});
