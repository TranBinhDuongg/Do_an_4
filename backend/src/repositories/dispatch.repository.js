const { createHash, randomUUID } = require('node:crypto');
const database = require('../config/database');
const AppError = require('../utils/app-error');

const columns = `tb.id, tb.so_dien_thoai_lien_he, tb.vi_do, tb.kinh_do, tb.do_chinh_xac_m,
  tb.thoi_diem_lay_vi_tri, tb.mo_ta, tb.dia_chi_mo_ta, tb.nguon_tin, tb.ma_cuoc_goi,
  tb.trang_thai, tb.ngay_tao, tb.ngay_xac_minh,
  tb.sdt_xac_thuc_bang, tb.muc_do_khan_cap, tb.ly_do_tu_choi,
  EXISTS(SELECT 1 FROM tep_tin_bao tp WHERE tp.tin_bao_id = tb.id AND tp.loai_tep = 'hinh_anh') AS has_photo,
  ca.id AS case_id, ca.trang_thai AS case_status, ca.ket_qua, ca.nhom_truong_id,
  ca.bat_dau_luc, ca.ket_thuc_luc`;
const joined = 'FROM tin_bao tb LEFT JOIN ca_cuu_ho ca ON ca.tin_bao_id = tb.id';
function view(row, internal = false) {
  const result = {
    id: String(row.id), code: `TB-${row.id}`, description: row.mo_ta || '',
    status: row.trang_thai, createdAt: row.ngay_tao, reviewedAt: row.ngay_xac_minh,
    priority: row.muc_do_khan_cap, reason: row.ly_do_tu_choi,
    phoneVerification: row.sdt_xac_thuc_bang,
    rescue: row.case_id ? { id: String(row.case_id), status: row.case_status, startedAt: row.bat_dau_luc, finishedAt: row.ket_thuc_luc, result: row.ket_qua } : null,
  };
  if (internal) Object.assign(result, {
    phone: row.so_dien_thoai_lien_he,
    latitude: row.vi_do == null ? null : Number(row.vi_do),
    longitude: row.kinh_do == null ? null : Number(row.kinh_do),
    accuracy: row.do_chinh_xac_m == null ? null : Number(row.do_chinh_xac_m),
    locatedAt: row.thoi_diem_lay_vi_tri || null,
    locationText: row.dia_chi_mo_ta || '',
    source: row.nguon_tin || 'app',
    callId: row.ma_cuoc_goi || null,
    hasPhoto: row.has_photo == null ? undefined : Boolean(Number(row.has_photo)),
    leader: row.nhom_truong_id ? String(row.nhom_truong_id) : '',
  });
  return result;
}
async function transaction(work) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const connection = await database.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback().catch(() => {});
      // MySQL may break a lock cycle when two dispatchers assign the same person.
      // Retry only a rolled-back deadlock; never retry an uncertain commit.
      if (error.code === 'ER_LOCK_DEADLOCK' && attempt < 2) continue;
      if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw new AppError('Nhân sự đang được điều phối viên khác cập nhật. Hãy tải lại rồi thử lại.', 409);
      throw error;
    } finally { connection.release(); }
  }
}
async function lockedCase(connection, reportId) {
  const [rows] = await connection.execute('SELECT * FROM ca_cuu_ho WHERE tin_bao_id = ? FOR UPDATE', [reportId]);
  if (!rows[0]) throw new AppError('Tin chưa được xác minh và mở ca cứu hộ.', 409);
  return rows[0];
}
async function log(connection, rescue, actor, next, note) {
  await connection.execute('INSERT INTO nhat_ky_cuu_ho (ca_cuu_ho_id, nguoi_cap_nhat_id, trang_thai_truoc, trang_thai_sau, noi_dung) VALUES (?, ?, ?, ?, ?)', [String(rescue.id), actor, rescue.trang_thai || null, next, note]);
}
async function checkRevision(connection, rescue, expectedRevision) {
  if (!expectedRevision) return;
  const [rows] = await connection.execute('SELECT id FROM nhat_ky_cuu_ho WHERE ca_cuu_ho_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE', [String(rescue.id)]);
  if (String(rows[0]?.id || '0') !== expectedRevision) throw new AppError('Nhóm hoặc nội dung ca vừa được cập nhật. Hãy tải lại hồ sơ trước khi lưu.', 409);
}
class DispatchRepository {
  async saved(keys) {
    const hashes = keys.map(key => createHash('sha256').update(key.toLowerCase()).digest());
    const [rows] = await database.execute(`SELECT ${columns} ${joined} WHERE tb.ma_tra_cuu_bam IN (${hashes.map(() => '?').join(',')}) ORDER BY tb.ngay_tao DESC LIMIT 100`, hashes);
    return rows.map(row => view(row));
  }
  async createManual(input, actor) {
    const reportId = await transaction(async connection => {
      if (input.callId) {
        const [existing] = await connection.execute('SELECT id FROM tin_bao WHERE ma_cuoc_goi = ? FOR UPDATE', [input.callId]);
        if (existing[0]) return String(existing[0].id);
      }
      const key = createHash('sha256').update(input.callId ? `call:${input.callId}` : randomUUID()).digest();
      const now = new Date();
      const hasCoords = input.latitude != null && input.longitude != null;
      const status = input.openCase ? 'da_xac_minh' : 'cho_xac_minh';
      let id;
      try {
        const [created] = await connection.execute(
          `INSERT INTO tin_bao (
            so_dien_thoai_lien_he, ma_tra_cuu_bam, vi_do, kinh_do, nguon_vi_tri,
            do_chinh_xac_m, thoi_diem_lay_vi_tri, mo_ta, dia_chi_mo_ta, nguon_tin, ma_cuoc_goi,
            muc_do_khan_cap, trang_thai, nguoi_xac_minh_id, ngay_tao, ngay_xac_minh
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            input.phone, key,
            hasCoords ? input.latitude : null,
            hasCoords ? input.longitude : null,
            hasCoords ? 'chon_ban_do' : null,
            hasCoords ? now : null,
            input.description,
            input.locationText || null,
            input.source,
            input.callId || null,
            input.priority || null,
            status,
            input.openCase ? actor : null,
            now,
            input.openCase ? now : null,
          ]
        );
        id = String(created.insertId);
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY' && input.callId) {
          const [existing] = await connection.execute('SELECT id FROM tin_bao WHERE ma_cuoc_goi = ?', [input.callId]);
          if (existing[0]) return String(existing[0].id);
        }
        throw error;
      }
      if (input.openCase) {
        const [rescue] = await connection.execute(
          'INSERT INTO ca_cuu_ho (tin_bao_id, nguoi_dieu_phoi_id) VALUES (?, ?)',
          [id, actor]
        );
        const sourceLabel = input.source === 'cuoc_goi_internet' ? 'cuộc gọi Internet' : 'cuộc gọi SIM';
        await log(connection, { id: rescue.insertId }, actor, 'cho_phan_cong', `Tiếp nhận tin từ ${sourceLabel} và mở ca cứu hộ.`);
      }
      return id;
    });
    return this.detail(reportId);
  }
  async list() {
    const [rows] = await database.execute(`SELECT ${columns} ${joined} ORDER BY tb.ngay_tao DESC, tb.id DESC LIMIT 500`);
    return rows.map(row => view(row, true));
  }
  async mine(grant) {
    // Legacy submissions kept the local spelling of a Vietnamese phone number.
    const local = /^\+84[0-9]{9}$/.test(grant.phone) ? `0${grant.phone.slice(3)}` : grant.phone;
    const [rows] = await database.execute(`SELECT ${columns} ${joined}
      WHERE tb.so_dien_thoai_lien_he IN (?, ?) AND (? = 'sms' OR tb.sdt_xac_thuc_bang = 'mock')
      ORDER BY tb.ngay_tao DESC, tb.id DESC LIMIT 100`, [grant.phone, local, grant.method]);
    return rows.map(row => view(row));
  }
  async staff() {
    const [rows] = await database.execute(`SELECT nv.id, tk.id AS person_id, tk.ho_ten AS name, vt.ten_vi_tri AS role,
      EXISTS(SELECT 1 FROM phan_cong_cuu_ho pc JOIN ca_cuu_ho ca ON ca.id=pc.ca_cuu_ho_id
        JOIN nhan_vien_vi_tri occupied ON occupied.id=pc.nhan_vien_vi_tri_id
        WHERE occupied.nhan_vien_id=tk.id AND pc.trang_thai IN ('cho_nhan','da_nhan')
        AND ca.trang_thai NOT IN ('hoan_thanh','da_huy')) AS busy
      FROM nhan_vien_vi_tri nv JOIN tai_khoan tk ON tk.id=nv.nhan_vien_id
      JOIN vai_tro vr ON vr.id=tk.vai_tro_id JOIN vi_tri_cuu_ho vt ON vt.id=nv.vi_tri_id
      WHERE nv.trang_thai='hoat_dong' AND tk.trang_thai='hoat_dong' AND vt.trang_thai='hoat_dong' AND vr.ma_vai_tro='cuu_ho'
      ORDER BY tk.ho_ten, nv.id`);
    return rows.map(row => ({ id: String(row.id), personId: String(row.person_id), name: row.name, role: row.role, busy: Boolean(row.busy) }));
  }
  async detail(id) {
    // Read the case, group and revision from one snapshot for optimistic updates.
    return transaction(async connection => {
      const [rows] = await connection.execute(`SELECT ${columns} ${joined} WHERE tb.id = ?`, [id]);
      if (!rows[0]) throw new AppError('Không tìm thấy tin báo.', 404);
      const result = view(rows[0], true);
      const [media] = await connection.execute('SELECT audio_file, audio_ai_consent, audio_analysis FROM tin_bao WHERE id=?', [id]);
      result.hasAudio = !!media[0]?.audio_file;
      result.audioConsent = !!media[0]?.audio_ai_consent;
      result.audioAnalysis = media[0]?.audio_analysis || null;
      result.assignments = []; result.timeline = [];
      if (result.rescue) {
        const [assignments] = await connection.execute(`SELECT pc.nhan_vien_vi_tri_id AS id, nv.nhan_vien_id AS personId, tk.ho_ten AS name,
          vt.ten_vi_tri AS role, pc.nhiem_vu AS task, pc.trang_thai AS status
          FROM phan_cong_cuu_ho pc JOIN nhan_vien_vi_tri nv ON nv.id=pc.nhan_vien_vi_tri_id
          JOIN tai_khoan tk ON tk.id=nv.nhan_vien_id JOIN vi_tri_cuu_ho vt ON vt.id=nv.vi_tri_id
          WHERE pc.ca_cuu_ho_id=? ORDER BY pc.id`, [result.rescue.id]);
        result.assignments = assignments.map(row => ({ ...row, id: String(row.id), personId: String(row.personId) }));
        const [timeline] = await connection.execute(`SELECT nk.id, nk.noi_dung AS note, nk.ngay_tao AS createdAt, tk.ho_ten AS author
          FROM nhat_ky_cuu_ho nk JOIN tai_khoan tk ON tk.id=nk.nguoi_cap_nhat_id
          WHERE nk.ca_cuu_ho_id=? ORDER BY nk.id DESC LIMIT 100`, [result.rescue.id]);
        result.timeline = timeline;
      }
      return result;
    });
  }
  async review(id, input, actor) {
    await transaction(async connection => {
      const [rows] = await connection.execute('SELECT trang_thai FROM tin_bao WHERE id=? FOR UPDATE', [id]);
      if (!rows[0]) throw new AppError('Không tìm thấy tin báo.', 404);
      if (rows[0].trang_thai !== 'cho_xac_minh') throw new AppError('Tin đã được xử lý. Hãy tải lại để xem kết quả mới nhất.', 409);
      await connection.execute(`UPDATE tin_bao SET trang_thai=?, muc_do_khan_cap=?, ly_do_tu_choi=?, nguoi_xac_minh_id=?, ngay_xac_minh=UTC_TIMESTAMP(3) WHERE id=?`, [input.status, input.priority, input.reason, actor, id]);
      if (input.status === 'da_xac_minh') {
        const [created] = await connection.execute('INSERT INTO ca_cuu_ho (tin_bao_id, nguoi_dieu_phoi_id) VALUES (?, ?)', [id, actor]);
        await log(connection, { id: created.insertId }, actor, 'cho_phan_cong', 'Đã xác minh tin báo và mở ca cứu hộ.');
      }
    });
    return this.detail(id);
  }
  async assign(id, input, actor) {
    await transaction(async connection => {
      const rescue = await lockedCase(connection, id);
      if (rescue.trang_thai !== input.expectedStatus) throw new AppError('Trạng thái ca đã thay đổi. Hãy tải lại trước khi phân công.', 409);
      await checkRevision(connection, rescue, input.expectedRevision);
      const placeholders = input.members.map(() => '?').join(',');
      // Lock the employee accounts too: multiple position rows can refer to one employee.
      const [people] = await connection.execute(`SELECT nv.id, tk.id AS personId, tk.ho_ten
        FROM nhan_vien_vi_tri nv JOIN tai_khoan tk ON tk.id=nv.nhan_vien_id JOIN vai_tro vr ON vr.id=tk.vai_tro_id
        JOIN vi_tri_cuu_ho vt ON vt.id=nv.vi_tri_id WHERE nv.id IN (${placeholders})
        AND nv.trang_thai='hoat_dong' AND tk.trang_thai='hoat_dong' AND vt.trang_thai='hoat_dong' AND vr.ma_vai_tro='cuu_ho'
        ORDER BY tk.id, nv.id FOR UPDATE`, input.members);
      if (people.length !== input.members.length || new Set(people.map(person => String(person.personId))).size !== people.length) throw new AppError('Mỗi nhân viên chỉ chọn một vị trí đang hoạt động.', 400);
      if (!people.some(person => String(person.personId) === input.leader)) throw new AppError('Người phụ trách phải thuộc nhóm được phân công.', 400);
      const [occupied] = await connection.execute(`SELECT pc.id FROM phan_cong_cuu_ho pc
        JOIN nhan_vien_vi_tri nv ON nv.id=pc.nhan_vien_vi_tri_id JOIN ca_cuu_ho ca ON ca.id=pc.ca_cuu_ho_id
        WHERE nv.nhan_vien_id IN (${placeholders}) AND pc.trang_thai IN ('cho_nhan','da_nhan')
        AND ca.trang_thai NOT IN ('hoan_thanh','da_huy') AND ca.id<>? FOR UPDATE`, [...people.map(person => String(person.personId)), String(rescue.id)]);
      if (occupied.length) throw new AppError('Có nhân viên vừa nhận ca khác. Hãy tải lại và chọn nhóm mới.', 409);
      await connection.execute(`UPDATE phan_cong_cuu_ho SET trang_thai='da_huy' WHERE ca_cuu_ho_id=? AND nhan_vien_vi_tri_id NOT IN (${placeholders}) AND trang_thai IN ('cho_nhan','da_nhan')`, [String(rescue.id), ...input.members]);
      for (const member of input.members) {
        const [existing] = await connection.execute('SELECT id, trang_thai FROM phan_cong_cuu_ho WHERE ca_cuu_ho_id=? AND nhan_vien_vi_tri_id=? FOR UPDATE', [String(rescue.id), member]);
        if (!existing.length) await connection.execute('INSERT INTO phan_cong_cuu_ho (ca_cuu_ho_id, nhan_vien_vi_tri_id, nguoi_phan_cong_id, nhiem_vu) VALUES (?, ?, ?, ?)', [String(rescue.id), member, actor, input.note]);
        else if (['cho_nhan', 'da_nhan'].includes(existing[0].trang_thai)) await connection.execute('UPDATE phan_cong_cuu_ho SET nhiem_vu=? WHERE id=?', [input.note, String(existing[0].id)]);
        else await connection.execute("UPDATE phan_cong_cuu_ho SET nhiem_vu=?, nguoi_phan_cong_id=?, trang_thai='cho_nhan', phan_cong_luc=UTC_TIMESTAMP(3), phan_hoi_luc=NULL WHERE id=?", [input.note, actor, String(existing[0].id)]);
      }
      const next = rescue.trang_thai === 'cho_phan_cong' ? 'da_phan_cong' : rescue.trang_thai;
      await connection.execute('UPDATE ca_cuu_ho SET trang_thai=?, nhom_truong_id=? WHERE id=?', [next, input.leader, String(rescue.id)]);
      await log(connection, rescue, actor, next, `${rescue.trang_thai === 'cho_phan_cong' ? 'Phân công' : 'Điều chỉnh nhóm:'} ${people.map(person => person.ho_ten).join(', ')}. Phụ trách: ${people.find(person => String(person.personId) === input.leader).ho_ten}. Nhiệm vụ / lý do: ${input.note}`);
    });
    return this.detail(id);
  }
  async progress(id, input, actor) {
    await transaction(async connection => {
      const rescue = await lockedCase(connection, id);
      if (rescue.trang_thai !== input.expectedStatus) throw new AppError('Trạng thái ca đã thay đổi. Hãy tải lại trước khi cập nhật.', 409);
      await checkRevision(connection, rescue, input.expectedRevision);
      const ended = ['hoan_thanh', 'da_huy'].includes(input.status);
      await connection.execute(`UPDATE ca_cuu_ho SET trang_thai=?,
        bat_dau_luc=IF(?='dang_di_chuyen', COALESCE(bat_dau_luc, UTC_TIMESTAMP(3)), bat_dau_luc),
        ket_thuc_luc=IF(?, UTC_TIMESTAMP(3), NULL), ket_qua=IF(?, ?, ket_qua) WHERE id=?`, [input.status, input.status, ended, ended, input.note, String(rescue.id)]);
      if (input.status === 'dang_di_chuyen') await connection.execute("UPDATE phan_cong_cuu_ho SET trang_thai='da_nhan', phan_hoi_luc=UTC_TIMESTAMP(3) WHERE ca_cuu_ho_id=? AND trang_thai='cho_nhan'", [String(rescue.id)]);
      if (input.status === 'da_huy') await connection.execute("UPDATE phan_cong_cuu_ho SET trang_thai='da_huy' WHERE ca_cuu_ho_id=? AND trang_thai IN ('cho_nhan','da_nhan')", [String(rescue.id)]);
      await log(connection, rescue, actor, input.status, input.note);
    });
    return this.detail(id);
  }
}
module.exports = { DispatchRepository, view };
