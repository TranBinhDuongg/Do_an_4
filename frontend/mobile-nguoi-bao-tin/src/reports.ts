import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { API_URL } from './config';

export type AudioNote = { uri: string; mime: string; durationMs: number };
export type ReportDraft = {
  requestId: string; photo: string; phone: string;
  latitude?: number | null; longitude?: number | null; accuracy?: number | null; capturedAt?: number | null;
  locationText?: string; note: string; verificationToken?: string; intake?: boolean; audio?: AudioNote; audioConsent?: boolean;
};
export type ReportReceipt = { id: string; code: string; status: 'cho_xac_minh' | 'da_xac_minh' | 'tu_choi'; createdAt: string; phoneVerification?: 'mock' | 'sms' | null; trackingKey?: string };
export class ReportError extends Error {
  constructor(message: string, public uncertain = false, public code = '') { super(message); }
}
export function locationIsUsable(position: { timestamp: number; coords: { accuracy: number | null } }, now = Date.now()) {
  return position.coords.accuracy != null && position.coords.accuracy >= 0 && position.coords.accuracy <= 200 && now - position.timestamp <= 300000 && position.timestamp <= now + 30000;
}
export function normalizePhone(value: string) { return value.replace(/[\s().-]/g, ''); }
export function canonicalPhone(value: string) { const phone = normalizePhone(value); return /^0[0-9]{9}$/.test(phone) ? `+84${phone.slice(1)}` : phone; }
export function phoneIsValid(value: string) { return /^0[0-9]{9}$/.test(normalizePhone(value)) || /^\+[1-9][0-9]{7,14}$/.test(normalizePhone(value)); }

export async function submitReport(draft: ReportDraft): Promise<ReportReceipt> {
  if (!/^https?:\/\//i.test(API_URL)) throw new ReportError('Chưa cấu hình địa chỉ máy chủ nhận tin báo.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  let dispatched = false;
  try {
    const form = new FormData();
    for (const key of ['requestId', 'phone', 'note'] as const) form.append(key, String(draft[key]));
    if (draft.locationText && draft.locationText.trim()) form.append('locationText', draft.locationText.trim());
    if (draft.latitude != null && draft.longitude != null && draft.accuracy != null && draft.capturedAt != null) {
      for (const key of ['latitude', 'longitude', 'accuracy', 'capturedAt'] as const) form.append(key, String(draft[key]));
    }
    if (draft.intake) form.append('audioConsent', String(!!draft.audioConsent));
    if (Platform.OS === 'web') {
      const image = await fetch(draft.photo, { signal: controller.signal });
      if (!image.ok) throw new ReportError('Không đọc được ảnh. Hãy chụp lại.');
      form.append('photo', await image.blob(), 'hien-truong.jpg');
    } else {
      // SDK 57 uses Expo fetch globally: RN's { uri, name, type } parts are unsupported.
      // Read before dispatch so a missing local photo is not mistaken for uncertain delivery.
      const file = new File(draft.photo);
      if (!file.exists || file.size === 0) throw new ReportError('Không đọc được ảnh trên điện thoại. Hãy chụp lại.');
      if (file.size > 5 * 1024 * 1024) throw new ReportError('Ảnh tối đa 5 MB. Hãy chụp lại.');
      // RN's global Blob cannot be constructed from ArrayBuffer/typed arrays.
      // Expo's serializer supports File.bytes() directly; do not wrap it in Blob.
      await file.bytes();
      form.append('photo', file);
    }
    if (draft.audio) {
      if (Platform.OS === 'web') {
        const response = await fetch(draft.audio.uri, { signal: controller.signal });
        if (!response.ok) throw new ReportError('Không đọc được bản ghi đã lưu.');
        const blob = await response.blob();
        if (!blob.size || blob.size > 5 * 1024 * 1024) throw new ReportError('Bản ghi cần có âm thanh và không quá 5 MB.');
        form.append('audio', blob, draft.audio.mime === 'audio/mp4' ? 'loi-nhan.m4a' : draft.audio.mime === 'audio/ogg' ? 'loi-nhan.ogg' : 'loi-nhan.webm');
      } else {
        const audio = new File(draft.audio.uri);
        if (!audio.exists || !audio.size || audio.size > 5 * 1024 * 1024) throw new ReportError('Không đọc được bản ghi hoặc bản ghi quá 5 MB.');
        form.append('audio', audio);
      }
    }
    dispatched = true;
    const response = await fetch(`${API_URL}/reports${draft.intake ? '/intake' : ''}`, { method: 'POST', headers: draft.verificationToken ? { 'X-Phone-Verification': draft.verificationToken } : {}, body: form, signal: controller.signal });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new ReportError(payload?.message || 'Chưa gửi được tin báo. Vui lòng thử lại.', response.status >= 500, payload?.code || '');
    const receipt = payload?.data;
    if (payload?.success !== true || !receipt || typeof receipt.id !== 'string' || !/^[0-9]+$/.test(receipt.id) || receipt.code !== `TB-${receipt.id}` || !['cho_xac_minh', 'da_xac_minh', 'tu_choi'].includes(receipt.status) || typeof receipt.createdAt !== 'string') {
      throw new ReportError('Chưa xác nhận được kết quả. Bấm Gửi lại để kiểm tra cùng tin báo.', true);
    }
    return draft.intake ? { ...receipt, trackingKey: draft.requestId } : receipt;
  } catch (error) {
    if (error instanceof ReportError) throw error;
    if (!dispatched) throw new ReportError('Không chuẩn bị được ảnh để gửi. Hãy chụp lại ảnh rồi thử lại.');
    throw new ReportError('Kết nối bị gián đoạn. Tin có thể đã đến máy chủ. Bấm Gửi lại để xác nhận, không tạo tin mới.', true);
  } finally { clearTimeout(timeout); }
}
