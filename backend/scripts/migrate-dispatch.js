const database = require('../src/config/database');
async function migrate() {
  const [columns] = await database.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ca_cuu_ho' AND COLUMN_NAME='nhom_truong_id'");
  if (!columns.length) await database.execute('ALTER TABLE ca_cuu_ho ADD COLUMN nhom_truong_id BIGINT UNSIGNED NULL');
  const [keys] = await database.execute("SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ca_cuu_ho' AND CONSTRAINT_NAME='fk_ca_nhom_truong'");
  if (!keys.length) await database.execute('ALTER TABLE ca_cuu_ho ADD CONSTRAINT fk_ca_nhom_truong FOREIGN KEY (nhom_truong_id) REFERENCES tai_khoan(id)');
  console.log('Dispatch workflow: ready');
}
migrate().catch(error => { console.error('Migration failed:', error.code || error.message); process.exitCode = 1; }).finally(() => database.close());
