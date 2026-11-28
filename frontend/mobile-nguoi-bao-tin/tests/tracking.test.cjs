const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(fetcher) {
  const module = { exports: {} };
  class ReportError extends Error { constructor(message, uncertain, code) { super(message); this.code = code; } }
  const source = ts.transpileModule(fs.readFileSync(require.resolve('../src/tracking.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { module, exports: module.exports, require: name => name === './reports' ? { ReportError } : { API_URL: 'http://localhost:5000/api' }, fetch: fetcher, AbortController, setTimeout, clearTimeout });
  return module.exports;
}
test('tracking sends proof in a header and preserves the final rescue response', async () => {
  const api = load(async (url, options) => {
    assert.equal(url, 'http://localhost:5000/api/reports/mine');
    assert.equal(options.headers['X-Phone-Verification'], 'private-proof');
    assert.ok(!url.includes('private-proof'));
    return Response.json({ success: true, data: [{ id: '11', code: 'TB-11', status: 'da_xac_minh', description: 'Mèo con', createdAt: new Date().toISOString(), rescue: { id: '9', status: 'hoan_thanh', result: 'Đã bàn giao' } }] });
  });
  assert.equal((await api.loadMyReports('private-proof'))[0].rescue.result, 'Đã bàn giao');
});
test('expired verification is identifiable and broken responses never appear as an empty inbox', async () => {
  const expired = load(async () => Response.json({ success: false, code: 'PHONE_VERIFICATION_REQUIRED', message: 'Xác thực lại' }, { status: 401 }));
  await assert.rejects(expired.loadMyReports('expired'), error => error.code === 'PHONE_VERIFICATION_REQUIRED');
  for (const data of [null, {}, [{ id: '1', code: 'TB-99', status: 'cho_xac_minh' }], [{ id: '1', code: 'TB-1', status: 'unknown' }]]) {
    const api = load(async () => Response.json({ success: true, data }));
    await assert.rejects(api.loadMyReports('proof'), /chưa hợp lệ/);
  }
  const offline = load(async () => { throw new TypeError('offline'); });
  await assert.rejects(offline.loadMyReports('proof'), /Không kết nối/);
});
