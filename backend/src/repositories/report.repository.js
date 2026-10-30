const database = require('../config/database');

class ReportRepository {
  async findByKey(key) {
    const [rows] = await database.execute('SELECT id, trang_thai, ngay_tao, noi_dung_bam, sdt_xac_thuc_bang FROM tin_bao WHERE ma_tra_cuu_bam = ?', [key]);
    return rows[0] || null;
  }

  async create(report, key, fingerprint, filename, verification, audio = null) {
    const connection = await database.getConnection();
    try {
      await connection.beginTransaction();
      const hasCoords = report.latitude != null && report.longitude != null;
      const [result] = await connection.execute(`INSERT INTO tin_bao
        (so_dien_thoai_lien_he, ma_tra_cuu_bam, vi_do, kinh_do, nguon_vi_tri, do_chinh_xac_m, thoi_diem_lay_vi_tri, mo_ta, dia_chi_mo_ta, nguon_tin, noi_dung_bam, sdt_xac_thuc_bang, sdt_xac_thuc_luc)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'app', ?, ?, ?)`,
      [
        report.phone, key,
        hasCoords ? report.latitude : null,
        hasCoords ? report.longitude : null,
        hasCoords ? 'dien_thoai' : null,
        hasCoords ? report.accuracy : null,
        hasCoords && report.capturedAt != null ? new Date(report.capturedAt) : null,
        report.note,
        report.locationText || null,
        fingerprint,
        verification.method,
        verification.method === 'sms' ? verification.checkedAt : null,
      ]);
      await connection.execute('INSERT INTO tep_tin_bao (tin_bao_id, duong_dan, loai_tep) VALUES (?, ?, ?)', [String(result.insertId), filename, 'hinh_anh']);
      if (audio) await connection.execute('UPDATE tin_bao SET audio_file=?, audio_mime=?, audio_ai_consent=? WHERE id=?', [audio.filename, audio.mime, report.audioConsent ? 1 : 0, String(result.insertId)]);
      await connection.commit();
      const [rows] = await connection.execute('SELECT id, trang_thai, ngay_tao, noi_dung_bam, sdt_xac_thuc_bang FROM tin_bao WHERE ma_tra_cuu_bam = ?', [key]);
      return rows[0];
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
  }

  async list() {
    const [rows] = await database.execute(`SELECT id, so_dien_thoai_lien_he, vi_do, kinh_do, do_chinh_xac_m, thoi_diem_lay_vi_tri, mo_ta, dia_chi_mo_ta, nguon_tin, trang_thai, ngay_tao, sdt_xac_thuc_bang, sdt_xac_thuc_luc
      FROM tin_bao ORDER BY ngay_tao DESC, id DESC LIMIT 100`);
    return rows;
  }

  async photo(id) {
    const [rows] = await database.execute('SELECT duong_dan FROM tep_tin_bao WHERE tin_bao_id = ? AND loai_tep = ? ORDER BY id DESC LIMIT 1', [id, 'hinh_anh']);
    return rows[0]?.duong_dan;
  }

  async audio(id) {
    const [rows] = await database.execute('SELECT audio_file AS filename, audio_mime AS mime, audio_ai_consent AS consent, audio_analysis AS analysis FROM tin_bao WHERE id=?', [id]);
    return rows[0];
  }
  async saveAnalysis(id, analysis) {
    await database.execute('UPDATE tin_bao SET audio_analysis=? WHERE id=?', [JSON.stringify(analysis), id]);
  }
}
module.exports = new ReportRepository();
