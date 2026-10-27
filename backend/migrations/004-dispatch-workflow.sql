-- Run scripts/migrate-dispatch.js for an idempotent upgrade.
ALTER TABLE ca_cuu_ho ADD COLUMN nhom_truong_id BIGINT UNSIGNED NULL;
ALTER TABLE ca_cuu_ho ADD CONSTRAINT fk_ca_nhom_truong FOREIGN KEY (nhom_truong_id) REFERENCES tai_khoan(id);
