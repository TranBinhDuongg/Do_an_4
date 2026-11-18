import type { AudioNote, ReportDraft, ReportReceipt } from './reports';

export type ReportPosition = { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } };
export const animals = ['Chó', 'Mèo', 'Khác'] as const;
export const situations = ['Bị thương', 'Mắc kẹt', 'Bị bỏ rơi', 'Chưa rõ'] as const;
export type PendingReport = Omit<ReportDraft, 'verificationToken'>;
export type ComposerDraft = {
  version: 1; updatedAt: number; phone: string; locationText: string; note: string; animal: string; situation: string;
  photo?: string; audio?: AudioNote; audioConsent?: boolean; position?: ReportPosition; pending?: PendingReport; receipt?: ReportReceipt;
};
export function emptyDraft(phone = ''): ComposerDraft {
  return { version: 1, updatedAt: Date.now(), phone, locationText: '', note: '', animal: '', situation: '' };
}
export function composeNote(draft: Pick<ComposerDraft, 'animal' | 'situation' | 'note'>) {
  return [draft.animal, draft.situation, draft.note.trim()].filter(Boolean).join(' · ');
}
export function hasValidPosition(position?: ReportPosition, now = Date.now()) {
  if (!position?.coords) return false;
  const { latitude, longitude, accuracy } = position.coords;
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
    accuracy != null && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100000 &&
    Number.isFinite(position.timestamp) && position.timestamp > 0 && position.timestamp <= now + 30000;
}
export function hasStrongPosition(position?: ReportPosition, now = Date.now()) {
  return hasValidPosition(position, now) && position!.coords.accuracy! <= 200;
}
export function hasDraft(draft: ComposerDraft) { return !!(draft.photo || draft.audio || draft.locationText?.trim() || draft.note || draft.animal || draft.situation || draft.pending); }
export function detailsIssues(draft: ComposerDraft, now = Date.now()) {
  const issues: Partial<Record<'photo' | 'position' | 'locationText' | 'phone' | 'note', string>> = {};
  if (!draft.photo) issues.photo = 'Chụp hoặc chọn một ảnh để trung tâm xem hiện trường.';
  const locationText = (draft.locationText || '').trim();
  if (locationText.length > 300) issues.locationText = 'Địa chỉ / mốc nhận biết tối đa 300 ký tự.';
  const p = draft.position;
  const strongGps = hasStrongPosition(p, now);
  const weakGps = hasValidPosition(p, now) && !strongGps;
  if (!strongGps && !locationText) {
    if (!p) issues.position = 'Lấy vị trí GPS hoặc nhập địa chỉ / mốc nhận biết bên dưới.';
    else if (weakGps) issues.position = 'GPS chưa đủ chính xác (> 200 m). Hãy lấy lại GPS hoặc nhập rõ địa chỉ / mốc nhận biết.';
    else if (!Number.isFinite(p.timestamp) || p.timestamp <= 0 || p.timestamp > now + 30000) issues.position = 'Thời gian ghi vị trí không hợp lệ. Hãy lấy lại tại hiện trường hoặc nhập địa chỉ.';
    else issues.position = 'Vị trí chưa đủ chính xác. Bấm Cập nhật vị trí hoặc nhập rõ địa chỉ / mốc nhận biết.';
  }
  const phone = draft.phone.replace(/[\s().-]/g, '');
  if (!/^0[0-9]{9}$/.test(phone) && !/^\+[1-9][0-9]{7,14}$/.test(phone)) issues.phone = 'Nhập số Việt Nam 10 chữ số hoặc số quốc tế có dấu +.';
  if (composeNote(draft).length > 500) issues.note = 'Thông tin tình huống và mô tả tối đa 500 ký tự.';
  return issues;
}
// Explicit fields keep OTP grants and other credentials out of local storage.
export function serializableDraft(draft: ComposerDraft): ComposerDraft {
  const { version, updatedAt, phone, note, animal, situation, photo, audioConsent } = draft;
  const locationText = typeof draft.locationText === 'string' ? draft.locationText : '';
  const audio = draft.audio ? { uri: draft.audio.uri, mime: draft.audio.mime, durationMs: draft.audio.durationMs } : undefined;
  const position = draft.position ? { timestamp: draft.position.timestamp, coords: { latitude: draft.position.coords.latitude, longitude: draft.position.coords.longitude, accuracy: draft.position.coords.accuracy } } : undefined;
  const receipt = draft.receipt ? { id: draft.receipt.id, code: draft.receipt.code, status: draft.receipt.status, createdAt: draft.receipt.createdAt, phoneVerification: draft.receipt.phoneVerification, trackingKey: draft.receipt.trackingKey } : undefined;
  let pending: PendingReport | undefined;
  if (draft.pending) {
    const { requestId, photo, phone, latitude, longitude, accuracy, capturedAt, locationText: pendingLocation, note, intake, audioConsent } = draft.pending;
    pending = {
      requestId, photo, phone, note, intake, audioConsent,
      ...(pendingLocation ? { locationText: pendingLocation } : {}),
      ...(latitude != null && longitude != null && accuracy != null && capturedAt != null ? { latitude, longitude, accuracy, capturedAt } : {}),
      audio: draft.pending.audio ? { uri: draft.pending.audio.uri, mime: draft.pending.audio.mime, durationMs: draft.pending.audio.durationMs } : undefined,
    };
  }
  return { version, updatedAt, phone, locationText, note, animal, situation, photo, audio, audioConsent, position, receipt, pending };
}
export function readDraft(value: unknown): ComposerDraft {
  if (!value || typeof value !== 'object') throw new Error('Bản nháp không đọc được.');
  const d = value as ComposerDraft;
  const locationText = d.locationText === undefined ? '' : d.locationText;
  if (typeof locationText !== 'string' || locationText.length > 300) throw new Error('Địa chỉ trong bản nháp không hợp lệ.');
  if (d.audio && (typeof d.audio.uri !== 'string' || !['audio/mp4', 'audio/webm', 'audio/ogg'].includes(d.audio.mime) || !Number.isFinite(d.audio.durationMs) || d.audio.durationMs <= 0 || d.audio.durationMs > 125000)) throw new Error('Bản ghi trong bản nháp không hợp lệ.');
  if (d.version !== 1 || !Number.isFinite(d.updatedAt) || typeof d.phone !== 'string' || d.phone.length > 24 || typeof d.note !== 'string' || d.note.length > 500 || !['', ...animals].includes(d.animal) || !['', ...situations].includes(d.situation) || (d.photo !== undefined && typeof d.photo !== 'string')) throw new Error('Bản nháp không hợp lệ.');
  if (d.position) {
    const p = d.position;
    if (!p.coords || !Number.isFinite(p.timestamp) || !Number.isFinite(p.coords.latitude) || Math.abs(p.coords.latitude) > 90 || !Number.isFinite(p.coords.longitude) || Math.abs(p.coords.longitude) > 180 || (p.coords.accuracy !== null && (!Number.isFinite(p.coords.accuracy) || p.coords.accuracy < 0))) throw new Error('Vị trí trong bản nháp không hợp lệ.');
  }
  if (d.pending) {
    const p = d.pending;
    if (JSON.stringify(p.audio) !== JSON.stringify(d.audio) || !!p.audioConsent !== !!d.audioConsent || (p.intake !== undefined && p.intake !== true)) throw new Error('Bản ghi đang chờ không khớp bản nháp.');
    if (d.receipt || composeNote(d).length > 500) throw new Error('Yêu cầu đang chờ không hợp lệ.');
    const pendingLocation = (p.locationText || '').trim();
    if (pendingLocation !== locationText.trim()) throw new Error('Yêu cầu đang chờ không khớp bản nháp.');
    const hasPendingCoords = p.latitude != null || p.longitude != null || p.accuracy != null || p.capturedAt != null;
    if (hasPendingCoords) {
      if (p.accuracy == null || !Number.isFinite(p.accuracy) || p.accuracy < 0 || (p.accuracy > 200 && !pendingLocation)) throw new Error('Yêu cầu đang chờ không hợp lệ.');
      if (!d.position || p.latitude !== d.position.coords.latitude || p.longitude !== d.position.coords.longitude || p.capturedAt !== d.position.timestamp || p.accuracy !== d.position.coords.accuracy) throw new Error('Yêu cầu đang chờ không khớp bản nháp.');
    } else if (!pendingLocation) {
      throw new Error('Yêu cầu đang chờ không hợp lệ.');
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(p.requestId) || !d.photo || p.photo !== d.photo || p.phone !== d.phone.replace(/[\s().-]/g, '') || p.note !== composeNote(d)) throw new Error('Yêu cầu đang chờ không khớp bản nháp.');
  }
  if (d.receipt && (typeof d.receipt.id !== 'string' || !/^[0-9]+$/.test(d.receipt.id) || d.receipt.code !== `TB-${d.receipt.id}` || !['cho_xac_minh', 'da_xac_minh', 'tu_choi'].includes(d.receipt.status) || !Number.isFinite(Date.parse(d.receipt.createdAt)))) throw new Error('Mã tiếp nhận không hợp lệ.');
  return serializableDraft({ ...d, locationText });
}
