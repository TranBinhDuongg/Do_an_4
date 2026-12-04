import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createManualReport, dispatchRequest } from '../../services/dispatch';
import { CuocGoi } from './CuocGoi';
import { ManualIntakeModal } from './ManualIntakeModal';
import { ReportDetail, StatusBadge } from './ReportDetail';
import { stages, priorities, sources, hasCoordinates, stateOf, isClosed, filterReports, dateTime } from './dispatch-model';
import './dieu-phoi.css';
import './live-dispatch.css';
import './rescue-workspace.css';

function NavIcon({ index }) {
  const paths = ['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z', 'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M20 8v6 M17 11h6', 'M12 8v4l3 2 M3 12a9 9 0 1 0 3-7 M3 3v5h5', 'M4 13v-2a8 8 0 0 1 16 0v2 M4 12H2v7h4v-7z M20 12h2v7h-4v-7z'];
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[index]} /></svg>;
}
const pages = ['Tổng quan', 'Tin báo cứu hộ', 'Nhân sự cứu hộ', 'Lịch sử', 'Cuộc gọi'];
export function BanDieuPhoi({ user, session, onLogout }) {
  const [section, setSection] = useState('Tổng quan');
  const [data, setData] = useState({ reports: [], staff: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [ringing, setRinging] = useState(0);
  const [intakes, setIntakes] = useState([]);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualError, setManualError] = useState('');
  const fetching = useRef(false);
  const loadId = useRef(0);
  const mutation = useRef(false);
  const alive = useRef(true);
  const load = useCallback(async (force = false) => {
    if (fetching.current && !force) return;
    const requestId = ++loadId.current;
    fetching.current = true; setLoading(true);
    try {
      const result = await dispatchRequest(session);
      if (alive.current && requestId === loadId.current) { setData(result); setError(''); setUpdatedAt(new Date()); }
    } catch (failure) { if (alive.current && requestId === loadId.current) setError(failure.message); }
    finally { if (requestId === loadId.current) { fetching.current = false; if (alive.current) setLoading(false); } }
  }, [session]);
  useEffect(() => {
    alive.current = true; document.title = 'Bàn điều phối | Trạm cứu hộ'; void load();
    const timer = setInterval(() => { if (!document.hidden && !mutation.current) void load(); }, 30000);
    return () => { alive.current = false; clearInterval(timer); };
  }, [load]);
  const visible = useMemo(() => filterReports(data.reports, section, status, search), [data.reports, section, status, search]);
  const currentId = visible.some(report => report.id === selected) ? selected : visible[0]?.id;
  useEffect(() => {
    setDetail(null); setDetailError(''); if (!currentId) return;
    const controller = new AbortController();
    dispatchRequest(session, `/${currentId}`, undefined, controller.signal).then(result => { if (!controller.signal.aborted) setDetail(result); }).catch(failure => { if (!controller.signal.aborted) setDetailError(failure.message); });
    return () => controller.abort();
  }, [session, currentId, revision]);
  const receiveIntake = useCallback(intake => setIntakes(items => items.some(item => item.id === intake.id) ? items : [intake, ...items]), []);
  const openReportById = useCallback(id => {
    if (!id) return;
    setSection('Tin báo cứu hộ'); setSearch(''); setStatus('all');
    setSelected(String(id)); setRevision(value => value + 1);
  }, []);
  const handleIntakeSaved = useCallback(intake => {
    void load(true);
    if (intake?.reportCode) setNotice(`Đã tạo hồ sơ ${intake.reportCode} từ cuộc gọi Internet.`);
  }, [load]);
  function navigate(name) { setSection(name); setSearch(''); setStatus('all'); setNotice(''); }
  async function submitManual(payload) {
    if (mutation.current) return false;
    mutation.current = true; setSaving(true); setManualError(''); setNotice('');
    try {
      const created = await createManualReport(session, payload);
      setManualOpen(false);
      setData(previous => ({ ...previous, reports: [created, ...previous.reports.filter(item => item.id !== created.id)] }));
      setSection('Tin báo cứu hộ'); setSearch(''); setStatus('all');
      setSelected(created.id); setDetail(created); setDetailError('');
      setNotice(`Đã tiếp nhận tin ${created.code}${created.rescue ? ` và mở ca CH-${created.rescue.id}` : ''}.`);
      await load(true);
      return true;
    } catch (failure) {
      setManualError(failure.message);
      return false;
    } finally { mutation.current = false; setSaving(false); }
  }
  async function action(name, body) {
    if (mutation.current || !detail) return;
    mutation.current = true; setSaving(true); setNotice(''); setDetailError('');
    try {
      const result = await dispatchRequest(session, `/${detail.id}/${name}`, body);
      setDetail(result); setData(previous => ({ ...previous, reports: previous.reports.map(report => report.id === result.id ? result : report) }));
      setNotice('Đã lưu thay đổi lên máy chủ.'); await load(true);
    } catch (failure) { setDetailError(failure.message); }
    finally { mutation.current = false; setSaving(false); }
  }
  function refresh() { void load(); setRevision(value => value + 1); }
  const waiting = data.reports.filter(report => report.status === 'cho_xac_minh').length;
  const readyPeople = new Set(data.staff.filter(person => !person.busy).map(person => person.personId)).size;
  const stats = [
    ['Chờ xác minh', waiting, 'Tin mới cần kiểm tra', 'cho_xac_minh'],
    ['Chờ phân công', data.reports.filter(report => stateOf(report) === 'cho_phan_cong').length, 'Đã xác minh, cần chọn nhóm', 'cho_phan_cong'],
    ['Ca đang hoạt động', data.reports.filter(report => ['da_phan_cong', 'dang_di_chuyen', 'dang_xu_ly'].includes(stateOf(report))).length, 'Theo dõi tiến độ của nhóm', 'active'],
    ['Nhân viên sẵn sàng', readyPeople, 'Có thể phân công nhiệm vụ', 'staff'],
  ];
  const closedStageKeys = ['hoan_thanh', 'tu_choi', 'da_huy'];
  const quickTabs = section === 'Lịch sử'
    ? [['all', 'Tất cả'], ['hoan_thanh', 'Hoàn thành'], ['tu_choi', 'Không tiếp nhận'], ['da_huy', 'Đã hủy ca']]
    : section === 'Tổng quan'
      ? [['all', 'Cần chú ý'], ['cho_xac_minh', 'Chờ xác minh'], ['cho_phan_cong', 'Chờ phân công']]
      : [['all', 'Đang mở'], ['cho_xac_minh', 'Chờ xác minh'], ['cho_phan_cong', 'Chờ phân công'], ['dang_xu_ly', 'Đang cứu hộ']];
  const stageOptions = Object.entries(stages).filter(([value]) => section === 'Lịch sử' ? closedStageKeys.includes(value) : !closedStageKeys.includes(value));
  return <div className="coord-app live-dispatch">
    <a href="#dispatch-main" className="live-skip">Đến nội dung chính</a>
    <header className="ops-header">
      <div className="ops-brand"><span>CH</span><div>Trạm cứu hộ<small>Trung tâm điều phối</small></div></div>
      <nav className="ops-nav" aria-label="Điều hướng chính">{pages.map((name,index)=><button key={name} disabled={saving} aria-current={section===name?'page':undefined} onClick={()=>navigate(name)}><NavIcon index={index}/><span>{name}</span>{name==='Tin báo cứu hộ' && waiting>0 && <b>{waiting}</b>}{name==='Cuộc gọi' && ringing>0 && <b>{ringing}</b>}</button>)}</nav>
      <div className="ops-account"><span className="ops-avatar" aria-hidden="true">{user.name?.slice(0,1)}</span><span>{user.name}<small>Điều phối viên</small></span><button disabled={saving} onClick={onLogout}>Đăng xuất</button></div>
    </header>
    <div className="coord-workspace">
      <main className="coord-main" id="dispatch-main"><div className="coord-heading"><div><p className="coord-eyebrow">KHÔNG GIAN LÀM VIỆC</p><h1>{section === 'Tổng quan' ? 'Điều phối hiện trường' : section}</h1><p>{section === 'Lịch sử' ? 'Kết quả xác minh và các ca đã kết thúc.' : 'Kết nối người báo tin với đội cứu hộ, từ hiện trường đến khi hoàn tất.'}</p></div><div className="ops-tools"><span className={`live-connection ${error ? 'offline' : ''}`}>{error ? 'Chưa đồng bộ' : updatedAt ? 'Đã kết nối' : 'Đang kết nối…'}</span><button className="coord-primary live-manual-trigger" onClick={() => { setManualError(''); setManualOpen(true); }} disabled={saving}>+ Tiếp nhận tin báo (SIM)</button><button className="coord-secondary live-refresh" onClick={refresh} disabled={loading || saving}>{loading ? 'Đang tải…' : 'Làm mới dữ liệu'}</button></div></div>
      <div className="live-sync">{updatedAt ? `Cập nhật ${dateTime(updatedAt)} · Tự làm mới mỗi 30 giây · Tối đa 500 tin gần nhất` : 'Đang tải dữ liệu điều phối…'}</div>
      {!!error && <div role="alert" className="live-error">{error} <button onClick={refresh} disabled={loading || saving}>Thử lại</button></div>}
      {!!notice && <p role="status" className="coord-notice">{notice}</p>}
      {ringing > 0 && section !== 'Cuộc gọi' && <button className="live-call-alert" onClick={() => navigate('Cuộc gọi')}>{ringing} cuộc gọi đang chờ · Mở bàn tiếp nhận →</button>}
      <section className="coord-stats" aria-label="Tổng hợp hoạt động">{stats.map(([label, count, caption, filter]) => <article key={label}><div>{label}</div><strong>{updatedAt ? String(count).padStart(2, '0') : '—'}</strong><p>{caption}</p>{filter && <button className="live-text-button" disabled={saving} onClick={() => { navigate(filter === 'staff' ? 'Nhân sự cứu hộ' : 'Tin báo cứu hộ'); if (!['staff', 'active'].includes(filter)) setStatus(filter); }}>Xem danh sách →</button>}</article>)}</section>
      <div hidden={section !== 'Cuộc gọi'}><CuocGoi user={user} session={session} onIntake={receiveIntake} onIntakeSaved={handleIntakeSaved} onOpenReport={openReportById} onRinging={setRinging} />{intakes.length > 0 && <section className="coord-panel live-call-intakes"><div className="coord-panel-heading"><h2>Tin tiếp nhận từ cuộc gọi</h2><span>{intakes.length} tin</span></div><p>Các tin đã xác nhận từ cuộc gọi được liên kết thẳng vào hộp tin điều phối.</p>{intakes.map(item => <details key={item.id}><summary>{item.reportCode ? `${item.reportCode} · ` : ''}{item.id} · {item.title}</summary><p>{item.description}</p><p>{item.location} · {item.animal}</p><p>{item.reporter} · <a href={`tel:${item.phone}`}>{item.phone}</a></p>{item.reportId && <p><button type="button" className="coord-secondary" onClick={() => openReportById(item.reportId)}>Mở hồ sơ {item.reportCode || `TB-${item.reportId}`} →</button></p>}</details>)}</section>}</div>
      {section === 'Nhân sự cứu hộ' ? <section className="coord-team-grid" aria-label="Nhân sự cứu hộ">{data.staff.map(person => <article key={person.id}><span className={`coord-badge ${person.busy ? 'warning' : 'success'}`}>{person.busy ? 'Đang có nhiệm vụ' : 'Sẵn sàng nhận ca'}</span><h2>{person.name}</h2><p>{person.role}</p><button className="coord-secondary" disabled={person.busy || saving} onClick={() => { navigate('Tin báo cứu hộ'); setStatus('cho_phan_cong'); }}>Xem ca chờ phân công →</button></article>)}{!data.staff.length && <div className="coord-empty"><h3>{loading ? 'Đang tải nhân sự…' : error ? 'Chưa tải được nhân sự' : 'Chưa có nhân viên cứu hộ hoạt động'}</h3><p>Nhân viên và vị trí làm việc được quản trị viên thiết lập.</p></div>}</section> : section !== 'Cuộc gọi' && <div className="coord-columns">
        <section className="coord-panel ops-inbox"><div className="coord-panel-heading"><div><h2>{section === 'Lịch sử' ? 'Các tin đã kết thúc' : section === 'Tổng quan' ? 'Cần chú ý ngay' : 'Tin báo đang xử lý'}</h2><p>{visible.length} tin báo{search || status !== 'all' ? ' phù hợp' : section === 'Tổng quan' ? ' cần xử lý ưu tiên' : ''}</p></div><span>{section === 'Tổng quan' ? 'Chờ duyệt · Khẩn cấp' : 'App · Cuộc gọi'}</span></div>
          <div className="live-queue-tabs" aria-label="Lọc nhanh tin báo">{quickTabs.map(([value, label]) => <button key={value} disabled={saving} aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</button>)}</div><div className="coord-filters"><input aria-label="Tìm kiếm tin báo" placeholder="Tìm mã tin, mô tả, địa chỉ, số điện thoại…" value={search} disabled={saving} onChange={event => setSearch(event.target.value)} /><select aria-label="Lọc trạng thái" value={status} disabled={saving} onChange={event => setStatus(event.target.value)}><option value="all">{section === 'Lịch sử' ? 'Tất cả trạng thái đã đóng' : 'Tất cả trạng thái'}</option>{stageOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="coord-list" aria-busy={loading}>{visible.map(report => <button className={`coord-report ${currentId === report.id ? 'selected' : ''}`} key={report.id} aria-pressed={currentId === report.id} disabled={saving} onClick={() => { setSelected(report.id); setNotice(''); }}><div className="coord-report-meta"><span>{report.code} · {dateTime(report.createdAt)}</span><div className="live-meta-badges">{report.source && report.source !== 'app' && <span className="live-source-pill">{sources[report.source]}</span>}{report.priority && <span className={`coord-badge ${report.priority === 'khan_cap' ? 'danger' : 'muted'}`}>{priorities[report.priority]}</span>}</div></div><h3>{report.description || (report.hasPhoto === false ? 'Tin báo tiếp nhận qua điện thoại' : 'Tin báo bằng ảnh hiện trường')}</h3><p>{report.phone} · {report.locationText || (hasCoordinates(report) ? `${report.latitude.toFixed(4)}, ${report.longitude.toFixed(4)}` : 'Chưa có GPS')}</p><div className="coord-report-bottom"><StatusBadge status={stateOf(report)} /><span>{report.rescue ? `CH-${report.rescue.id}` : 'Xem chi tiết'} ↗</span></div></button>)}{!visible.length && <div className="coord-empty"><h3>{loading && !updatedAt ? 'Đang tải tin báo…' : error && !updatedAt ? 'Chưa tải được tin báo' : search || status !== 'all' ? 'Không có tin phù hợp' : section === 'Lịch sử' ? 'Chưa có tin đã kết thúc' : section === 'Tổng quan' ? 'Không có tin cần xử lý gấp' : 'Chưa có tin đang xử lý'}</h3><p>{error && !updatedAt ? 'Hãy kiểm tra kết nối và thử tải lại.' : section === 'Tổng quan' && !search && status === 'all' ? 'Tất cả tin chờ xác minh, chờ phân công và ca khẩn cấp đã được xử lý.' : 'Tin gửi từ app người báo hoặc cuộc gọi sẽ xuất hiện tại đây.'}</p>{(search || status !== 'all') ? <button className="coord-secondary" onClick={() => { setSearch(''); setStatus('all'); }}>Xóa bộ lọc</button> : section === 'Tổng quan' && <button className="coord-secondary" onClick={() => navigate('Tin báo cứu hộ')}>Xem tất cả tin đang mở →</button>}</div>}</div>
        </section>
        <aside className="coord-panel coord-detail" aria-label="Chi tiết tin báo"><div className="coord-panel-heading"><h2>Hồ sơ hiện trường</h2><span>{detail?.code || '—'}</span></div>{detailError && <div className="live-error" role="alert">{detailError}<button disabled={saving} onClick={refresh}>Tải lại hồ sơ</button></div>}{detail ? <ReportDetail key={`${detail.id}:${stateOf(detail)}`} report={detail} session={session} staff={data.staff} busy={saving} onAction={action} /> : <div className="coord-empty" role="status">{currentId ? detailError ? 'Chưa tải được hồ sơ.' : 'Đang tải hồ sơ…' : 'Chọn một tin báo để xem ảnh, vị trí và xử lý.'}</div>}</aside>
      </div>}
      </main><footer className="coord-footer"><span>Trạm cứu hộ · Bàn điều phối</span><span>{data.reports.filter(isClosed).length} tin đã kết thúc trong danh sách hiện tại</span></footer>
    </div>
    <ManualIntakeModal open={manualOpen} busy={saving} error={manualError} onClose={() => setManualOpen(false)} onSubmit={submitManual} />
  </div>;
}
