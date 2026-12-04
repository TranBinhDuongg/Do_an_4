import { useEffect, useRef, useState } from 'react';
import { readSession } from '../../services/auth';
import './cuoc-goi.css';

const base = `${(import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')}/voice`;
export function CuocGoi({ onIntake, onIntakeSaved, onOpenReport, user, session, onRinging }) {
  const [calls, setCalls] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(null);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null);
  const [openCase, setOpenCase] = useState(true);
  const [playback, setPlayback] = useState('');
  const [muted, setMuted] = useState(false);
  const [pendingRecording, setPendingRecording] = useState(null);
  const [ready, setReady] = useState(false);
  const [presenceError, setPresenceError] = useState('');
  const [aiConfig, setAIConfig] = useState(null);
  const selectedRef = useRef(null);
  const draftDirty = useRef(false);
  selectedRef.current = selected;
  const sessionId = useRef(crypto.randomUUID());
  const readiness = useRef(false);
  readiness.current = ready && !busy && !active && !pendingRecording;
  const peer = useRef(null);
  const alive = useRef(true);
  const playbackRef = useRef('');
  const unsavedRecording = useRef(false);
  const onIntakeRef = useRef(onIntake); onIntakeRef.current = onIntake;
  const headers = () => ({ Authorization: `Bearer ${session?.accessToken || readSession()?.accessToken || ''}` });
  useEffect(() => { onRinging?.(calls.filter(call => call.status === 'ringing').length); }, [calls, onRinging]);
  async function request(path, body, method) {
    const multipart = body instanceof FormData;
    const response = await fetch(`${base}${path}`, { method: method || (body ? 'POST' : 'GET'),
      headers: { ...headers(), ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? multipart ? body : JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path.endsWith('/analyze') ? 240000 : 30000) });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) throw new Error(result?.message || (response.status === 429 ? 'Đã vượt giới hạn yêu cầu. Vui lòng chờ rồi thử lại.' : 'Không thực hiện được yêu cầu cuộc gọi. Máy chủ chưa phản hồi hợp lệ.'));
    return result.data;
  }
  async function refresh() {
    await request('/presence', { sessionId: sessionId.current, ready: readiness.current });
    if (alive.current) setPresenceError('');
    const rows = await request('/calls');
    if (!alive.current) return;
    setCalls(rows);
    const latest = rows.find(row => row.id === selectedRef.current?.id);
    if (latest) {
      setSelected(latest);
      if (!draftDirty.current && latest.analysis?.draft) setDraft({ ...latest.analysis.draft, reporter: latest.analysis.draft.reporter || latest.name, phone: latest.analysis.draft.phone || latest.phone });
    }
    for (const row of rows) if (row.intake) onIntakeRef.current(row.intake);
  }
  useEffect(() => {
    void request('/presence', { sessionId: sessionId.current, ready: readiness.current }).then(() => {
      if (alive.current) setPresenceError('');
    }).catch(error => { if (alive.current) setPresenceError(error.message); });
  }, [ready, busy, active, pendingRecording]);
  useEffect(() => {
    alive.current = true;
    void request('/config').then(value => { if (alive.current) setAIConfig(value); }).catch(() => {});
    let timer;
    const poll = async () => { try { await refresh(); } catch (error) { if (alive.current) setMessage(error.message); } finally { if (alive.current) timer = setTimeout(poll, 2500); } };
    void poll();
    const leave = event => { if (peer.current && !peer.current.closed || unsavedRecording.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', leave);
    return () => { alive.current = false; clearTimeout(timer); window.removeEventListener('beforeunload', leave); void request('/presence', { sessionId: sessionId.current, ready: false }).catch(() => {}); void peer.current?.end(); URL.revokeObjectURL(playbackRef.current); };
  }, []);
  async function uploadRecording(blob, call) {
    unsavedRecording.current = true;
    setPendingRecording({ blob, call });
    try {
      const form = new FormData(); form.append('recording', blob, blob.type === 'audio/mp4' ? 'call.mp4' : 'call.webm');
      const saved = await request(`/calls/${call.id}/recording`, form);
      unsavedRecording.current = false;
      setPendingRecording(null); setSelected(saved); setDraft({ title: '', reporter: saved.name, phone: saved.phone, location: '', animal: '', priority: 'Thông thường', description: '' }); await refresh();
      setMessage('Đã lưu ghi âm hai chiều. Có thể nghe lại và phân tích sau cuộc gọi.');
    } catch (error) { setMessage(`Chưa lưu được bản ghi: ${error.message} Giữ trang mở và thử lưu lại.`); }
  }
  async function accept(call) {
    if (!ready || busy || active || pendingRecording) return;
    setBusy(true); setMessage('Đang chuẩn bị micro…'); setMuted(false);
    try {
      const { VoicePeer } = await import(/* @vite-ignore */ `${base}/ui/peer.js`);
      peer.current = new VoicePeer({ base, headers: headers(), onState: setMessage, onFinished: async (blob, info) => {
        if (!alive.current) return;
        setActive(null);
        if (blob?.size && info) await uploadRecording(blob, info);
        else { setMessage(previous => `${previous} · Cuộc gọi đã kết thúc; chưa có bản ghi âm thanh.`); await refresh().catch(() => {}); }
      } });
      await peer.current.answer(call); setActive(call);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  function select(call) {
    draftDirty.current = false;
    URL.revokeObjectURL(playbackRef.current); playbackRef.current = ''; setPlayback('');
    setSelected(call); setOpenCase(true); setDraft(call.intake || call.analysis?.draft || { title: '', reporter: call.name, phone: call.phone, location: '', animal: '', priority: 'Thông thường', description: '' });
  }
  async function perform(action) { setBusy(true); try { await action(); } catch (error) { setMessage(error.message); } finally { setBusy(false); } }
  async function listen() {
    const response = await fetch(`${base}/calls/${selected.id}/recording`, { headers: headers(), signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Không tải được bản ghi. Kiểm tra phiên đăng nhập.');
    URL.revokeObjectURL(playbackRef.current); playbackRef.current = URL.createObjectURL(await response.blob()); setPlayback(playbackRef.current);
  }
  async function analyze() {
    setMessage('Đang chép lời và phân tích bản ghi…');
    const analysis = await request(`/calls/${selected.id}/analyze`, {});
    setSelected({ ...selected, analysis });
    draftDirty.current = false;
    setDraft({ ...analysis.draft, reporter: analysis.draft.reporter || selected.name, phone: analysis.draft.phone || selected.phone });
    setMessage('Đã có gợi ý. Kiểm tra lại địa chỉ, số liên hệ và mức ưu tiên trước khi lưu.'); await refresh();
  }
  async function save(event) {
    event.preventDefault();
    await perform(async () => {
      const intake = await request(`/calls/${selected.id}/intake`, { ...draft, openCase });
      onIntake(intake); onIntakeSaved?.(intake); setSelected({ ...selected, intake });
      setMessage(`Đã lưu tin ${intake.reportCode || intake.id} vào hộp tin điều phối.`); await refresh();
    });
  }
  const ringing = calls.filter(call => call.status === 'ringing');
  const aiLive = calls.filter(call => ['ai_connecting', 'ai_active'].includes(call.status));
  const aiReview = calls.filter(call => call.status === 'ended' && call.handledBy === 'ai' && !call.intake);
  return <section className="voice-panel" aria-label="Cuộc gọi Internet">
    <div className="voice-heading"><div><h2>Cuộc gọi qua Internet</h2><p>Nhận từ app người báo tin · Ghi âm hai chiều · Phân tích sau cuộc gọi</p></div><a href={`${base}/ui/`} target="_blank" rel="noreferrer">Mở trang gọi thử ↗</a></div>
    <div className="voice-actions"><button className={ready ? 'coord-secondary' : 'coord-primary'} aria-pressed={ready} onClick={() => setReady(value => !value)}>{ready ? 'Tạm ngừng nhận cuộc' : 'Bật sẵn sàng nhận cuộc'}</button><span>{presenceError ? `Chưa cập nhật trạng thái trực: ${presenceError}` : !ready ? 'Đang tạm ngừng nhận cuộc' : active || busy || pendingRecording ? 'Đang bận xử lý' : 'Sẵn sàng · Tự động phân cuộc đang bật'}</span></div>
    <p>Hệ thống chọn ngẫu nhiên trong những nhân viên đang sẵn sàng. Nhân viên rảnh khác vẫn có thể nhận thay. Sau 15 giây chưa nhận, cuộc gọi được phân lại.</p>
    <p>{aiConfig?.aiVoiceAvailable ? `AI tiếp nhận sau ${aiConfig.aiWaitSeconds} giây chưa ai nhận, khi người gọi đồng ý. Phân tích tự động ${aiConfig.autoAnalyze ? 'đang bật' : 'đang tắt'}.` : 'AI thoại chưa được cấu hình tại máy chủ. Cuộc gọi tiếp tục chờ nhân viên.'}</p>
    <p className="voice-message" role="status">{message || 'Đang chờ cuộc gọi. Người gọi cần đồng ý ghi âm trước khi kết nối.'}</p>
    {ringing.map(call => {
      const mine = call.assignment?.dispatcherId === user?.id;
      return <div className={`voice-incoming${mine ? ' voice-assigned' : ''}`} key={call.id}><div><strong>{mine ? 'Được phân cho bạn' : 'Cuộc gọi đến'} · {call.name}</strong><p>{call.phone} · Số do người gọi cung cấp · Đã đồng ý ghi âm</p><p>{call.assignment ? mine ? 'Bạn đang rảnh và được hệ thống chọn tiếp nhận.' : `Đang báo cho ${call.assignment.name}. Bạn vẫn có thể nhận thay khi rảnh.` : 'Đang tìm nhân viên sẵn sàng.'}</p></div><button className="coord-primary" disabled={!ready || busy || !!active || !!pendingRecording} onClick={() => accept(call)}>{call.assignment && !mine ? 'Nhận thay' : 'Nhận cuộc gọi'}</button></div>;
    })}
    {(aiLive.length > 0 || aiReview.length > 0) && <div className="voice-ai-queue"><h3>Trợ lý AI · {aiLive.length} đang tiếp nhận · {aiReview.length} chờ xác minh</h3>{[...aiLive, ...aiReview].map(call => <div className="voice-incoming" key={call.id}><div><strong>{call.name} · {call.phone}</strong><p>{call.status === 'ai_connecting' ? 'Đang kết nối AI' : call.status === 'ai_active' ? 'AI đang hỏi thông tin cứu hộ' : call.analysis ? 'Đã phân tích · Cần nhân viên xác minh' : call.analysisState?.status === 'processing' ? 'Đang phân tích nội dung' : call.analysisState?.message || 'Cần kiểm tra nội dung đã tiếp nhận'}</p></div><button className="coord-secondary" onClick={() => select(call)}>Xem nội dung AI tiếp nhận</button></div>)}</div>}
    {active && <div className="voice-actions"><strong>Đang kết nối: {active.name}</strong><button className="coord-secondary" onClick={() => setMuted(peer.current.mute())}>{muted ? 'Bật micro' : 'Tắt micro'}</button><button className="coord-secondary" onClick={() => perform(() => peer.current.play())}>Bật loa</button><button className="voice-end" onClick={() => perform(() => peer.current.end())}>Kết thúc</button></div>}
    {pendingRecording && <div className="voice-actions"><strong>Bản ghi chưa lưu lên máy chủ</strong><button disabled={busy} className="coord-primary" onClick={() => perform(() => uploadRecording(pendingRecording.blob, pendingRecording.call))}>Thử lưu lại</button><button className="coord-secondary" onClick={() => { const url = URL.createObjectURL(pendingRecording.blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `cuoc-goi-${pendingRecording.call.id}.${pendingRecording.blob.type === 'audio/mp4' ? 'mp4' : 'webm'}`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }}>Tải bản ghi về máy</button></div>}
    <details className="voice-history"><summary>Lịch sử cuộc gọi ({calls.filter(call => call.status === 'ended').length})</summary><div className="voice-history-list">{calls.filter(call => call.status === 'ended').slice(0, 20).map(call => <button className="coord-secondary" key={call.id} onClick={() => select(call)}>{call.name} · {new Date(call.createdAt).toLocaleString('vi-VN')} · {call.intake ? (call.intake.reportCode || 'Đã lưu tin') : call.recording ? 'Có bản ghi' : 'Chưa có bản ghi'}</button>)}</div></details>
    {selected && <div className="voice-review"><div className="voice-heading"><h3>Kiểm tra cuộc gọi · {selected.name}</h3><button className="coord-secondary" onClick={() => { setSelected(null); setDraft(null); URL.revokeObjectURL(playbackRef.current); setPlayback(''); }}>Đóng</button></div>
      <div className="voice-actions">{selected.recording && <button className="coord-secondary" disabled={busy} onClick={() => perform(listen)}>Nghe lại bản ghi</button>}{selected.status === 'ended' && (selected.recording || selected.ai?.turns?.some(turn => turn.role === 'caller')) && <button className="coord-primary" disabled={busy || !!active || selected.analysisState?.status === 'processing'} onClick={() => perform(analyze)}>{selected.analysis ? 'Xem kết quả phân tích AI' : 'Phân tích / thử lại bằng AI'}</button>}</div>
      <p>AI dùng dịch vụ {aiConfig?.aiProvider === 'gemini' ? 'Google Gemini' : 'OpenAI'} để chép lời và trích xuất thông tin. Gợi ý cần được nhân viên xác minh trước khi lưu tin.</p>
      {selected.analysisState && <p role="status">{selected.analysisState.status === 'processing' ? 'Đang tự động phân tích…' : selected.analysisState.status === 'completed' ? 'Phân tích hoàn tất · Chờ xác minh' : selected.analysisState.message}</p>}
      {selected.ai?.turns?.length > 0 && <details open={selected.status !== 'ended'}><summary>Lời thoại với AI ({selected.ai.turns.length} lượt)</summary><div className="voice-transcript">{selected.ai.turns.map(turn => <p key={`${turn.role}-${turn.id}`}><strong>{turn.role === 'caller' ? 'Người báo' : 'Trợ lý AI'}:</strong> {turn.text}</p>)}</div></details>}
      {playback && <audio controls src={playback} />}
      {selected.analysis && <><details><summary>Bản chép lời</summary><p className="voice-transcript">{selected.analysis.transcript}</p></details><p><strong>Cần xác minh:</strong> {selected.analysis.draft.missingInformation || 'Kiểm tra toàn bộ thông tin với người báo.'}</p></>}
      {selected.analysis && <div className="voice-ai-summary"><p><strong>Tóm tắt:</strong> {selected.analysis.draft.summary || selected.analysis.draft.description}</p><p><strong>Nguy cơ được báo:</strong> {selected.analysis.draft.risks || 'Chưa rõ'}</p><p><strong>Căn cứ ưu tiên:</strong> {selected.analysis.draft.priorityReason || 'Cần nhân viên đánh giá'}</p><p><strong>Người báo ở hiện trường:</strong> {selected.analysis.draft.callerAtScene || 'Chưa rõ'}</p></div>}
      {draft && selected.status === 'ended' && <form className="voice-form" onSubmit={save}><p>Có thể nhập thủ công khi chưa phân tích được. Tin đã lưu sẽ được tạo thành hồ sơ thật trong Hộp tin hiện trường.</p>{[['title', 'Nội dung tin báo'], ['reporter', 'Người báo'], ['phone', 'Số liên hệ'], ['location', 'Địa điểm hiện trường'], ['animal', 'Động vật và số lượng']].map(([key, label]) => <label key={key}>{label}<input required maxLength={key === 'title' ? 120 : 300} disabled={!!selected.intake} value={draft[key] || ''} onChange={event => { draftDirty.current = true; setDraft({ ...draft, [key]: event.target.value }); }} /></label>)}<label>Mức ưu tiên đề xuất<select disabled={!!selected.intake} value={draft.priority} onChange={event => { draftDirty.current = true; setDraft({ ...draft, priority: event.target.value }); }}>{['Thông thường', 'Cao', 'Khẩn cấp'].map(value => <option key={value}>{value}</option>)}</select></label><label className="voice-wide">Mô tả<textarea required maxLength={3000} disabled={!!selected.intake} value={draft.description} onChange={event => { draftDirty.current = true; setDraft({ ...draft, description: event.target.value }); }} /></label>{!selected.intake && <label className="voice-wide live-checkbox"><input type="checkbox" checked={openCase} onChange={event => setOpenCase(event.target.checked)} /><span>Đã xác minh qua cuộc gọi & mở ca cứu hộ ngay</span></label>}<div className="voice-actions voice-wide"><button className="coord-primary" disabled={busy || !!selected.intake}>{selected.intake ? `Đã tạo hồ sơ ${selected.intake.reportCode || selected.intake.id}` : 'Xác nhận & lưu vào hộp tin'}</button>{selected.intake?.reportId && <button type="button" className="coord-secondary" onClick={() => onOpenReport?.(selected.intake.reportId)}>Mở hồ sơ {selected.intake.reportCode || `TB-${selected.intake.reportId}`} →</button>}</div></form>}
    </div>}
  </section>;
}
