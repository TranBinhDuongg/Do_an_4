const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { PhoneOtpService, canonicalPhone } = require('../src/services/phone-otp.service');
const secret = 'phone-verification-test-secret-'.repeat(3);
const demo = options => new PhoneOtpService({ mode: 'mock', environment: 'development', secret, ...options });
test('canonicalizes Vietnamese numbers; rejects malformed phone values', () => {
  assert.equal(canonicalPhone('090 000 0000'), '+84900000000');
  assert.equal(canonicalPhone('+84900000000'), '+84900000000');
  for (const phone of [null, [], 'abc', '0900', '0+900000000']) assert.throws(() => canonicalPhone(phone), { statusCode: 400 });
});
test('mock is explicit, code is single-use and token is bound to phone and purpose', async () => {
  const service = demo();
  const challenge = await service.start('0900000000');
  assert.equal(challenge.mode, 'mock');
  assert.match(challenge.demoCode, /^[0-9]{6}$/);
  await assert.rejects(service.check(challenge.challengeId, challenge.demoCode === '000000' ? '111111' : '000000'), { statusCode: 400 });
  const grant = await service.check(challenge.challengeId, challenge.demoCode);
  assert.equal(service.verifyGrant(grant.token, '0900000000').method, 'mock');
  assert.throws(() => service.verifyGrant(grant.token, '0911111111'), { statusCode: 401 });
  assert.throws(() => service.verifyGrant(grant.token + 'x', '0900000000'), { statusCode: 401 });
  assert.throws(() => service.verifyGrant(jwt.sign({ phone: grant.phone, method: 'sms', checkedAt: Date.now() }, secret, { audience: 'wrong-purpose' }), grant.phone), { statusCode: 401 });
  await assert.rejects(service.check(challenge.challengeId, challenge.demoCode), { statusCode: 400 });
});
test('mock is impossible in production; missing provider fails closed', async () => {
  for (const service of [demo({ environment: 'production' }), new PhoneOtpService({ secret, mode: 'disabled' })]) {
    await assert.rejects(service.start('0900000000'), { statusCode: 503 });
    assert.throws(() => service.verifyGrant('fake', '0900000000'), { statusCode: 401 });
  }
});
test('expires challenges and grants; enforces resend cooldown and attempt limits', async () => {
  let now = Date.now();
  const service = demo({ now: () => now });
  const first = await service.start('0900000000');
  await assert.rejects(service.start('+84900000000'), { statusCode: 429 });
  for (let i = 0; i < 5; i++) await assert.rejects(service.check(first.challengeId, '000000'), { statusCode: 400 });
  await assert.rejects(service.check(first.challengeId, first.demoCode), { statusCode: 429 });
  now += 61000;
  const second = await service.start('0900000000');
  await assert.rejects(service.check(first.challengeId, first.demoCode), { statusCode: 400 });
  const grant = await service.check(second.challengeId, second.demoCode);
  now += 1800001;
  assert.throws(() => service.verifyGrant(grant.token, '0900000000'), { statusCode: 401 });
  const third = await service.start('0900000000');
  now += 300001;
  await assert.rejects(service.check(third.challengeId, third.demoCode), { statusCode: 400 });
});
test('real SMS adapter never exposes a code and requires provider approval', async () => {
  const calls = [];
  const service = demo({ mode: 'twilio', environment: 'production', account: 'AC' + 'a'.repeat(32), authToken: 'fake-test-only', serviceId: 'VA' + 'b'.repeat(32), fetch: async (url, options) => {
    calls.push({ url, body: options.body });
    return Response.json(url.endsWith('/Verifications') ? { status: 'pending', sid: 'VE' + 'c'.repeat(32) } : { status: 'approved' });
  } });
  const challenge = await service.start('0900000000');
  assert.equal(challenge.demoCode, undefined);
  const grant = await service.check(challenge.challengeId, '123456');
  assert.equal(service.verifyGrant(grant.token, '0900000000').method, 'sms');
  assert.equal(calls[0].body.get('To'), '+84900000000');
  assert.equal(calls[1].body.get('VerificationSid'), 'VE' + 'c'.repeat(32));
});
