const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
const { ReportService } = require('../src/services/report.service');
const { validateReport } = require('../src/services/report-input');

const body = () => ({ requestId: randomUUID(), phone: '0900000000', latitude: '20.9', longitude: '106.1', accuracy: '12', capturedAt: String(Date.now()), note: 'Tin báo kiểm thử' });
async function setup(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'report-service-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const rows = new Map();
  const repository = {
    findByKey: async key => rows.get(key.toString('hex')),
    create: async (report, key, fingerprint, filename) => {
      const name = key.toString('hex');
      if (rows.has(name)) throw Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' });
      const row = { id: String(rows.size + 1), trang_thai: 'cho_xac_minh', ngay_tao: new Date(), noi_dung_bam: fingerprint, filename, report };
      rows.set(name, row);
      return row;
    },
  };
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#aa6633' } }).png().toBuffer();
  return { service: new ReportService(repository, directory, () => ({ method: 'mock', checkedAt: new Date() })), rows, directory, file: { buffer: image } };
}

test('validates public report fields, coordinate ranges, phone and GPS accuracy', () => {
  assert.equal(validateReport(body()).phone, '0900000000');
  for (const patch of [{ phone: '' }, { phone: 'abc' }, { latitude: '91' }, { longitude: '-181' }, { accuracy: '201' }, { accuracy: '' }, { capturedAt: String(Date.now() + 60000) }, { requestId: '../path' }, { note: 'x'.repeat(501) }, { locationText: 'x'.repeat(301) }, { latitude: [] }]) {
    assert.throws(() => validateReport({ ...body(), ...patch }), { statusCode: 400 });
  }
  const weakGps = validateReport({ ...body(), accuracy: '450', locationText: '  Cổng chợ Bến Thành  ' });
  assert.equal(weakGps.accuracy, 450);
  assert.equal(weakGps.locationText, 'Cổng chợ Bến Thành');
  const addressOnly = validateReport({ requestId: randomUUID(), phone: '0900000000', locationText: 'Số 12 ngõ 45 Cầu Giấy', note: 'Chó bị thương' });
  assert.equal(addressOnly.latitude, null);
  assert.equal(addressOnly.longitude, null);
  assert.equal(addressOnly.accuracy, null);
  assert.equal(addressOnly.capturedAt, null);
  assert.equal(addressOnly.locationText, 'Số 12 ngõ 45 Cầu Giấy');
  assert.throws(() => validateReport({ requestId: randomUUID(), phone: '0900000000', note: 'Thiếu cả GPS lẫn địa chỉ' }), { statusCode: 400 });
});
test('saves a real normalized JPEG and returns a receipt without private data', async t => {
  const { service, file, rows, directory } = await setup(t);
  const receipt = await service.submit(body(), file);
  assert.equal(receipt.code, 'TB-1');
  assert.equal(receipt.status, 'cho_xac_minh');
  assert.equal(receipt.phone, undefined);
  const row = [...rows.values()][0];
  assert.equal((await sharp(await fs.readFile(path.join(directory, row.filename))).metadata()).format, 'jpeg');
});
test('retry returns same receipt; changed content with same key is rejected', async t => {
  const { service, file, rows } = await setup(t);
  const input = body();
  assert.deepEqual(await service.submit(input, file), await service.submit(input, file));
  assert.equal(rows.size, 1);
  await assert.rejects(service.submit({ ...input, note: 'Nội dung khác' }, file), { statusCode: 409 });
});
test('concurrent identical requests store one report and remove duplicate file', async t => {
  const { service, file, rows, directory } = await setup(t);
  const input = body();
  const receipts = await Promise.all([service.submit(input, file), service.submit(input, file)]);
  assert.equal(receipts[0].id, receipts[1].id);
  assert.equal(rows.size, 1);
  assert.equal((await fs.readdir(directory)).length, 1);
});
test('rejects missing, fake image bytes and old location without saving a report', async t => {
  const { service, file, rows } = await setup(t);
  await assert.rejects(service.submit(body(), null), { statusCode: 400 });
  await assert.rejects(service.submit(body(), { buffer: Buffer.from('<svg>fake</svg>') }), { statusCode: 400 });
  await assert.rejects(service.submit({ ...body(), capturedAt: String(Date.now() - 3600000) }, file), { statusCode: 400 });
  assert.equal(rows.size, 0);
});
test('HTTP endpoint protects report data and bounds multipart uploads', async t => {
  const { phoneOtp } = require('../src/services/phone-otp.service');
  phoneOtp.mode = 'mock'; phoneOtp.environment = 'development'; phoneOtp.secret = 'test-phone-secret-'.repeat(4);
  t.after(() => { phoneOtp.mode = 'disabled'; phoneOtp.challenges.clear(); phoneOtp.phones.clear(); });
  const app = require('../src/app');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/reports`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(`${url}/1/photo`)).status, 401);
  assert.equal((await fetch(`${url}/1/audio`)).status, 401);
  assert.equal((await fetch(`${url}/1/analyze-audio`, { method: 'POST' })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  const otpUrl = url.replace('/reports', '/phone-otp');
  const challenge = await (await fetch(`${otpUrl}/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '0900000000' }) })).json();
  const checked = await (await fetch(`${otpUrl}/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeId: challenge.data.challengeId, code: challenge.data.demoCode }) })).json();
  assert.equal(checked.data.method, 'mock');
  const form = new FormData();
  form.append('photo', new Blob([Buffer.alloc(5 * 1024 * 1024 + 1)], { type: 'image/jpeg' }), 'large.jpg');
  const response = await fetch(url, { method: 'POST', headers: { 'X-Phone-Verification': checked.data.token }, body: form });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /5 MB/);
});

test('offline intake preserves old scene coordinates, accepts audio and never claims phone verification', async t => {
  const { service, file, rows, directory } = await setup(t);
  service.verifyPhone = () => { throw new Error('SMS must not be used'); };
  const input = { ...body(), capturedAt: String(Date.now() - 86400000), audioConsent: 'false' };
  const audio = { buffer: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(50)]), mimetype: 'audio/webm' };
  const receipt = await service.submit(input, file, null, { intake: true, audio });
  assert.equal(receipt.phoneVerification, null);
  assert.equal([...rows.values()][0].report.capturedAt, Number(input.capturedAt));
  assert.equal([...rows.values()][0].report.audioConsent, false);
  assert.ok((await fs.readdir(directory)).some(name => name.endsWith('.webm')));
  assert.deepEqual(await service.submit(input, file, null, { intake: true, audio }), receipt);
  await assert.rejects(service.submit(input, file, null, { intake: true, audio: { ...audio, buffer: Buffer.concat([audio.buffer, Buffer.from('different')]) } }), { statusCode: 409 });
  await assert.rejects(service.submit({ ...input, requestId: randomUUID() }, file, null, { intake: true, audio: { buffer: Buffer.from('fake audio data'), mimetype: 'audio/webm' } }), { statusCode: 400 });
});
