import { useEffect, useRef, useState } from 'react';
import { reportPhoto, reportAudio, analyzeReportAudio } from '../../services/dispatch';
import { stages, priorities, sources, hasCoordinates, stateOf, isClosed, dateTime } from './dispatch-model';

export function StatusBadge({ status }) {
  const tone = ['tu_choi', 'da_huy'].includes(status) ? 'danger' : status === 'hoan_thanh' ? 'success' : ['cho_xac_minh', 'cho_phan_cong', 'da_phan_cong'].includes(status) ? 'warning' : 'muted';
  return <span className={`coord-badge ${tone}`}>{stages[status] || status}</span>;
}
function Photo({ session, id }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); let objectUrl;
    setUrl(''); setError('');
    reportPhoto(session, id, controller.signal).then(blob => {
      if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [session, id, attempt]);
  return <div className="live-photo">{url ? <a href={url} target="_blank" rel="noreferrer" aria-label="Mở ảnh hiện trường đầy đủ"><img src={url} alt="Ảnh hiện trường do người báo tin cung cấp" /></a> : <div className="live-photo-empty" role="status">{error || 'Đang tải ảnh hiện trường…'}{error && <button className="coord-secondary" onClick={() => setAttempt(value => value + 1)}>Thử tải ảnh lại</button>}</div>}</div>;
}
function ReviewForm({ onAction, busy }) {
  const [decision, setDecision] = useState('da_xac_minh');
  return <form className="coord-action-form live-action" onSubmit={event => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    onAction('review', { status: decision, priority: data.get('priority'), reason: data.get('reason') });
  }}><h3>Xác minh tin báo</h3><p>Kiểm tra hiện trường và liên hệ người báo trước khi quyết định.</p><fieldset disabled={busy}>
    <label>Kết quả<select value={decision} onChange={event => setDecision(event.target.value)}><option value="da_xac_minh">Tiếp nhận & mở ca cứu hộ</option><option value="tu_choi">Không tiếp nhận</option></select></label>
    {decision === 'da_xac_minh' ? <label>Mức ưu tiên<select name="priority" defaultValue="binh_thuong">{Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label> : <label>Lý do gửi đến người báo tin<textarea name="reason" required maxLength={1000} placeholder="Giải thích rõ lý do không thể tiếp nhận…" /></label>}
    <button className="coord-primary coord-full" disabled={busy}>{busy ? 'Đang lưu…' : decision === 'da_xac_minh' ? 'Xác minh & mở ca' : 'Lưu kết quả không tiếp nhận'}</button>
  </fieldset></form>;
}
function AudioEvidence({ session, report }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState(report.audioAnalysis);
  const [analyzing, setAnalyzing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const analysisAbort = useRef(null);
  useEffect(() => {
    const controller = new AbortController(); let objectUrl;
    reportAudio(session, report.id, controller.signal).then(blob => {
      if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); setError(''); }
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [session, report.id, attempt]);
  useEffect(() => () => analysisAbort.current?.abort(), []);
  async function analyze() {
    if (analyzing) return;
    setAnalyzing(true); setError('');
    const controller = new AbortController(); analysisAbort.current = controller;
    const timer = setTimeout(() => controller.abort(), 240000);
    try { const result = await analyzeReportAudio(session, report.id, controller.signal); if (!controller.signal.aborted) setAnalysis(result); }
    catch (failure) { setError(controller.signal.aborted ? 'Phân tích chưa phản hồi. Bản ghi vẫn được giữ; thử lại sau.' : failure.message); }
    finally { clearTimeout(timer); if (analysisAbort.current === controller) { setAnalyzing(false); analysisAbort.current = null; } }
  }
  return <section className="live-audio-evidence"><h3>Lời nhắn từ hiện trường</h3>
    {url ? <audio controls preload="metadata" src={url} aria-label="Bản ghi của người báo tin" style={{ width: '100%' }} /> : <button className="coord-secondary" onClick={() => setAttempt(value => value + 1)}>Tải bản ghi</button>}
    {!!error && <p role="alert">{error}</p>}
    {analysis ? <><p><strong>AI gợi ý · cần đối chiếu bản ghi</strong></p><p>{analysis.draft?.summary || analysis.draft?.description}</p><dl><dt>Tình trạng</dt><dd>{analysis.draft?.description || 'Chưa rõ'}</dd><dt>Vị trí được nói</dt><dd>{analysis.draft?.location || 'Chưa rõ'}</dd><dt>Cần hỏi thêm</dt><dd>{analysis.draft?.missingInformation || 'Nhân viên kiểm tra lại trước khi tiếp nhận.'}</dd><dt>Mức ưu tiên gợi ý</dt><dd>{analysis.draft?.priority} · {analysis.draft?.priorityReason}</dd></dl><details><summary>Xem bản chép lời</summary><p style={{ whiteSpace: 'pre-wrap' }}>{analysis.transcript}</p></details></> : report.audioConsent ? <button disabled={analyzing} className="coord-secondary" onClick={() => void analyze()}>{analyzing ? 'Đang chép lời và phân tích…' : 'Chép lời & gợi ý bằng AI'}</button> : <p>Người báo chỉ cho phép nhân viên nghe bản ghi; chưa đồng ý gửi đến dịch vụ AI.</p>}
  </section>;
}
function AssignmentForm({ staff, report, onAction, busy }) {
  const previousMembers = report.assignments.filter(person => ['cho_nhan', 'da_nhan'].includes(person.status));
  const [members, setMembers] = useState(() => previousMembers.map(person => person.id));
  const [leader, setLeader] = useState(report.leader);
  const adjusting = stateOf(report) !== 'cho_phan_cong';
  const available = staff.filter(person => !person.busy || previousMembers.some(member => member.personId === person.personId));
  const selected = available.filter(person => members.includes(person.id));
  return <form className="coord-action-form live-action" onSubmit={event => {
    event.preventDefault(); onAction('assign', { members, leader, note: new FormData(event.currentTarget).get('note'), expectedStatus: stateOf(report), expectedRevision: String(report.timeline[0]?.id || '0') });
  }}><h3>Phân công nhóm cứu hộ</h3><p>Nhân sự đang có ca được khóa để tránh phân công trùng.</p><fieldset disabled={busy}>
    <legend>Nhân viên sẵn sàng</legend>
    {!available.length && <p>Chưa có nhân sự sẵn sàng. Kiểm tra mục Nhân sự cứu hộ hoặc tải lại sau.</p>}
    {available.map(person => <label className="live-staff-choice" key={person.id}><input type="checkbox" checked={members.includes(person.id)} disabled={selected.some(other => other.personId === person.personId && other.id !== person.id)} onChange={event => {
      setMembers(values => event.target.checked ? [...values, person.id] : values.filter(id => id !== person.id));
      if (!event.target.checked && leader === person.personId) setLeader('');
    }} /><span>{person.name}<small>{person.role}</small></span></label>)}
    <label>Người phụ trách<select required value={leader} onChange={event => setLeader(event.target.value)}><option value="">Chọn trong nhóm</option>{selected.map(person => <option value={person.personId} key={person.id}>{person.name}</option>)}</select></label>
    <label>{adjusting ? 'Nhiệm vụ và lý do điều chỉnh' : 'Nhiệm vụ'}<textarea name="note" required maxLength={1000} placeholder={adjusting ? 'Ghi rõ lý do thay đổi nhóm và nhiệm vụ của các thành viên…' : 'Nêu việc cần làm, dụng cụ và lưu ý tại hiện trường…'} /></label>
    {members.length !== selected.length && <p role="alert">Có nhân viên không còn sẵn sàng. Hãy tải lại hồ sơ trước khi chọn nhóm.</p>}
    <p>Liên hệ nhóm để thông báo nhiệm vụ. Thông báo đẩy đến app nhân viên chưa được kết nối.</p>
    <button className="coord-primary coord-full" disabled={busy || !members.length || !leader || members.length !== selected.length}>{busy ? 'Đang lưu…' : adjusting ? 'Lưu điều chỉnh nhóm' : 'Lưu phân công'}</button>
  </fieldset></form>;
}
function ProgressForm({ report, onAction, busy }) {
  const current = stateOf(report);
  const next = { da_phan_cong: 'dang_di_chuyen', dang_di_chuyen: 'dang_xu_ly', dang_xu_ly: 'hoan_thanh' }[current];
  const [cancel, setCancel] = useState(false);
  const target = cancel ? 'da_huy' : next;
  const closed = ['hoan_thanh', 'da_huy'].includes(target);
  return <div className="live-action"><h3>Cập nhật ca cứu hộ</h3>{!cancel && next && <p>Chỉ cập nhật sau khi người phụ trách nhóm xác nhận qua liên hệ trực tiếp.</p>}
    {(next || cancel) && <form className="coord-action-form" onSubmit={event => { event.preventDefault(); onAction('progress', { expectedStatus: current, expectedRevision: String(report.timeline[0]?.id || '0'), status: target, note: new FormData(event.currentTarget).get('note') }); }}><fieldset disabled={busy}>
      <label>{closed ? 'Kết quả hiển thị cho người báo tin' : 'Nội dung xác nhận từ nhóm'}<textarea required name="note" maxLength={1000} placeholder={closed ? 'Ghi rõ kết quả, nơi tiếp nhận hoặc lý do dừng ca…' : 'Ai xác nhận, thời điểm và tình hình thực tế…'} /></label>
      <button className="coord-primary coord-full" disabled={busy}>{busy ? 'Đang lưu…' : cancel ? 'Xác nhận hủy ca' : `Ghi nhận: ${stages[next]}`}</button>
    </fieldset></form>}
    <button className="live-text-button" disabled={busy} onClick={() => setCancel(value => !value)}>{cancel ? 'Quay lại cập nhật tiến độ' : 'Không thể tiếp tục? Hủy ca'}</button>
  </div>;
}
export function ReportDetail({ report, session, staff, busy, onAction }) {
  const hasCoords = hasCoordinates(report);
  const isPhoneSource = report.source === 'cuoc_goi_sim' || report.source === 'cuoc_goi_internet';
  const sourceLabel = sources[report.source] || 'App báo tin';
  return <>
    {report.hasPhoto === false ? <div className="live-photo live-photo-none"><div className="live-photo-placeholder"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg><div><strong>Không có ảnh hiện trường</strong><p>{report.source === 'cuoc_goi_sim' ? 'Tin tiếp nhận qua cuộc gọi SIM.' : report.source === 'cuoc_goi_internet' ? 'Tin tiếp nhận từ cuộc gọi Internet.' : 'Tin báo này chưa đính kèm ảnh hiện trường.'}</p></div></div></div> : <Photo session={session} id={report.id} />}
    <div className="coord-detail-content"><div className="live-detail-label"><div className="live-detail-badges"><StatusBadge status={stateOf(report)} />{report.source && report.source !== 'app' && <span className="live-source-pill">{sourceLabel}</span>}</div><span>{report.code}</span></div>
      <h2>{report.description || (report.hasPhoto === false ? 'Tin báo tiếp nhận qua điện thoại' : 'Tin báo bằng ảnh hiện trường')}</h2>
      {report.hasAudio && <AudioEvidence key={report.id} session={session} report={report} />}
      {hasCoords && report.locatedAt && new Date(report.createdAt) - new Date(report.locatedAt) > 300000 && <p className="live-feedback">Tin gửi muộn: tọa độ được lưu lúc ở hiện trường, không phải vị trí người báo khi gửi. Kiểm tra thời điểm GPS bên dưới.</p>}
      {report.priority && <span className={`coord-badge ${report.priority === 'khan_cap' ? 'danger' : 'warning'}`}>{priorities[report.priority]}</span>}
      <dl>
        <dt>Nguồn tin</dt><dd>{sourceLabel}</dd>
        <dt>Gửi lúc</dt><dd>{dateTime(report.createdAt)}</dd>
        <dt>Liên hệ</dt><dd><a href={`tel:${report.phone}`}>{report.phone}</a></dd>
        <dt>Xác thực số</dt><dd>{isPhoneSource ? 'Tiếp nhận trực tiếp qua cuộc gọi' : report.phoneVerification === 'sms' ? 'Đã xác thực SMS' : report.phoneVerification === 'mock' ? 'OTP mô phỏng · dữ liệu thử' : 'Chưa có xác thực SMS'}</dd>
        {report.locationText && <><dt>Địa điểm mô tả</dt><dd>{report.locationText}{!hasCoords && <a className="live-map-link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(report.locationText)}`}>Tìm địa chỉ trên bản đồ ↗</a>}</dd></>}
        <dt>Tọa độ GPS</dt><dd>{hasCoords ? <>{report.latitude.toFixed(6)}, {report.longitude.toFixed(6)}{report.accuracy != null && <small className="live-subtext">Sai số khoảng {Math.ceil(report.accuracy)} m</small>}<a className="live-map-link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${report.latitude},${report.longitude}`}>Mở vị trí trên bản đồ ↗</a></> : <span className="live-muted-note">Chưa có tọa độ GPS (điều phối theo địa điểm mô tả)</span>}</dd>
        {hasCoords && report.locatedAt && <><dt>GPS ghi lúc</dt><dd>{dateTime(report.locatedAt)}</dd></>}
        {report.reviewedAt && <><dt>Xác minh lúc</dt><dd>{dateTime(report.reviewedAt)}</dd></>}
      </dl>
      {report.reason && <div className="live-feedback"><strong>Lý do không tiếp nhận</strong><p>{report.reason}</p></div>}
      {report.rescue?.result && <div className="live-feedback"><strong>Kết quả ca cứu hộ</strong><p>{report.rescue.result}</p></div>}
      {report.status === 'cho_xac_minh' && <ReviewForm busy={busy} onAction={onAction} />}
      {stateOf(report) === 'cho_phan_cong' && <AssignmentForm report={report} staff={staff} busy={busy} onAction={onAction} />}
      {report.assignments.length > 0 && <section className="live-assigned"><h3>Nhóm cứu hộ · CH-{report.rescue.id}</h3>{report.assignments.map(person => <div key={person.id}><strong>{person.name}{person.personId === report.leader ? ' · Phụ trách' : ''}</strong><p>{person.role} · {person.status === 'cho_nhan' ? 'Chờ xác nhận qua liên hệ' : person.status === 'da_nhan' ? 'Đã xác nhận tham gia' : person.status === 'tu_choi' ? 'Đã từ chối' : 'Đã hủy phân công'}</p><small>{person.task}</small></div>)}</section>}
      {report.rescue && !isClosed(report) && <ProgressForm key={stateOf(report)} report={report} busy={busy} onAction={onAction} />}
      {report.rescue && !isClosed(report) && stateOf(report) !== 'cho_phan_cong' && <details className="coord-exception"><summary>Bổ sung / điều chỉnh nhân sự</summary><AssignmentForm key={report.timeline[0]?.id || '0'} report={report} staff={staff} busy={busy} onAction={onAction} /></details>}
      <section className="coord-timeline"><h3>Nhật ký xử lý</h3><ol>{report.timeline.map(entry => <li key={entry.id}><strong>{entry.note}</strong><br />{dateTime(entry.createdAt)} · {entry.author}</li>)}{report.reviewedAt && <li>{stages[report.status]} · {dateTime(report.reviewedAt)}</li>}<li>Nhận tin từ {report.source === 'cuoc_goi_sim' ? 'cuộc gọi SIM' : report.source === 'cuoc_goi_internet' ? 'cuộc gọi Internet' : 'người báo'} · {dateTime(report.createdAt)}</li></ol></section>
    </div>
  </>;
}
