const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

async function client(t) {
  const previous = global.Audio;
  global.Audio = class { pause() {} };
  t.after(() => { if (previous === undefined) delete global.Audio; else global.Audio = previous; });
  const source = await fs.readFile(path.join(__dirname, '../public/voice/peer.js'), 'utf8');
  return (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).VoicePeer;
}
test('plain-text 429 becomes a readable retry message instead of a JSON parsing error', async t => {
  const VoicePeer = await client(t);
  t.mock.method(global, 'fetch', async () => new Response('Too many requests, please try again later.', { status: 429, headers: { 'Retry-After': '120' } }));
  await assert.rejects(new VoicePeer().request('/calls', {}), /2 phút/);
});
test('proxy HTML failures become a readable service error', async t => {
  const VoicePeer = await client(t);
  t.mock.method(global, 'fetch', async () => new Response('<html>Service unavailable</html>', { status: 503 }));
  await assert.rejects(new VoicePeer().request('/config'), /Máy chủ/);
});
test('short phone number is rejected before requesting microphone or backend', async t => {
  const VoicePeer = await client(t);
  let calls = 0;
  t.mock.method(global, 'fetch', async () => { calls++; throw new Error('Should not fetch'); });
  await assert.rejects(new VoicePeer().call({ name: 'Thử', phone: '123', consent: true }), /8 đến 15 chữ số/);
  assert.equal(calls, 0);
});
