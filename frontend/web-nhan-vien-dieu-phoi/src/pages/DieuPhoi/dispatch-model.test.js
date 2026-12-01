import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterReports, hasCoordinates, isClosed, needsAttention, stateOf } from './dispatch-model.js';
const reports = [
  { id: '1', code: 'TB-1', status: 'cho_xac_minh', description: 'Mèo mắc kẹt', phone: '0900000000', latitude: 20.9, longitude: 106.1 },
  { id: '2', code: 'TB-2', status: 'da_xac_minh', priority: 'binh_thuong', description: 'Chó bị thương', phone: '0911111111', locationText: 'Cổng chợ Bến Thành', latitude: null, longitude: null, source: 'cuoc_goi_sim', rescue: { status: 'dang_xu_ly' } },
  { id: '3', code: 'TB-3', status: 'da_xac_minh', priority: 'khan_cap', rescue: { status: 'hoan_thanh' } },
  { id: '4', code: 'TB-4', status: 'tu_choi' },
  { id: '5', code: 'TB-5', status: 'da_xac_minh', priority: 'cao', description: 'Chó con kẹt cống', phone: '0922222222', rescue: { status: 'cho_phan_cong' } },
  { id: '6', code: 'TB-6', status: 'da_xac_minh', priority: 'khan_cap', description: 'Chó bị xe đâm', phone: '0933333333', rescue: { status: 'dang_di_chuyen' } },
];
test('tabs separate attention queue, active reports and finished history', () => {
  // Tổng quan: only open reports waiting verification, waiting assignment, or urgent.
  assert.deepEqual(filterReports(reports, 'Tổng quan', 'all', '').map(row => row.id), ['1', '5', '6']);
  // Tin báo cứu hộ: only open (non-closed) reports.
  assert.deepEqual(filterReports(reports, 'Tin báo cứu hộ', 'all', '').map(row => row.id), ['1', '2', '5', '6']);
  // Lịch sử: only closed reports (hoan_thanh, tu_choi, da_huy).
  assert.deepEqual(filterReports(reports, 'Lịch sử', 'all', '').map(row => row.id), ['3', '4']);
  // Combined filters & search work within each tab scope.
  assert.deepEqual(filterReports(reports, 'Tin báo cứu hộ', 'dang_xu_ly', '  CHÓ  ').map(row => row.id), ['2']);
  assert.deepEqual(filterReports(reports, 'Tin báo cứu hộ', 'all', 'Bến Thành').map(row => row.id), ['2']);
  assert.equal(filterReports(reports, 'Tin báo cứu hộ', 'all', '091111').length, 1);
  assert.equal(filterReports(reports, 'Tổng quan', 'all', '091111').length, 0);
  assert.equal(filterReports(reports, 'Tổng quan', 'all', 'null').length, 0);
  assert.equal(filterReports(reports, 'Lịch sử', 'cho_xac_minh', '').length, 0);
  assert.equal(hasCoordinates(reports[0]), true);
  assert.equal(hasCoordinates(reports[1]), false);
  assert.equal(needsAttention(reports[0]), true);
  assert.equal(needsAttention(reports[1]), false);
  assert.equal(needsAttention(reports[2]), false);
  assert.equal(needsAttention(reports[4]), true);
  assert.equal(needsAttention(reports[5]), true);
  assert.equal(stateOf(reports[1]), 'dang_xu_ly'); assert.equal(isClosed(reports[1]), false);
});
