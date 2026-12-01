const base = `${(import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')}/reports`;
export async function dispatchRequest(session, path = '', body, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 20000);
  try {
    const response = await fetch(`${base}/dispatch${path}`, {
      method: body ? 'POST' : 'GET', signal: controller.signal,
      headers: { Authorization: `Bearer ${session.accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.success !== true) throw Object.assign(new Error(response.status >= 500 ? 'Máy chủ chưa xử lý được yêu cầu. Hãy tải lại trước khi thử lại.' : result?.message || 'Không thực hiện được yêu cầu.'), { status: response.status });
    return result.data;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error.status) throw error;
    throw new Error(body ? 'Chưa xác nhận được kết quả lưu. Hãy tải lại để kiểm tra trước khi thử lại.' : 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export function createManualReport(session, payload, signal) {
  return dispatchRequest(session, '/manual', payload, signal);
}
export async function reportPhoto(session, id, signal) {
  const response = await fetch(`${base}/${id}/photo`, { signal, headers: { Authorization: `Bearer ${session.accessToken}` } });
  if (!response.ok) throw new Error(response.status === 404 ? 'Tin này không có ảnh hiện trường.' : 'Chưa tải được ảnh. Hãy thử lại.');
  return response.blob();
}
export async function reportAudio(session, id, signal) {
  const response = await fetch(`${base}/${id}/audio`, { signal, headers: { Authorization: `Bearer ${session.accessToken}` } });
  if (!response.ok) throw new Error('Chưa tải được bản ghi. Hãy thử lại.');
  return response.blob();
}
export async function analyzeReportAudio(session, id, signal) {
  const response = await fetch(`${base}/${id}/analyze-audio`, { method: 'POST', signal, headers: { Authorization: `Bearer ${session.accessToken}` } });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.message || 'Chưa phân tích được bản ghi. Bạn vẫn có thể nghe và xác minh trực tiếp.');
  return result.data;
}
