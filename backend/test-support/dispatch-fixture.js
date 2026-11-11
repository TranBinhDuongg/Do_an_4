const mysql = require('mysql2/promise');
const { randomBytes, randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const fs = require('node:fs/promises');
const path = require('node:path');
require('../src/config/app.config');

// Opt-in fixture: clones schema only and never writes application data to the source DB.
async function createDispatchFixture() {
  const schema = `dispatch_test_${process.pid}_${Date.now()}`;
  const source = process.env.DB_NAME || 'cuu_ho_dong_vat';
  const admin = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: source });
  await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  const tables = ['vai_tro', 'tai_khoan', 'vi_tri_cuu_ho', 'nhan_vien_vi_tri', 'tin_bao', 'tep_tin_bao', 'ca_cuu_ho', 'phan_cong_cuu_ho', 'nhat_ky_cuu_ho'];
  let database;
  async function cleanup() {
    if (database) {
      const [files] = await database.execute('SELECT duong_dan FROM tep_tin_bao').catch(() => [[]]);
      const directory = path.resolve(__dirname, '../storage/report-images');
      for (const row of files) if (/^[0-9a-f-]{36}\.jpg$/.test(row.duong_dan)) await fs.unlink(path.join(directory, row.duong_dan)).catch(() => {});
      const [audio] = await database.execute('SELECT audio_file FROM tin_bao WHERE audio_file IS NOT NULL').catch(() => [[]]);
      for (const row of audio) if (/^[0-9a-f-]{36}\.(m4a|webm|ogg)$/.test(row.audio_file)) await fs.unlink(path.join(directory, row.audio_file)).catch(() => {});
      await database.close();
    }
    if (!/^dispatch_test_[0-9]+_[0-9]+$/.test(schema) || schema === source) throw new Error('Unsafe fixture cleanup target');
    await admin.query(`DROP DATABASE \`${schema}\``); await admin.end();
  }
  try {
    for (const table of tables) {
      const [rows] = await admin.query(`SHOW CREATE TABLE \`${source.replace(/`/g, '``')}\`.\`${table}\``);
      const create = rows[0]['Create Table'].replace(`CREATE TABLE \`${table}\``, `CREATE TABLE \`${schema}\`.\`${table}\``).replace(/AUTO_INCREMENT=\d+ /, '');
      // References without a schema resolve against the connection's selected database.
      await admin.query(`USE \`${schema}\``); await admin.query(create);
    }
    process.env.DB_NAME = schema;
    process.env.NODE_ENV = 'development';
    process.env.OTP_PROVIDER = 'mock';
    process.env.JWT_SECRET = randomBytes(40).toString('hex');
    process.env.PHONE_VERIFICATION_SECRET = randomBytes(40).toString('hex');
    process.env.MOBILE_WEB_ORIGINS = 'http://localhost:8081,http://127.0.0.1:8081';
    // The acceptance fixture covers reports only; do not open the real voice archive
    // or connect any external AI service when the dashboard starts polling.
    const voice = require('express').Router();
    voice.get('/config', (req, res) => res.json({ success: true, data: { aiVoiceAvailable: false } }));
    voice.get('/calls', (req, res) => res.json({ success: true, data: [] }));
    voice.post('/presence', (req, res) => res.json({ success: true, data: {} }));
    const voicePath = require.resolve('../src/routes/voice.routes');
    require.cache[voicePath] = { id: voicePath, filename: voicePath, loaded: true, exports: voice };
    database = require('../src/config/database');
    await database.execute("INSERT INTO vai_tro (id, ma_vai_tro, ten_vai_tro) VALUES (1,'dieu_phoi','Điều phối'),(2,'cuu_ho','Cứu hộ')");
    const password = 'Preview-Dispatch-2026!';
    const hash = await bcrypt.hash(password, 4);
    for (const [id, role, name] of [[1, 1, 'Điều phối kiểm thử'], [2, 2, 'Nguyễn An'], [3, 2, 'Trần Minh']]) await database.execute('INSERT INTO tai_khoan (id, vai_tro_id, ho_ten, email, mat_khau_bam) VALUES (?,?,?,?,?)', [id, role, name, id === 1 ? 'dispatch-test@example.test' : `rescue-${id}@example.test`, hash]);
    await database.execute("INSERT INTO vi_tri_cuu_ho (id,ma_vi_tri,ten_vi_tri) VALUES (1,'tiep_can','Tiếp cận hiện trường'),(2,'van_chuyen','Vận chuyển')");
    await database.execute('INSERT INTO nhan_vien_vi_tri (id,nhan_vien_id,vi_tri_id) VALUES (1,2,1),(2,3,2),(3,2,2)');
    const { ReportService } = require('../src/services/report.service');
    const service = new ReportService(require('../src/repositories/report.repository'), undefined, () => ({ method: 'mock', checkedAt: new Date() }));
    const buffer = await fs.readFile(path.resolve(__dirname, '../../frontend/web-nhan-vien-dieu-phoi/public/images/cho-meo-cuu-ho.png'));
    const reports = [];
    for (const note of ['Chó bị thương ở chân, gần cổng công viên. Người báo đang đợi ở hiện trường.', 'Mèo mắc kẹt trong nhà kho, cần kiểm tra đường tiếp cận.', 'Ba mèo con trong thùng giấy cạnh cổng khu dân cư.']) {
      reports.push(await service.submit({ requestId: randomUUID(), phone: '0900000000', latitude: '20.938', longitude: '106.052', accuracy: '12', capturedAt: String(Date.now()), note }, { buffer }));
    }
    return { database, reports, password, schema, cleanup };
  } catch (error) { await cleanup(); throw error; }
}
module.exports = { createDispatchFixture };
