import { API_URL } from './config';
import { ReportError } from './reports';
export type OtpChallenge = { challengeId: string; phone: string; mode: 'mock' | 'twilio'; expiresAt: number; resendAt: number; demoCode?: string };
export type PhoneGrant = { token: string; phone: string; method: 'mock' | 'sms'; expiresAt: number };
async function post(action: string, body: object) {
  if (!/^https?:\/\//i.test(API_URL)) throw new ReportError('Chưa cấu hình địa chỉ máy chủ OTP.');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_URL}/phone-otp/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.success !== true) throw new ReportError(result?.message || 'Chưa xử lý được OTP. Vui lòng thử lại sau.');
    return result.data;
  } catch (error) {
    if (error instanceof ReportError) throw error;
    throw new ReportError('Kết nối OTP bị gián đoạn. Vui lòng chờ rồi thử lại.');
  } finally { clearTimeout(timer); }
}
export async function requestOtp(phone: string): Promise<OtpChallenge> {
  const result = await post('request', { phone });
  if (!result || typeof result.challengeId !== 'string' || typeof result.phone !== 'string' || !['mock', 'twilio'].includes(result.mode) || !Number.isFinite(result.expiresAt) || !Number.isFinite(result.resendAt) || (result.mode === 'mock' && !/^[0-9]{6}$/.test(result.demoCode || ''))) throw new ReportError('Phản hồi yêu cầu OTP không hợp lệ.');
  return result;
}
export async function verifyOtp(challengeId: string, code: string): Promise<PhoneGrant> {
  const result = await post('verify', { challengeId, code });
  if (!result || typeof result.token !== 'string' || typeof result.phone !== 'string' || !['mock', 'sms'].includes(result.method) || !Number.isFinite(result.expiresAt)) throw new ReportError('Chưa xác nhận được kết quả OTP.');
  return result;
}
