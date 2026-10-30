const AppError = require('../utils/app-error');

const transitions = {
  cho_phan_cong: ['da_huy'],
  da_phan_cong: ['dang_di_chuyen', 'da_huy'],
  dang_di_chuyen: ['dang_xu_ly', 'da_huy'],
  dang_xu_ly: ['hoan_thanh', 'da_huy'],
};
const idPattern = /^[1-9][0-9]{0,19}$/;
function requireId(id) {
  if (typeof id !== 'string' || !idPattern.test(id)) throw new AppError('Mã tin báo không hợp lệ.', 400);
  return id;
}
function requireRevision(value) {
  if (value === '0') return value; // Existing cases may predate the activity log.
  if (typeof value !== 'string' || !idPattern.test(value)) throw new AppError('Phiên bản hồ sơ không hợp lệ. Hãy tải lại trước khi lưu.', 400);
  return value;
}
function text(value, label, max = 1000) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new AppError(`${label}: nhập từ 1 đến ${max} ký tự.`, 400);
  return value.trim();
}
function validateReview(body = {}) {
  if (!['da_xac_minh', 'tu_choi'].includes(body.status)) throw new AppError('Kết quả xác minh không hợp lệ.', 400);
  if (body.status === 'tu_choi') return { status: body.status, reason: text(body.reason, 'Lý do không tiếp nhận'), priority: null };
  if (!['binh_thuong', 'cao', 'khan_cap'].includes(body.priority)) throw new AppError('Chọn mức độ khẩn cấp.', 400);
  return { status: body.status, priority: body.priority, reason: null };
}
function validateAssignment(body = {}) {
  const expectedStatus = body.expectedStatus || 'cho_phan_cong';
  if (!['cho_phan_cong', 'da_phan_cong', 'dang_di_chuyen', 'dang_xu_ly'].includes(expectedStatus)) throw new AppError('Ca đã kết thúc, không thể điều chỉnh nhân sự.', 400);
  if (!Array.isArray(body.members) || !body.members.length || body.members.length > 20 || body.members.some(id => typeof id !== 'string' || !idPattern.test(id)) || new Set(body.members).size !== body.members.length) throw new AppError('Chọn từ 1 đến 20 vị trí nhân sự khác nhau.', 400);
  if (typeof body.leader !== 'string' || !idPattern.test(body.leader)) throw new AppError('Chọn người phụ trách nhóm.', 400);
  const expectedRevision = expectedStatus === 'cho_phan_cong' ? null : requireRevision(body.expectedRevision);
  return { members: [...body.members].sort((a, b) => a.length - b.length || a.localeCompare(b)), leader: body.leader, note: text(body.note, 'Nhiệm vụ và lý do điều chỉnh nhóm'), expectedStatus, expectedRevision };
}
function validateProgress(body = {}) {
  if (!transitions[body.expectedStatus]?.includes(body.status)) throw new AppError('Không thể chuyển sang trạng thái này.', 400);
  return { expectedStatus: body.expectedStatus, expectedRevision: requireRevision(body.expectedRevision), status: body.status, note: text(body.note, ['hoan_thanh', 'da_huy'].includes(body.status) ? 'Kết quả gửi người báo tin' : 'Nội dung xác nhận qua liên hệ với nhóm') };
}
function optionalCoord(value, min, max, label) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) throw new AppError(`${label} không hợp lệ.`, 400);
  return num;
}
function validateManualReport(body = {}) {
  if (!body || typeof body !== 'object') throw new AppError('Dữ liệu tin báo không hợp lệ.', 400);
  const source = body.source === undefined || body.source === '' ? 'cuoc_goi_sim' : body.source;
  if (!['cuoc_goi_sim', 'cuoc_goi_internet'].includes(source)) throw new AppError('Nguồn tiếp nhận không hợp lệ.', 400);
  if (typeof body.phone !== 'string') throw new AppError('Nhập số điện thoại liên hệ hợp lệ (8–15 chữ số).', 400);
  const phone = body.phone.replace(/[\s().-]/g, '');
  if (!/^\+?[0-9]{8,15}$/.test(phone)) throw new AppError('Nhập số điện thoại liên hệ hợp lệ (8–15 chữ số).', 400);
  const latitude = optionalCoord(body.latitude, -90, 90, 'Vĩ độ');
  const longitude = optionalCoord(body.longitude, -180, 180, 'Kinh độ');
  if ((latitude == null) !== (longitude == null)) throw new AppError('Cần nhập đủ cả vĩ độ và kinh độ, hoặc để trống cả hai.', 400);
  const rawLocation = body.locationText === undefined || body.locationText === null ? '' : body.locationText;
  if (typeof rawLocation !== 'string') throw new AppError('Địa điểm mô tả không hợp lệ.', 400);
  const locationText = rawLocation.trim();
  if (locationText.length > 300) throw new AppError('Địa điểm mô tả tối đa 300 ký tự.', 400);
  if (!locationText && latitude == null) throw new AppError('Nhập địa chỉ / mốc nhận biết hiện trường (hoặc cung cấp tọa độ GPS).', 400);
  const description = text(body.description, 'Nội dung tin báo', 2000);
  if (body.openCase !== undefined && typeof body.openCase !== 'boolean') throw new AppError('Tùy chọn mở ca cứu hộ không hợp lệ.', 400);
  const openCase = body.openCase !== false;
  const rawPriority = body.priority === undefined || body.priority === null || body.priority === '' ? (openCase ? 'binh_thuong' : null) : body.priority;
  if (rawPriority !== null && !['binh_thuong', 'cao', 'khan_cap'].includes(rawPriority)) throw new AppError('Chọn mức độ khẩn cấp hợp lệ.', 400);
  let callId = null;
  if (body.callId !== undefined && body.callId !== null && body.callId !== '') {
    if (source !== 'cuoc_goi_internet') throw new AppError('Mã cuộc gọi chỉ áp dụng cho tin từ cuộc gọi Internet.', 400);
    if (typeof body.callId !== 'string' || !body.callId.trim() || body.callId.trim().length > 64) throw new AppError('Mã cuộc gọi không hợp lệ.', 400);
    callId = body.callId.trim();
  }
  return { source, phone, latitude, longitude, locationText, description, openCase, priority: rawPriority, callId };
}
class DispatchService {
  constructor(repository) { this.repository = repository; }
  createManual(body, actor) { return this.repository.createManual(validateManualReport(body), actor.id); }
  review(id, body, actor) { return this.repository.review(requireId(id), validateReview(body), actor.id); }
  assign(id, body, actor) { return this.repository.assign(requireId(id), validateAssignment(body), actor.id); }
  progress(id, body, actor) { return this.repository.progress(requireId(id), validateProgress(body), actor.id); }
}
module.exports = { DispatchService, requireId, validateReview, validateAssignment, validateProgress, validateManualReport };
