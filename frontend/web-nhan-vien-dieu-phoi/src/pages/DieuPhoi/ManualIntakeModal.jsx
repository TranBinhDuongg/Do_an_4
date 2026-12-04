import { useEffect, useState } from 'react';
import { priorities } from './dispatch-model';

export function ManualIntakeModal({ open, busy, error, onClose, onSubmit }) {
  const [source, setSource] = useState('cuoc_goi_sim');
  const [phone, setPhone] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [locationText, setLocationText] = useState('');
  const [description, setDescription] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [openCase, setOpenCase] = useState(true);
  const [priority, setPriority] = useState('binh_thuong');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (!open) return;
    setLocalError('');
    const onKeyDown = event => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  async function handleSubmit(event) {
    event.preventDefault();
    setLocalError('');
    const cleanPhone = phone.replace(/[\s().-]/g, '');
    if (!/^\+?[0-9]{8,15}$/.test(cleanPhone)) {
      setLocalError('Số điện thoại liên hệ cần có 8–15 chữ số.');
      return;
    }
    const hasLat = latitude.trim() !== '';
    const hasLng = longitude.trim() !== '';
    if (hasLat !== hasLng) {
      setLocalError('Cần nhập đủ cả vĩ độ và kinh độ, hoặc để trống cả hai.');
      return;
    }
    if (!locationText.trim() && !hasLat) {
      setLocalError('Nhập địa chỉ / mốc nhận biết hiện trường (hoặc cung cấp tọa độ GPS).');
      return;
    }
    const composedDescription = reporterName.trim()
      ? `${description.trim()}\nNgười báo: ${reporterName.trim()}`
      : description.trim();
    const ok = await onSubmit({
      source,
      phone: cleanPhone,
      locationText: locationText.trim(),
      description: composedDescription.slice(0, 2000),
      latitude: hasLat ? Number(latitude) : null,
      longitude: hasLng ? Number(longitude) : null,
      openCase,
      priority: openCase ? priority : null,
    });
    if (ok) {
      setSource('cuoc_goi_sim');
      setPhone('');
      setReporterName('');
      setLocationText('');
      setDescription('');
      setLatitude('');
      setLongitude('');
      setOpenCase(true);
      setPriority('binh_thuong');
    }
  }

  return <div className="live-modal-backdrop" role="presentation" onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div className="live-modal" role="dialog" aria-modal="true" aria-labelledby="manual-intake-title">
      <div className="live-modal-header">
        <div>
          <h2 id="manual-intake-title">Tiếp nhận tin báo thủ công (SIM / Điện thoại)</h2>
          <p>Ghi nhận tin báo vào hệ thống điều phối thật để phân công đội cứu hộ ngay.</p>
        </div>
        <button type="button" className="coord-secondary" disabled={busy} onClick={onClose} aria-label="Đóng cửa sổ">Đóng</button>
      </div>
      <form className="live-modal-body" onSubmit={handleSubmit}>
        {(localError || error) && <div role="alert" className="live-error">{localError || error}</div>}
        <fieldset disabled={busy}>
          <div className="live-modal-grid">
            <label>Nguồn tiếp nhận
              <select value={source} onChange={event => setSource(event.target.value)}>
                <option value="cuoc_goi_sim">Cuộc gọi SIM / Hotline</option>
                <option value="cuoc_goi_internet">Cuộc gọi Internet (nhập tay)</option>
              </select>
            </label>
            <label>Số điện thoại liên hệ *
              <input type="tel" required maxLength={24} placeholder="0901234567" value={phone} onChange={event => setPhone(event.target.value)} />
            </label>
            <label>Tên người báo (không bắt buộc)
              <input type="text" maxLength={100} placeholder="Anh / Chị…" value={reporterName} onChange={event => setReporterName(event.target.value)} />
            </label>
            <label>Mức ưu tiên
              <select value={priority} disabled={!openCase} onChange={event => setPriority(event.target.value)}>
                {Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <label>Địa chỉ / mốc nhận biết hiện trường *
            <input type="text" maxLength={300} placeholder="Số nhà, tên đường, phường/xã, điểm mốc gần nhất…" value={locationText} onChange={event => setLocationText(event.target.value)} />
          </label>
          <label>Động vật & tình trạng hiện trường *
            <textarea required rows={4} maxLength={1800} placeholder="Loài vật, số lượng, tình trạng chấn thương, nguy cơ xung quanh…" value={description} onChange={event => setDescription(event.target.value)} />
          </label>
          <details className="live-modal-coords">
            <summary>Tọa độ GPS (không bắt buộc — nếu người báo gửi kèm)</summary>
            <div className="live-modal-grid">
              <label>Vĩ độ (Latitude)
                <input type="number" step="any" min={-90} max={90} placeholder="21.0285" value={latitude} onChange={event => setLatitude(event.target.value)} />
              </label>
              <label>Kinh độ (Longitude)
                <input type="number" step="any" min={-180} max={180} placeholder="105.8542" value={longitude} onChange={event => setLongitude(event.target.value)} />
              </label>
            </div>
          </details>
          <label className="live-checkbox">
            <input type="checkbox" checked={openCase} onChange={event => setOpenCase(event.target.checked)} />
            <span>Đã xác minh qua điện thoại & mở ca cứu hộ ngay (chuyển sang Chờ phân công)</span>
          </label>
        </fieldset>
        <div className="live-modal-actions">
          <button type="button" className="coord-secondary" disabled={busy} onClick={onClose}>Hủy</button>
          <button type="submit" className="coord-primary" disabled={busy}>{busy ? 'Đang lưu…' : openCase ? 'Lưu & mở ca cứu hộ' : 'Lưu tin chờ xác minh'}</button>
        </div>
      </form>
    </div>
  </div>;
}
