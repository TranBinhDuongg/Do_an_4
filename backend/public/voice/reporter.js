import { VoicePeer } from './peer.js';
const form = document.querySelector('#form');
const status = document.querySelector('#status');
const controls = document.querySelector('#controls');
const wait = document.querySelector('#wait');
const unsaved = document.querySelector('#unsaved');
let peer, pending, lastDetails, downloadUrl, parentOrigin;
function notifyHost() {
  const message = { type: 'voice-state', active: !!pending || !!peer && !peer.closed };
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));
  if (window.parent !== window && parentOrigin) {
    window.parent.postMessage(message, parentOrigin);
  }
}
// Prefill only changes the contact field; never starts a call or grants consent.
window.addEventListener('message', event => {
  if (event.source !== window.parent || window.parent === window || event.data?.type !== 'reporter-prefill') return;
  parentOrigin = event.origin;
  if (typeof event.data.phone === 'string' && /^[+0-9 ()-]{0,24}$/.test(event.data.phone)) document.querySelector('input[name="phone"]').value = event.data.phone;
  notifyHost();
});

fetch('/api/voice/config').then(response => response.json()).then(result => {
  if (!result.success) throw new Error('Không tải được cấu hình gọi.');
  document.querySelectorAll('[data-provider]').forEach(node => { node.textContent = result.data.aiProvider === 'gemini' ? 'Google Gemini' : 'OpenAI'; });
  document.querySelector('#start').disabled = false;
  document.querySelector('#availability').textContent = result.data?.aiVoiceAvailable ? `Nếu bạn đồng ý, sau khoảng ${result.data.aiWaitSeconds} giây chưa có người nhận, trợ lý AI sẽ tiếp nhận. Bạn có thể ngắt lời AI.` : 'Trợ lý AI chưa được bật tại trung tâm. Cuộc gọi vẫn chờ nhân viên tiếp nhận.';
}).catch(() => { document.querySelector('#availability').textContent = 'Chưa kiểm tra được trạng thái trợ lý AI.'; });

async function saveRecording() {
  if (!pending) return true;
  const { blob, call, headers } = pending;
  const data = new FormData(); data.append('recording', blob, blob.type === 'audio/mp4' ? 'call.mp4' : blob.type === 'audio/ogg' ? 'call.ogg' : 'call.webm');
  try {
    const response = await fetch(`/api/voice/calls/${call.id}/recording`, { method: 'POST', headers, body: data, signal: AbortSignal.timeout(30000) });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) throw new Error(result?.message || 'Chưa lưu được bản ghi. Máy chủ chưa phản hồi hợp lệ, hãy thử lưu lại.');
    pending = null; unsaved.hidden = true; URL.revokeObjectURL(downloadUrl);
    notifyHost();
    status.textContent = 'Đã lưu bản ghi. Thông tin sẽ được phân tích và chờ nhân viên kiểm tra; chưa phải xác nhận điều đội cứu hộ.';
    form.hidden = false; document.querySelector('#start').disabled = false;
    return true;
  } catch (error) {
    status.textContent = error.message; unsaved.hidden = false;
    URL.revokeObjectURL(downloadUrl); downloadUrl = URL.createObjectURL(blob);
    const link = document.querySelector('#download'); link.href = downloadUrl; link.download = `cuoc-goi-${call.id}.${blob.type === 'audio/mp4' ? 'mp4' : blob.type === 'audio/ogg' ? 'ogg' : 'webm'}`;
    return false;
  }
}
async function begin(details) {
  if (pending) return;
  lastDetails = details;
  document.querySelector('#start').disabled = true;
  document.querySelector('#mute').textContent = 'Tắt micro';
  status.textContent = 'Đang chuẩn bị micro…';
  peer = new VoicePeer({ onState: value => { status.textContent = value; wait.hidden = !peer?.aiMode; }, onFinished: async (blob, call) => {
    controls.hidden = true; wait.hidden = true;
    if (blob?.size && call?.handledBy === 'ai') {
      status.textContent = 'Đang lưu bản ghi cuộc gọi với AI…';
      pending = { blob, call, headers: { 'X-Call-Token': peer.headers['X-Call-Token'] } };
      await saveRecording();
    } else {
      form.hidden = false; document.querySelector('#start').disabled = false;
      status.textContent += ' · Cuộc gọi đã kết thúc. Chưa phải xác nhận điều phối cứu hộ.';
    }
    notifyHost();
  } });
  notifyHost();
  controls.hidden = false; form.hidden = true;
  try { await peer.call(details); }
  catch (error) { status.textContent = error.message; }
}
form.addEventListener('submit', async event => {
  event.preventDefault(); const data = new FormData(form);
  await begin({ name: data.get('name'), phone: data.get('phone'), consent: data.get('consent') === 'on', aiConsent: data.get('aiConsent') === 'on' });
});
document.querySelector('#mute').onclick = () => { document.querySelector('#mute').textContent = peer.mute() ? 'Bật micro' : 'Tắt micro'; };
document.querySelector('#speaker').onclick = () => peer.play().catch(() => { status.textContent = 'Chưa có âm thanh. Hãy kiểm tra quyền và loa.'; });
document.querySelector('#end').onclick = () => peer.end();
document.querySelector('#retry').onclick = async () => { document.querySelector('#retry').disabled = true; await saveRecording(); document.querySelector('#retry').disabled = false; };
wait.onclick = async () => { wait.disabled = true; await peer.end(); if (!pending) await begin({ ...lastDetails, aiConsent: false }); wait.disabled = false; };
window.addEventListener('beforeunload', event => { if (peer && !peer.closed || pending) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('pagehide', () => {
  peer?.local?.getTracks().forEach(track => track.stop());
  if (peer?.callInfo && !peer.closed) void fetch(`/api/voice/calls/${peer.callInfo.id}/end`, { method: 'POST', headers: { ...peer.headers, 'Content-Type': 'application/json' }, body: '{}', keepalive: true }).catch(() => {});
});
