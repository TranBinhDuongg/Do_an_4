const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DispatchService, validateReview, validateAssignment, validateProgress, validateManualReport } = require('../src/services/dispatch.service');
const { view } = require('../src/repositories/dispatch.repository');

test('review requires a priority or a meaningful rejection reason', () => {
  assert.equal(validateReview({ status: 'da_xac_minh', priority: 'cao' }).priority, 'cao');
  assert.equal(validateReview({ status: 'tu_choi', reason: '  Trùng tin đã nhận  ' }).reason, 'Trùng tin đã nhận');
  for (const body of [{}, { status: 'da_xac_minh' }, { status: 'tu_choi', reason: '  ' }, { status: 'tu_choi', reason: 'x'.repeat(1001) }, { status: 'hoan_thanh' }]) assert.throws(() => validateReview(body), { statusCode: 400 });
});
test('assignments reject duplicate, malformed and oversized member lists', () => {
  assert.deepEqual(validateAssignment({ members: ['20', '3'], leader: '9', note: ' Kiểm tra hiện trường ' }).members, ['3', '20']);
  for (const members of [[], ['1', '1'], [1], ['../1'], Array.from({ length: 21 }, (_, index) => String(index + 1))]) assert.throws(() => validateAssignment({ members, leader: '9', note: 'Task' }), { statusCode: 400 });
});
test('progress cannot skip departure, finish before rescue, or reopen a closed case', () => {
  for (const [expectedStatus, status] of [['da_phan_cong', 'dang_di_chuyen'], ['dang_di_chuyen', 'dang_xu_ly'], ['dang_xu_ly', 'hoan_thanh'], ['cho_phan_cong', 'da_huy']]) assert.equal(validateProgress({ expectedStatus, expectedRevision: '1', status, note: 'Đã liên hệ xác nhận' }).status, status);
  for (const [expectedStatus, status] of [['cho_phan_cong', 'hoan_thanh'], ['da_phan_cong', 'dang_xu_ly'], ['hoan_thanh', 'da_huy'], ['da_huy', 'dang_di_chuyen']]) assert.throws(() => validateProgress({ expectedStatus, status, note: 'test' }), { statusCode: 400 });
  assert.throws(() => validateProgress({ expectedStatus: 'dang_xu_ly', status: 'hoan_thanh', note: ' ' }), { statusCode: 400 });
  assert.equal(validateProgress({ expectedStatus: 'cho_phan_cong', expectedRevision: '0', status: 'da_huy', note: 'Hồ sơ cũ chưa có nhật ký' }).expectedRevision, '0');
  for (const expectedRevision of [undefined, '', '-1', 1]) assert.throws(() => validateProgress({ expectedStatus: 'dang_xu_ly', expectedRevision, status: 'hoan_thanh', note: 'Đã hoàn thành' }), { statusCode: 400 });
});
test('public tracking excludes phone, coordinates, internal staff and logs', () => {
  const result = view({ id: '9007199254740993', trang_thai: 'da_xac_minh', so_dien_thoai_lien_he: '0900000000', vi_do: '20.9', kinh_do: '106.1', nhom_truong_id: '20', case_id: '8', case_status: 'hoan_thanh', ket_qua: 'Đã đưa về trung tâm' });
  assert.equal(result.code, 'TB-9007199254740993');
  assert.equal(result.rescue.result, 'Đã đưa về trung tâm');
  for (const key of ['phone', 'latitude', 'longitude', 'leader', 'assignments', 'timeline']) assert.equal(result[key], undefined);
});
test('malformed IDs and transitions never reach the repository', () => {
  const service = new DispatchService({ review: () => assert.fail('unexpected write') });
  assert.throws(() => service.review('../1', {}, { id: '1' }), { statusCode: 400 });
  assert.throws(() => service.review('1', { status: 'tu_choi', reason: '' }, { id: '1' }), { statusCode: 400 });
});
test('manual reports validate phone, location/coords, source, priority and preserve null coordinates in internal view', () => {
  const sim = validateManualReport({ phone: '090 123-4567', locationText: 'Trước cổng chợ Bến Thành', description: 'Chó con bị thương ở chân', priority: 'cao' });
  assert.equal(sim.source, 'cuoc_goi_sim');
  assert.equal(sim.phone, '0901234567');
  assert.equal(sim.latitude, null);
  assert.equal(sim.longitude, null);
  assert.equal(sim.openCase, true);
  assert.equal(sim.priority, 'cao');
  const unverified = validateManualReport({ phone: '+84912345678', locationText: 'Ngõ 12 đường Láng', description: 'Mèo mắc kẹt trên mái', openCase: false });
  assert.equal(unverified.openCase, false);
  assert.equal(unverified.priority, null);
  const withCoords = validateManualReport({ source: 'cuoc_goi_internet', callId: 'call-1', phone: '0912345678', latitude: 21.0285, longitude: 105.8542, description: 'Báo qua cuộc gọi' });
  assert.equal(withCoords.latitude, 21.0285);
  assert.equal(withCoords.callId, 'call-1');
  for (const invalid of [
    {},
    { phone: '123', locationText: 'Chợ', description: 'Chó' },
    { phone: '0901234567', description: 'Thiếu địa chỉ và tọa độ' },
    { phone: '0901234567', locationText: 'Chợ', description: '   ' },
    { source: 'app', phone: '0901234567', locationText: 'Chợ', description: 'Sai nguồn' },
    { source: 'cuoc_goi_sim', callId: 'abc', phone: '0901234567', locationText: 'Chợ', description: 'SIM không có mã cuộc gọi' },
    { phone: '0901234567', latitude: 21.0, description: 'Thiếu kinh độ' },
    { phone: '0901234567', locationText: 'Chợ', description: 'Chó', priority: 'invalid' },
  ]) assert.throws(() => validateManualReport(invalid), { statusCode: 400 });

  const internal = view({ id: '42', trang_thai: 'da_xac_minh', so_dien_thoai_lien_he: '0901234567', vi_do: null, kinh_do: null, do_chinh_xac_m: null, thoi_diem_lay_vi_tri: null, dia_chi_mo_ta: 'Cổng chợ', nguon_tin: 'cuoc_goi_sim', has_photo: '0' }, true);
  assert.equal(internal.latitude, null);
  assert.equal(internal.longitude, null);
  assert.equal(internal.locatedAt, null);
  assert.equal(internal.locationText, 'Cổng chợ');
  assert.equal(internal.source, 'cuoc_goi_sim');
  assert.equal(internal.hasPhoto, false);
  assert.equal(view({ id: '43', trang_thai: 'cho_xac_minh', so_dien_thoai_lien_he: '0901234567', vi_do: '21.0', kinh_do: '105.8', has_photo: '1' }, true).hasPhoto, true);
});
