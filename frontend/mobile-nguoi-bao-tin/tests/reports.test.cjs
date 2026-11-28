const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(fetcher, platform = 'web', fileClass = class {}, runtime = {}) {
  const output = ts.transpileModule(fs.readFileSync(require.resolve('../src/reports.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(output, { module: mod, exports: mod.exports, require: name => name === 'react-native' ? { Platform: { OS: platform } } : name === 'expo-file-system' ? { File: fileClass } : { API_URL: 'http://localhost:5000/api' }, fetch: fetcher, FormData, Blob, AbortController, setTimeout, clearTimeout, ...runtime });
  return mod.exports;
}
const draft = { requestId: 'e6cae8c6-367b-4cbb-8acb-898045126af9', photo: 'blob:photo', phone: '0900000000', latitude: 20.9, longitude: 106.1, accuracy: 10, capturedAt: Date.now(), note: 'Một chú chó', verificationToken: 'test-proof' };
const receipt = { id: '10', code: 'TB-10', status: 'cho_xac_minh', createdAt: new Date().toISOString() };

test('native upload sends actual photo bytes instead of the unsupported RN URI part', async () => {
  let sent = false;
  const bytes = new Uint8Array([255, 216, 255, 217]);
  // Run the installed SDK serializer too: a browser-only test missed this incompatibility.
  const expoSource = require('node:path').join(require.resolve('expo/package.json'), '..', 'src/winter/fetch/convertFormData.ts');
  const serializerModule = { exports: {} };
  const serializerCode = ts.transpileModule(fs.readFileSync(expoSource, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(serializerCode, { module: serializerModule, exports: serializerModule.exports, Blob, Uint8Array, TextEncoder, require: () => ({ blobToArrayBufferAsync: blob => blob.arrayBuffer() }) });
  const encode = serializerModule.exports.convertFormDataAsync;
  await assert.rejects(encode({ entries: () => [['photo', { uri: 'file:///cache/photo.jpg', type: 'image/jpeg', name: 'hien-truong.jpg' }]] }), /Unsupported FormDataPart/);
  class NativeBlob extends Blob {
    constructor(parts, options) {
      if (parts.some(part => part instanceof ArrayBuffer || ArrayBuffer.isView(part))) throw new Error("Creating blobs from ArrayBuffer is not supported");
      super(parts, options);
    }
  }
  class NativeFormData { _parts = []; }
  const formModule = { exports: {} };
  const formSource = require('node:path').join(require.resolve('expo/package.json'), '..', 'src/winter/FormData.ts');
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(formSource, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: formModule, exports: formModule.exports, Blob: NativeBlob });
  formModule.exports.installFormDataPatch(NativeFormData);
  class LocalFile {
    constructor(uri) {
      assert.ok(['file:///cache/photo.jpg', 'file:///documents/recording.m4a'].includes(uri));
      if (uri.endsWith('.m4a')) { this.name = 'recording.m4a'; this.type = 'audio/mp4'; }
    }
    exists = true; size = bytes.length; name = 'photo.jpg'; type = 'image/jpeg';
    async bytes() { return bytes; }
    async arrayBuffer() { throw new Error('Do not create an RN Blob from ArrayBuffer'); }
  }
  const api = load(async (url, options) => {
    const intake = url.endsWith('/intake');
    assert.equal(url, 'http://localhost:5000/api/reports' + (intake ? '/intake' : ''));
    assert.equal(options.headers['X-Phone-Verification'], intake ? undefined : draft.verificationToken);
    const multipart = await encode(options.body);
    assert.ok(multipart.body.length > bytes.length);
    assert.match(new TextDecoder().decode(multipart.body), /filename="photo.jpg"/);
    const encoded = new Response(multipart.body, { headers: { 'Content-Type': `multipart/form-data; boundary=${multipart.boundary}` } });
    const parts = await encoded.formData();
    const photo = parts.get('photo');
    assert.equal(photo.name, 'photo.jpg');
    assert.equal(photo.type, 'image/jpeg');
    assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), bytes);
    assert.equal(parts.get('requestId'), draft.requestId);
    if (intake) {
      assert.equal(parts.get('audio').name, 'recording.m4a');
      assert.equal(parts.get('audio').type, 'audio/mp4');
      assert.deepEqual(new Uint8Array(await parts.get('audio').arrayBuffer()), bytes);
      assert.equal(parts.get('audioConsent'), 'false');
    }
    sent = true;
    return Response.json({ success: true, data: receipt }, { status: 201 });
  }, 'android', LocalFile, { FormData: NativeFormData, Blob: NativeBlob });
  assert.equal((await api.submitReport({ ...draft, photo: 'file:///cache/photo.jpg' })).code, receipt.code);
  assert.equal(sent, true);
  const saved = await api.submitReport({ ...draft, photo: 'file:///cache/photo.jpg', intake: true, verificationToken: undefined, audio: { uri: 'file:///documents/recording.m4a', mime: 'audio/mp4', durationMs: 1000 } });
  assert.equal(saved.trackingKey, draft.requestId);
});

test('unreadable native photo fails before sending and is not reported as uncertain delivery', async () => {
  for (const fileClass of [class { exists = false; }, class { exists = true; size = 1; async bytes() { throw new Error('file missing'); } }]) {
    let sent = false;
    const api = load(async () => { sent = true; }, 'android', fileClass);
    await assert.rejects(api.submitReport(draft), error => error.uncertain === false && /ảnh/.test(error.message));
    assert.equal(sent, false);
  }
});
test('requires fresh reasonably accurate GPS and a usable contact number', () => {
  const api = load();
  const now = Date.now();
  assert.equal(api.locationIsUsable({ timestamp: now, coords: { accuracy: 10 } }, now), true);
  for (const position of [{ timestamp: now, coords: { accuracy: null } }, { timestamp: now, coords: { accuracy: 201 } }, { timestamp: now - 300001, coords: { accuracy: 10 } }]) assert.equal(api.locationIsUsable(position, now), false);
  assert.equal(api.phoneIsValid('090 000 0000'), true);
  assert.equal(api.phoneIsValid('abc'), false);
});
test('multipart submission includes image and stable request key; validates actual receipt', async () => {
  const submissions = [];
  const api = load(async (url, options) => {
    if (url === 'blob:photo') return new Response(new Blob(['image']));
    submissions.push(options.body);
    return Response.json({ success: true, data: receipt }, { status: 201 });
  });
  const first = await api.submitReport(draft);
  const retry = await api.submitReport(draft);
  assert.equal(first.code, receipt.code);
  assert.equal(first.id, retry.id);
  assert.equal(submissions[0].get('requestId'), submissions[1].get('requestId'));
  assert.equal(submissions[0].get('photo').name, 'hien-truong.jpg');
  const addressOnly = await api.submitReport({ requestId: draft.requestId, photo: draft.photo, phone: draft.phone, locationText: 'Số 12 ngõ 45 Cầu Giấy', note: draft.note, intake: true });
  assert.equal(addressOnly.code, receipt.code);
  assert.equal(submissions[2].get('locationText'), 'Số 12 ngõ 45 Cầu Giấy');
  assert.equal(submissions[2].get('latitude'), null);
});
test('network failure keeps delivery uncertain so caller retries the same draft', async () => {
  const api = load(async url => {
    if (url === 'blob:photo') return new Response(new Blob(['image']));
    throw new TypeError('network failed');
  });
  await assert.rejects(api.submitReport(draft), error => error.uncertain === true);
});
test('validation rejection is definite; malformed success must not show a receipt', async () => {
  for (const [response, uncertain] of [[Response.json({ message: 'Vị trí cũ' }, { status: 400 }), false], [Response.json({ success: true, data: {} }), true]]) {
    const api = load(async url => url === 'blob:photo' ? new Response(new Blob(['image'])) : response);
    await assert.rejects(api.submitReport(draft), error => error.uncertain === uncertain);
  }
});
test('phone verification rejection is identifiable so draft can be retried after OTP', async () => {
  const api = load(async url => url === 'blob:photo' ? new Response(new Blob(['image'])) : Response.json({ code: 'PHONE_VERIFICATION_REQUIRED', message: 'OTP hết hạn' }, { status: 401 }));
  await assert.rejects(api.submitReport(draft), error => error.code === 'PHONE_VERIFICATION_REQUIRED' && error.uncertain === false);
  assert.equal(api.canonicalPhone('090 000 0000'), '+84900000000');
});
