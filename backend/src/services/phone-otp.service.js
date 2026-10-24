const { randomInt, randomUUID, randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');
const AppError = require('../utils/app-error');

function canonicalPhone(value) {
  if (typeof value !== 'string') throw new AppError('Số điện thoại không hợp lệ.', 400);
  const phone = value.replace(/[\s().-]/g, '');
  if (/^0[0-9]{9}$/.test(phone)) return `+84${phone.slice(1)}`;
  if (/^\+[1-9][0-9]{7,14}$/.test(phone)) return phone;
  throw new AppError('Nhập số Việt Nam 10 chữ số hoặc số quốc tế bắt đầu bằng +.', 400);
}
function verificationError() {
  return Object.assign(new AppError('Hãy xác thực lại số điện thoại trước khi gửi tin.', 401), { code: 'PHONE_VERIFICATION_REQUIRED' });
}

class PhoneOtpService {
  constructor(options = {}) {
    this.mode = options.mode || 'disabled';
    this.environment = options.environment || 'production';
    this.secret = options.secret || (this.environment === 'development' ? randomBytes(32).toString('hex') : '');
    this.account = options.account;
    this.authToken = options.authToken;
    this.serviceId = options.serviceId;
    this.fetch = options.fetch || fetch;
    this.now = options.now || Date.now;
    this.challenges = new Map();
    this.phones = new Map();
  }
  enabled() {
    return this.secret.length >= 32 && ((this.mode === 'mock' && this.environment === 'development') || (this.mode === 'twilio' && /^AC[0-9a-f]{32}$/i.test(this.account || '') && /^VA[0-9a-f]{32}$/i.test(this.serviceId || '') && !!this.authToken));
  }
  async provider(resource, values) {
    let response;
    try {
      response = await this.fetch(`https://verify.twilio.com/v2/Services/${this.serviceId}/${resource}`, {
        method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${this.account}:${this.authToken}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(values), signal: AbortSignal.timeout(10000),
      });
    } catch { throw new AppError('Chưa kết nối được dịch vụ OTP. Vui lòng thử lại sau.', 503); }
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new AppError('Dịch vụ OTP chưa chấp nhận yêu cầu. Vui lòng thử lại sau.', response.status === 429 ? 429 : 503);
    return result;
  }
  async start(value) {
    if (!this.enabled()) throw new AppError('Dịch vụ OTP chưa được cấu hình. Bạn vẫn có thể gọi đội cứu hộ.', 503);
    const phone = canonicalPhone(value), now = this.now();
    for (const [key, entry] of this.challenges) if (entry.expiresAt <= now) this.challenges.delete(key);
    for (const [key, entry] of this.phones) if (entry.until <= now) this.phones.delete(key);
    if (this.phones.size >= 5000 || this.challenges.size >= 5000) throw new AppError('Dịch vụ OTP đang bận.', 503);
    const previous = this.phones.get(phone);
    if (previous && (now < previous.nextAt || previous.count >= 3)) throw new AppError('Vui lòng chờ trước khi nhận mã mới. Mỗi số tối đa 3 lần trong 15 phút.', 429);
    // Reserve the quota before awaiting the SMS provider, preventing concurrent sends.
    this.phones.set(phone, { nextAt: now + 60000, until: previous?.until || now + 900000, count: (previous?.count || 0) + 1 });
    const id = randomUUID(), code = String(randomInt(100000, 1000000));
    let providerId;
    if (this.mode === 'twilio') {
      const result = await this.provider('Verifications', { To: phone, Channel: 'sms' });
      if (!result || result.status !== 'pending' || !/^VE[0-9a-f]{32}$/i.test(result.sid || '')) throw new AppError('Chưa xác nhận được việc gửi SMS.', 503);
      providerId = result.sid;
    }
    for (const [key, entry] of this.challenges) if (entry.phone === phone) this.challenges.delete(key);
    const expiresAt = now + 300000;
    this.challenges.set(id, { phone, expiresAt, attempts: 0, digest: createHash('sha256').update(`${id}:${code}`).digest(), providerId, checking: false });
    return { challengeId: id, phone, mode: this.mode, expiresAt, resendAt: now + 60000, ...(this.mode === 'mock' ? { demoCode: code } : {}) };
  }
  async check(id, code) {
    if (!this.enabled()) throw verificationError();
    const entry = typeof id === 'string' ? this.challenges.get(id) : null;
    if (!entry || entry.expiresAt <= this.now()) { if (entry) this.challenges.delete(id); throw new AppError('Mã OTP đã hết hạn. Hãy nhận mã mới.', 400); }
    if (entry.checking) throw new AppError('Đang kiểm tra mã OTP. Vui lòng chờ.', 429);
    if (entry.attempts >= 5) throw new AppError('Đã nhập sai quá nhiều lần. Hãy nhận mã mới sau thời gian chờ.', 429);
    entry.attempts++;
    if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) throw new AppError('Mã OTP gồm 6 chữ số.', 400);
    entry.checking = true;
    try {
      const correct = this.mode === 'mock'
        ? timingSafeEqual(entry.digest, createHash('sha256').update(`${id}:${code}`).digest())
        : (await this.provider('VerificationCheck', { VerificationSid: entry.providerId, Code: code }))?.status === 'approved';
      if (!correct) throw new AppError('Mã OTP chưa đúng.', 400);
      const method = this.mode === 'mock' ? 'mock' : 'sms';
      const expiresAt = this.now() + 1800000;
      const token = jwt.sign({ phone: entry.phone, method, checkedAt: this.now(), iat: Math.floor(this.now() / 1000), exp: Math.floor(expiresAt / 1000) }, this.secret, { algorithm: 'HS256', issuer: 'animal-rescue', audience: 'report-phone', jwtid: randomUUID() });
      this.challenges.delete(id);
      return { token, phone: entry.phone, method, expiresAt };
    } finally { entry.checking = false; }
  }
  verifyGrant(token, phone) {
    if (!this.enabled() || typeof token !== 'string' || token.length > 2000) throw verificationError();
    try {
      const claim = jwt.verify(token, this.secret, { algorithms: ['HS256'], issuer: 'animal-rescue', audience: 'report-phone', clockTimestamp: Math.floor(this.now() / 1000) });
      if (!claim || typeof claim !== 'object' || !['mock', 'sms'].includes(claim.method) || typeof claim.phone !== 'string' || !Number.isFinite(claim.checkedAt) || claim.checkedAt > this.now() + 30000) throw new Error('claims');
      if (claim.method === 'mock' && !(this.mode === 'mock' && this.environment === 'development')) throw new Error('mock');
      if (claim.method === 'sms' && this.mode !== 'twilio') throw new Error('provider');
      if (phone !== undefined && canonicalPhone(phone) !== claim.phone) throw new Error('phone');
      return { method: claim.method, checkedAt: new Date(claim.checkedAt), phone: claim.phone };
    } catch { throw verificationError(); }
  }
}
const phoneOtp = new PhoneOtpService({ mode: process.env.OTP_PROVIDER, environment: process.env.NODE_ENV, secret: process.env.PHONE_VERIFICATION_SECRET || process.env.JWT_SECRET, account: process.env.TWILIO_ACCOUNT_SID, authToken: process.env.TWILIO_AUTH_TOKEN, serviceId: process.env.TWILIO_VERIFY_SERVICE_SID });
module.exports = { PhoneOtpService, phoneOtp, canonicalPhone };
