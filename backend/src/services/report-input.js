const AppError = require('../utils/app-error');
const MAX_AGE_MS = 5 * 60 * 1000;
const STRONG_GPS_ACCURACY_M = 200;

function validateReport(body) {
  const invalid = message => { throw new AppError(message, 400); };
  if (!body || typeof body !== 'object') invalid('Tin báo không hợp lệ.');
  const text = key => {
    if (typeof body[key] !== 'string') invalid('Thiếu thông tin tin báo.');
    return body[key].trim();
  };
  const optionalText = (key, max, label) => {
    if (body[key] === undefined || body[key] === null) return '';
    if (typeof body[key] !== 'string') invalid(`${label} không hợp lệ.`);
    const value = body[key].trim();
    if (value.length > max) invalid(`${label} tối đa ${max} ký tự.`);
    return value;
  };
  const requestId = text('requestId');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) invalid('Mã yêu cầu không hợp lệ.');
  const phone = text('phone');
  if (!/^\+?[0-9]{8,15}$/.test(phone)) invalid('Số liên hệ cần có 8–15 chữ số.');
  const locationText = optionalText('locationText', 300, 'Địa chỉ / mốc nhận biết');
  const note = optionalText('note', 500, 'Mô tả');

  const gpsKeys = ['latitude', 'longitude', 'accuracy', 'capturedAt'];
  const providedGps = gpsKeys.filter(key => body[key] !== undefined && body[key] !== null && body[key] !== '');
  let latitude = null;
  let longitude = null;
  let accuracy = null;
  let capturedAt = null;
  if (providedGps.length > 0) {
    if (providedGps.length !== gpsKeys.length) invalid('Tọa độ hoặc độ chính xác không hợp lệ.');
    function number(key, min, max) {
      const value = text(key);
      if (!value || !Number.isFinite(Number(value)) || Number(value) < min || Number(value) > max) invalid('Tọa độ hoặc độ chính xác không hợp lệ.');
      return Number(value);
    }
    latitude = number('latitude', -90, 90);
    longitude = number('longitude', -180, 180);
    accuracy = number('accuracy', 0, 100000);
    capturedAt = number('capturedAt', 1, Number.MAX_SAFE_INTEGER);
    if (capturedAt > Date.now() + 30000) invalid('Thời gian lấy vị trí không hợp lệ.');
    if (accuracy > STRONG_GPS_ACCURACY_M && !locationText) invalid('GPS chưa đủ chính xác. Hãy nhập thêm địa chỉ / mốc nhận biết hiện trường.');
  } else if (!locationText) {
    invalid('Cần vị trí GPS hoặc địa chỉ / mốc nhận biết hiện trường.');
  }

  return { requestId: requestId.toLowerCase(), phone, latitude, longitude, accuracy, capturedAt, locationText, note };
}
module.exports = { validateReport, MAX_AGE_MS, STRONG_GPS_ACCURACY_M };
