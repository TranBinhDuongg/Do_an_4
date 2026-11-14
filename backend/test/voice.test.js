const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { VoiceService } = require('../src/services/voice.service');
const { createVoiceRouter } = require('../src/routes/voice.routes');
const { analyzeRecording } = require('../src/services/voice-analysis');

async function fixture(t, options) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-test-'));
  const service = new VoiceService(directory, options); await service.ready;
  const dispatcherAuth = (req, res, next) => {
    const token = req.get('Authorization');
    if (!['Bearer alice', 'Bearer bob'].includes(token)) return next(Object.assign(new Error('Unauthorized'), { statusCode: 401 }));
    req.user = { id: token.slice(7), name: token.slice(7) }; next();
  };
  const createdReports = [];
  const createReport = async (payload, user) => {
    const id = String(100 + createdReports.length + 1);
    const report = { id, code: `TB-${id}`, rescue: payload.openCase ? { id: String(200 + createdReports.length + 1), status: 'cho_phan_cong' } : null, payload, actor: user.id };
    createdReports.push(report);
    return report;
  };
  const app = express(); app.use(express.json());
  app.use('/voice', createVoiceRouter({ service, dispatcherAuth, analyze: async () => ({ transcript: 'Một chó ở chợ', draft: { title: 'Chó bị thương' } }), createReport }));
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/voice`;
  const request = async (url, body, headers = {}, method) => {
    const response = await fetch(base + url, { method: method || (body ? 'POST' : 'GET'), headers: { ...headers, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body ? body instanceof FormData ? body : JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  };
  return { service, directory, request, base, createdReports };
}
const details = { name: 'Người thử', phone: '0900000000', consent: true };
const alice = { Authorization: 'Bearer alice' };
const bob = { Authorization: 'Bearer bob' };

test('invalid forms do not exhaust successful-call allowance and throttling always returns JSON', async t => {
  const { request, base } = await fixture(t);
  for (let i = 0; i < 15; i++) assert.equal((await request('/calls', { ...details, phone: '123' })).status, 400);
  assert.equal((await request('/calls', details)).status, 201);
  for (let i = 0; i < 44; i++) assert.equal((await request('/calls', { ...details, consent: false })).status, 400);
  const response = await fetch(`${base}/calls`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details) });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).success, false);
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
});

test('successful-call throttle still limits repeated valid calls', async t => {
  const { request } = await fixture(t);
  for (let i = 0; i < 10; i++) {
    const created = await request('/calls', details); assert.equal(created.status, 201);
    await request(`/calls/${created.body.data.id}/end`, {}, { 'X-Call-Token': created.body.data.token });
  }
  const rejected = await request('/calls', details);
  assert.equal(rejected.status, 429); assert.equal(rejected.body.success, false);
  assert.match(rejected.body.message, /chờ/);
});

test('HTTP call lifecycle protects caller tokens and prevents double acceptance', async t => {
  const { request, service } = await fixture(t);
  assert.equal((await request('/calls', { ...details, consent: false })).status, 400);
  const created = await request('/calls', details); assert.equal(created.status, 201);
  const call = created.body.data;
  const caller = { 'X-Call-Token': call.token };
  assert.equal((await request('/calls')).status, 401);
  assert.equal((await request(`/calls/${call.id}`)).status, 403);
  assert.equal((await request(`/calls/${call.id}`, null, { 'X-Call-Token': 'wrong' })).status, 403);
  const listed = await request('/calls', null, alice);
  assert.equal(listed.body.data.length, 1);
  assert.equal(JSON.stringify(listed.body).includes(call.token), false);
  assert.equal('callerKey' in listed.body.data[0], false);
  assert.equal((await request(`/calls/${call.id}/signals`, { type: 'offer', sdp: 'test-offer' }, caller)).status, 200);
  assert.equal((await request(`/calls/${call.id}/claim`, {}, caller)).status, 401);
  const claims = await Promise.all([request(`/calls/${call.id}/claim`, {}, alice), request(`/calls/${call.id}/claim`, {}, bob)]);
  assert.deepEqual(claims.map(result => result.status).sort(), [200, 409]);
  const owner = claims[0].status === 200 ? alice : bob;
  const other = claims[0].status === 200 ? bob : alice;
  assert.equal((await request(`/calls/${call.id}/signals`, { type: 'answer', sdp: 'no' }, other)).status, 403);
  const events = await request(`/calls/${call.id}?after=0`, null, owner);
  assert.equal(events.body.data.signals[0].payload.sdp, 'test-offer');
  assert.equal((await request(`/calls/${call.id}/signals`, { type: 'answer', sdp: 'test-answer' }, owner)).status, 200);
  assert.equal((await request(`/calls/${call.id}?after=1`, null, caller)).body.data.signals[0].payload.sdp, 'test-answer');
  assert.equal((await request(`/calls/${call.id}/recording`, null, caller)).status, 401);
  assert.equal((await request(`/calls/${call.id}/end`, {}, caller)).status, 200);
  assert.equal((await request(`/calls/${call.id}/signals`, { type: 'ice', candidate: {} }, caller)).status, 409);
  assert.equal(service.get(call.id).status, 'ended');
});

test('recording, reviewed intake and history survive restart; fake audio is rejected', async t => {
  const { request, service, directory, base, createdReports } = await fixture(t);
  const call = (await request('/calls', details)).body.data;
  await request(`/calls/${call.id}/claim`, {}, alice);
  await request(`/calls/${call.id}/end`, {}, alice);
  const fake = new FormData(); fake.append('recording', new Blob(['not-audio'], { type: 'audio/webm' }), 'fake.webm');
  assert.equal((await request(`/calls/${call.id}/recording`, fake, alice)).status, 400);
  const form = new FormData(); form.append('recording', new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: 'audio/webm' }), 'test.webm');
  assert.equal((await request(`/calls/${call.id}/recording`, form, alice)).status, 200);
  const response = await fetch(`${base}/calls/${call.id}/recording`, { headers: alice });
  assert.equal(response.status, 200); assert.equal((await response.arrayBuffer()).byteLength, 7);
  assert.equal((await request(`/calls/${call.id}/analyze`, {}, bob)).status, 403);
  assert.equal((await request(`/calls/${call.id}/analyze`, {}, alice)).body.data.transcript, 'Một chó ở chợ');
  assert.equal((await request(`/calls/${call.id}/intake`, { title: 'missing fields' }, alice)).status, 400);
  const draft = { title: 'Chó bị thương', reporter: 'Người thử', phone: '0900000000', location: 'Chợ X', animal: '1 chó', description: 'Bị thương ở chân', priority: 'Cao' };
  const saved = await request(`/calls/${call.id}/intake`, draft, alice); assert.equal(saved.status, 200);
  assert.equal(saved.body.data.reportId, '101');
  assert.equal(saved.body.data.reportCode, 'TB-101');
  assert.equal(createdReports.length, 1);
  assert.equal(createdReports[0].payload.source, 'cuoc_goi_internet');
  assert.equal(createdReports[0].payload.callId, call.id);
  assert.equal(createdReports[0].payload.priority, 'cao');
  assert.equal(createdReports[0].payload.locationText, 'Chợ X');
  const replay = await request(`/calls/${call.id}/intake`, draft, alice); assert.equal(replay.body.data.id, saved.body.data.id);
  assert.equal(replay.body.data.reportCode, 'TB-101');
  assert.equal(createdReports.length, 1);
  const restored = new VoiceService(directory); await restored.ready;
  assert.equal(restored.get(call.id).intake.location, 'Chợ X'); assert.equal(restored.get(call.id).recording.size, 7);
  assert.equal(restored.get(call.id).intake.reportCode, 'TB-101');
  assert.equal(restored.get(call.id).analysis.transcript, 'Một chó ở chợ');
  assert.equal(service.get(call.id).intake.reviewedBy, 'alice');
});

test('unanswered calls expire and restarting ends live sessions', async t => {
  const { service, directory } = await fixture(t);
  const call = await service.create(details);
  service.get(call.id).createdAt = new Date(Date.now() - 91000).toISOString(); service.expire();
  assert.equal(service.get(call.id).status, 'ended');
  const next = await service.create(details); await service.claim(service.get(next.id), { id: 'alice' });
  const restored = new VoiceService(directory); await restored.ready;
  assert.equal(restored.get(next.id).status, 'ended');
  await Promise.all(service.writes.values());
});

test('queued metadata writes keep the latest revision and omit SDP from disk', async t => {
  const { service, directory } = await fixture(t);
  const created = await service.create(details); const call = service.get(created.id);
  service.signal(call, 'caller', { type: 'offer', sdp: 'private-sdp' });
  const first = service.save(call);
  call.status = 'ended'; call.endedAt = new Date().toISOString(); const last = service.save(call);
  await Promise.all([first, last]);
  const saved = JSON.parse(await fs.readFile(path.join(directory, `${call.id}.json`), 'utf8'));
  assert.equal(saved.status, 'ended'); assert.deepEqual(saved.signals, []);
});

test('missing AI key is reported explicitly instead of inventing a transcript', async () => {
  const previous = process.env.OPENAI_API_KEY, provider = process.env.VOICE_AI_PROVIDER; delete process.env.OPENAI_API_KEY; process.env.VOICE_AI_PROVIDER = 'openai';
  try { await assert.rejects(analyzeRecording(Buffer.from('test'), 'audio/webm'), { statusCode: 503 }); }
  finally { if (previous !== undefined) process.env.OPENAI_API_KEY = previous; if (provider !== undefined) process.env.VOICE_AI_PROVIDER = provider; else delete process.env.VOICE_AI_PROVIDER; }
});

const session = (sessionId, ready = true) => ({ sessionId: sessionId.padEnd(16, '-'), ready });
const person = id => ({ id, name: id });

test('auto routing considers every ready user, excludes paused users, and reserves distinct people', async t => {
  const { service } = await fixture(t, { choose: length => length - 1 });
  service.heartbeat(person('alice'), session('alice'));
  service.heartbeat(person('bob'), session('bob'));
  service.heartbeat(person('charlie'), session('charlie', false));
  const first = await service.create(details);
  assert.equal(first.assignment.dispatcherId, 'bob'); // Not fixed to the first registered account.
  const second = await service.create(details);
  assert.equal(second.assignment.dispatcherId, 'alice');
  const third = await service.create(details);
  assert.equal(third.assignment, null);
  service.heartbeat(person('charlie'), session('charlie'));
  assert.equal(service.view(service.get(third.id)).assignment.dispatcherId, 'charlie');
  await Promise.all(service.writes.values());
});

test('any free dispatcher can take over; routing excludes the busy account and redistributes its offers', async t => {
  const { service } = await fixture(t, { choose: () => 0 });
  service.heartbeat(person('alice'), session('alice'));
  service.heartbeat(person('bob'), session('bob'));
  const first = await service.create(details);
  const second = await service.create(details);
  assert.equal(first.assignment.dispatcherId, 'alice');
  await service.claim(service.get(first.id), person('bob'));
  assert.equal(service.get(first.id).dispatcherId, 'bob');
  assert.equal(service.view(service.get(first.id)).assignment, null);
  assert.equal(service.view(service.get(second.id)).assignment.dispatcherId, 'alice');
  const third = await service.create(details);
  assert.equal(third.assignment, null);
  await assert.rejects(service.claim(service.get(second.id), person('bob')), { statusCode: 409 });
  await service.end(service.get(first.id));
  assert.equal(service.view(service.get(third.id)).assignment.dispatcherId, 'bob');
});

test('unanswered offers rotate after 15 seconds and offline/paused users are removed', async t => {
  let clock = Date.now();
  const { service } = await fixture(t, { now: () => clock, choose: () => 0 });
  service.heartbeat(person('alice'), session('alice'));
  service.heartbeat(person('bob'), session('bob'));
  const call = await service.create(details);
  assert.equal(call.assignment.dispatcherId, 'alice');
  clock += 14000;
  service.heartbeat(person('alice'), session('alice'));
  service.heartbeat(person('bob'), session('bob'));
  clock += 1001; service.distribute();
  assert.equal(service.view(service.get(call.id)).assignment.dispatcherId, 'bob');
  service.heartbeat(person('bob'), session('bob', false));
  assert.equal(service.view(service.get(call.id)).assignment.dispatcherId, 'alice');
  clock += 15000; service.distribute();
  assert.equal(service.view(service.get(call.id)).assignment, null);
  assert.equal(service.presence.size, 0);
});

test('multiple tabs for the same user never count as multiple free dispatchers', async t => {
  const { service } = await fixture(t, { choose: () => 0 });
  service.heartbeat(person('alice'), session('tab-one'));
  service.heartbeat(person('alice'), session('tab-two'));
  const first = await service.create(details);
  const second = await service.create(details);
  assert.equal(first.assignment.dispatcherId, 'alice');
  assert.equal(second.assignment, null);
  service.heartbeat(person('alice'), session('tab-one', false));
  assert.equal(service.view(service.get(first.id)).assignment.dispatcherId, 'alice');
  service.heartbeat(person('alice'), session('tab-two', false));
  assert.equal(service.view(service.get(first.id)).assignment, null);
});

test('presence API requires dispatcher auth and validates readiness', async t => {
  const { request } = await fixture(t);
  assert.equal((await request('/presence', session('browser-tab'))).status, 401);
  assert.equal((await request('/presence', { sessionId: 'short', ready: true }, alice)).status, 400);
  assert.equal((await request('/presence', { sessionId: 'browser-tab-00000', ready: 'true' }, alice)).status, 400);
  assert.equal((await request('/presence', session('browser-tab'), alice)).status, 200);
  const call = (await request('/calls', details)).body.data;
  assert.equal(call.assignment.dispatcherId, 'alice');
  await request('/presence', session('browser-tab', false), alice);
  assert.equal((await request('/calls', null, alice)).body.data[0].assignment, null);
});
