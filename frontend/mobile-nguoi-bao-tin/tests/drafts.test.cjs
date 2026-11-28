const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, dependencies = {}, globals = {}) {
  const output = ts.transpileModule(fs.readFileSync(require.resolve('../src/' + file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => {
    if (!(name in dependencies)) throw new Error('Unexpected dependency ' + name);
    return dependencies[name];
  }, ...globals });
  return module.exports;
}
const model = load('report-composer.ts');
const receipt = { id: '12', code: 'TB-12', status: 'cho_xac_minh', createdAt: new Date().toISOString(), phoneVerification: 'mock' };
function fixture() {
  const draft = { ...model.emptyDraft('090 000 0000'), photo: 'file:///documents/reporter-draft/photo.jpg', animal: 'Chó', situation: 'Mắc kẹt', note: ' Gần cổng sau ', position: { timestamp: Date.now(), coords: { latitude: 21, longitude: 106, accuracy: 15 } } };
  draft.pending = { requestId: 'e6cae8c6-367b-4cbb-8acb-898045126af9', photo: draft.photo, phone: '0900000000', latitude: 21, longitude: 106, accuracy: 15, capturedAt: draft.position.timestamp, note: model.composeNote(draft) };
  return draft;
}
test('quick choices are included in the submitted description and required information stays enforced', () => {
  const draft = fixture();
  assert.equal(model.composeNote(draft), 'Chó · Mắc kẹt · Gần cổng sau');
  assert.equal(Object.keys(model.detailsIssues(draft)).length, 0);
  for (const [patch, field] of [[{ photo: undefined }, 'photo'], [{ phone: '123' }, 'phone'], [{ position: undefined }, 'position'], [{ note: 'x'.repeat(500) }, 'note']]) {
    assert.ok(model.detailsIssues({ ...draft, ...patch })[field]);
  }
  for (const accuracy of [null, 201, NaN, -1]) assert.ok(model.detailsIssues({ ...draft, position: { ...draft.position, coords: { ...draft.position.coords, accuracy } } }).position);
  // Weak GPS (> 200 m) or missing GPS is allowed once locationText is provided.
  const weakWithAddress = { ...draft, locationText: 'Ngõ 12 đường Láng, gần cổng chợ', position: { ...draft.position, coords: { ...draft.position.coords, accuracy: 450 } } };
  assert.equal(Object.keys(model.detailsIssues(weakWithAddress)).length, 0);
  const addressOnly = { ...draft, locationText: 'Trước cổng số 2 công viên', position: undefined, pending: undefined };
  assert.equal(Object.keys(model.detailsIssues(addressOnly)).length, 0);
  assert.ok(model.detailsIssues({ ...addressOnly, locationText: 'x'.repeat(301) }).locationText);
  const pendingAddressOnly = {
    ...addressOnly,
    pending: { requestId: 'e6cae8c6-367b-4cbb-8acb-898045126af9', photo: addressOnly.photo, phone: '0900000000', locationText: 'Trước cổng số 2 công viên', note: model.composeNote(addressOnly), intake: true },
  };
  const restoredAddressOnly = model.readDraft(JSON.parse(JSON.stringify(model.serializableDraft(pendingAddressOnly))));
  assert.equal(restoredAddressOnly.locationText, 'Trước cổng số 2 công viên');
  assert.equal(restoredAddressOnly.pending.locationText, 'Trước cổng số 2 công viên');
  assert.equal(restoredAddressOnly.pending.latitude, undefined);
});
test('restart keeps the scene location and exact pending request for delayed offline submissions', () => {
  const draft = fixture();
  draft.position.timestamp -= 600000;
  draft.pending.capturedAt = draft.position.timestamp;
  const restored = model.readDraft(JSON.parse(JSON.stringify(model.serializableDraft(draft))));
  assert.equal(restored.pending.requestId, draft.pending.requestId);
  assert.equal(restored.pending.capturedAt, draft.pending.capturedAt);
  assert.equal(restored.pending.note, draft.pending.note);
  assert.equal(model.detailsIssues(restored).position, undefined);
  assert.throws(() => model.readDraft({ ...draft, note: 'Changed after sending' }), /khớp/);
  assert.throws(() => model.readDraft({ ...draft, receipt }), /hợp lệ/);
});
test('persistence excludes OTP credentials and snapshots nested metadata instead of retaining mutable references', () => {
  const draft = fixture();
  draft.verificationToken = 'secret';
  draft.pending.verificationToken = 'secret';
  draft.position.coords.token = 'secret';
  draft.receipt = { ...receipt, token: 'secret' };
  const snapshot = model.serializableDraft(draft);
  assert.equal(JSON.stringify(snapshot).includes('secret'), false);
  draft.position.coords.latitude = 22;
  draft.receipt.code = 'changed';
  assert.equal(snapshot.position.coords.latitude, 21);
  assert.equal(snapshot.receipt.code, 'TB-12');
});
test('queued writes preserve the receipt after a slow autosave; a failed save does not stop later operations', async () => {
  let release, stored;
  let calls = 0;
  const api = load('draft-persistence.ts', { './report-composer': model, './draft-storage': {
    saveDraft: async value => { if (calls++ === 0) await new Promise(resolve => { release = resolve; }); stored = value; },
    clearDraft: async () => { stored = undefined; },
  } });
  const old = fixture();
  const first = api.saveDraft(old);
  const second = api.saveDraft({ ...old, pending: undefined, photo: undefined, position: undefined, receipt });
  old.position.coords.latitude = 35;
  await new Promise(resolve => setImmediate(resolve));
  release(); await Promise.all([first, second]);
  assert.equal(stored.receipt.code, receipt.code);
  assert.equal(stored.pending, undefined);
  await api.clearDraft(); assert.equal(stored, undefined);
  let failed = true;
  const recovery = load('draft-persistence.ts', { './report-composer': model, './draft-storage': {
    saveDraft: async () => { if (failed) { failed = false; throw new Error('disk full'); } return 'saved'; },
  } });
  await assert.rejects(recovery.saveDraft(fixture()), /disk full/);
  assert.equal(await recovery.saveDraft(fixture()), 'saved');
});
test('native draft keeps a document copy and survives a failed replacement without losing the previous request', async () => {
  const files = new Map([['file:///cache/photo.jpg', 'image bytes']]);
  let failMove = false;
  class Directory {
    constructor(...parts) { this.uri = parts.map(p => p.uri || p).join('/'); }
    exists = true; create() {}
    delete() { for (const key of files.keys()) if (key.startsWith(this.uri + '/')) files.delete(key); }
  }
  class File {
    constructor(...parts) { this.uri = parts.map(p => p.uri || p).join('/'); }
    get exists() { return files.has(this.uri); }
    create() { files.set(this.uri, ''); }
    async write(value) { await new Promise(resolve => setImmediate(resolve)); if (!this.exists) throw new Error('not created'); files.set(this.uri, value); }
    async text() { return files.get(this.uri); }
    async copy(target) { await Promise.resolve(); files.set(target.uri, files.get(this.uri)); }
    async move(target) { if (failMove) throw new Error('disk error'); files.set(target.uri, files.get(this.uri)); files.delete(this.uri); }
  }
  const dependencies = { './report-composer': model, 'expo-file-system': { File, Directory, Paths: { document: 'file:///documents' } }, 'expo-crypto': { randomUUID: () => 'photo' } };
  const api = load('draft-storage.ts', dependencies);
  const photo = await api.retainPhoto('file:///cache/photo.jpg');
  files.delete('file:///cache/photo.jpg');
  assert.equal(files.get(photo), 'image bytes');
  const draft = fixture(); await api.saveDraft(draft);
  failMove = true;
  await assert.rejects(api.saveDraft({ ...draft, pending: undefined, photo: undefined, position: undefined, receipt }), /disk error/);
  const restarted = load('draft-storage.ts', dependencies);
  assert.equal((await restarted.loadDraft()).pending.requestId, draft.pending.requestId);
  await restarted.clearDraft();
  assert.equal(files.size, 0);
});
test('browser restart recreates the photo URL from persisted bytes and keeps the retry identity', async () => {
  let stored, urlCount = 0;
  const indexedDB = { open: () => {
    const request = {};
    queueMicrotask(() => { request.result = { transaction: () => {
      const transaction = { objectStore: () => ({
        put: entry => { stored = structuredClone(entry); queueMicrotask(() => transaction.oncomplete()); },
        get: () => { const read = {}; queueMicrotask(() => { read.result = structuredClone(stored); read.onsuccess(); }); return read; },
        delete: () => { stored = undefined; queueMicrotask(() => transaction.oncomplete()); },
      }) };
      return transaction;
    } }; request.onsuccess(); });
    return request;
  } };
  const globals = { indexedDB, Blob, URL: { createObjectURL: () => 'blob:restored-' + ++urlCount, revokeObjectURL: () => {} }, fetch: async uri => new Response(new Blob([uri.includes('audio') ? 'exact audio bytes' : 'exact photo bytes'])) };
  const api = load('draft-storage.web.ts', { './report-composer': model }, globals);
  const original = fixture();
  original.audio = { uri: 'blob:audio', mime: 'audio/webm', durationMs: 5000 };
  original.pending.audio = { ...original.audio }; original.pending.intake = true;
  await api.saveDraft(original);
  const restarted = load('draft-storage.web.ts', { './report-composer': model }, globals);
  const restored = await restarted.loadDraft();
  assert.equal(restored.photo, 'blob:restored-1');
  assert.equal(restored.pending.photo, restored.photo);
  assert.equal(restored.pending.requestId, fixture().pending.requestId);
  assert.equal(restored.audio.uri, 'blob:restored-2');
  assert.equal(restored.pending.audio.uri, restored.audio.uri);
  assert.throws(() => model.readDraft({ ...restored, audio: { ...restored.audio, uri: 'blob:changed' } }), /khớp/);
  await restarted.saveDraft(restored);
  assert.equal(await stored.image.text(), 'exact photo bytes');
  assert.equal(await stored.audio.text(), 'exact audio bytes');
  await restarted.clearDraft();
  assert.equal(await restarted.loadDraft(), undefined);
});

