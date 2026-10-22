const database = require('../src/config/database');

async function migrate() {
  for (const [column, type] of [
    ['mo_ta', 'TEXT NULL'],
    ['noi_dung_bam', 'BINARY(32) NULL'],
    ['sdt_xac_thuc_bang', "ENUM('sms','mock') NULL"],
    ['sdt_xac_thuc_luc', 'DATETIME(3) NULL'],
    ['audio_file', 'VARCHAR(64) NULL'],
    ['audio_mime', 'VARCHAR(32) NULL'],
    ['audio_ai_consent', 'BOOLEAN NOT NULL DEFAULT FALSE'],
    ['audio_analysis', 'JSON NULL'],
    ['dia_chi_mo_ta', 'VARCHAR(300) NULL'],
    ['nguon_tin', "ENUM('app','cuoc_goi_internet','cuoc_goi_sim') NOT NULL DEFAULT 'app'"],
    ['ma_cuoc_goi', 'VARCHAR(64) NULL'],
  ]) {
    const [rows] = await database.execute('SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', ['tin_bao', column]);
    if (!rows.length) await database.execute(`ALTER TABLE tin_bao ADD COLUMN ${column} ${type}`);
    else if (column === 'mo_ta' && rows[0].DATA_TYPE !== 'text') await database.execute('ALTER TABLE tin_bao MODIFY COLUMN mo_ta TEXT NULL');
    console.log(`tin_bao.${column}: ready`);
  }

  for (const [column, type] of [
    ['vi_do', 'DECIMAL(10,7) NULL'],
    ['kinh_do', 'DECIMAL(10,7) NULL'],
    ['nguon_vi_tri', "ENUM('dien_thoai','chon_ban_do') NULL"],
    ['do_chinh_xac_m', 'DECIMAL(10,2) NULL'],
    ['thoi_diem_lay_vi_tri', 'DATETIME(3) NULL'],
  ]) {
    const [rows] = await database.execute('SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', ['tin_bao', column]);
    if (rows.length && rows[0].IS_NULLABLE === 'NO') await database.execute(`ALTER TABLE tin_bao MODIFY COLUMN ${column} ${type}`);
    console.log(`tin_bao.${column} nullable: ready`);
  }

  const [indexes] = await database.execute("SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tin_bao' AND INDEX_NAME = 'uq_tb_ma_cuoc_goi'");
  if (!indexes.length) await database.execute('ALTER TABLE tin_bao ADD UNIQUE KEY uq_tb_ma_cuoc_goi (ma_cuoc_goi)');
  console.log('tin_bao.uq_tb_ma_cuoc_goi: ready');
}
migrate().catch(error => { console.error('Migration failed:', error.code || error.message); process.exitCode = 1; }).finally(() => database.close());
