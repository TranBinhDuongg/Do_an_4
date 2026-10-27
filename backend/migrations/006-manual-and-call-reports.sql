-- Apply with node scripts/migrate-reports.js (idempotent).
-- Allows manual SIM reports and Internet call intakes without GPS coordinates,
-- and links voice call intakes directly to tin_bao.
ALTER TABLE tin_bao
  MODIFY COLUMN vi_do DECIMAL(10,7) NULL,
  MODIFY COLUMN kinh_do DECIMAL(10,7) NULL,
  MODIFY COLUMN nguon_vi_tri ENUM('dien_thoai','chon_ban_do') NULL,
  MODIFY COLUMN do_chinh_xac_m DECIMAL(10,2) NULL,
  MODIFY COLUMN thoi_diem_lay_vi_tri DATETIME(3) NULL,
  MODIFY COLUMN mo_ta TEXT NULL,
  ADD COLUMN dia_chi_mo_ta VARCHAR(300) NULL,
  ADD COLUMN nguon_tin ENUM('app','cuoc_goi_internet','cuoc_goi_sim') NOT NULL DEFAULT 'app',
  ADD COLUMN ma_cuoc_goi VARCHAR(64) NULL,
  ADD UNIQUE KEY uq_tb_ma_cuoc_goi (ma_cuoc_goi);
