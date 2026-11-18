import { API_URL } from './config';
import { ReportError } from './reports';
export const reportStages: Record<string, string> = {
  cho_xac_minh: 'Chờ xác minh', da_xac_minh: 'Đã xác minh', tu_choi: 'Không tiếp nhận',
  cho_phan_cong: 'Chờ phân công', da_phan_cong: 'Đã phân công nhóm', dang_di_chuyen: 'Đội đang di chuyển',
  dang_xu_ly: 'Đang cứu hộ', hoan_thanh: 'Đã hoàn thành', da_huy: 'Đã dừng ca',
};
export type TrackedReport = {
  id: string; code: string; description: string; status: string; createdAt: string; reviewedAt: string | null;
  priority: string | null; reason: string | null; phoneVerification: 'mock' | 'sms' | null;
  rescue: { id: string; status: string; startedAt: string | null; finishedAt: string | null; result: string | null } | null;
};
export async function loadMyReports(token: string, signal?: AbortSignal, keys?: string[]): Promise<TrackedReport[]> {
  if (!/^https?:\/\//i.test(API_URL)) throw new ReportError('Chưa cấu hình máy chủ tra cứu tin báo.');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timeout = setTimeout(cancel, 20000);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const response = await fetch(`${API_URL}/reports/${keys ? 'saved' : 'mine'}`, keys ? { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys }) } : { signal: controller.signal, headers: { 'X-Phone-Verification': token } });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true) throw new ReportError(response.status >= 500 ? 'Máy chủ đang bận. Hãy thử lại sau.' : payload?.message || 'Chưa tra cứu được tin báo.', false, payload?.code || '');
    if (!Array.isArray(payload.data) || payload.data.some((report: TrackedReport) => !report || typeof report.id !== 'string' || !/^[1-9][0-9]*$/.test(report.id) || report.code !== `TB-${report.id}` || !['cho_xac_minh', 'da_xac_minh', 'tu_choi'].includes(report.status) || typeof report.description !== 'string' || typeof report.createdAt !== 'string' || (report.rescue && !['cho_phan_cong', 'da_phan_cong', 'dang_di_chuyen', 'dang_xu_ly', 'hoan_thanh', 'da_huy'].includes(report.rescue.status)))) throw new ReportError('Dữ liệu phản hồi chưa hợp lệ. Hãy thử tải lại.');
    return payload.data;
  } catch (error) {
    if (error instanceof ReportError || signal?.aborted) throw error;
    throw new ReportError('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', cancel); }
}
