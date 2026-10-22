-- Run once against the existing rescue database. The script migrate-reports.js
-- checks INFORMATION_SCHEMA first and can safely be run again.
ALTER TABLE tin_bao ADD COLUMN mo_ta VARCHAR(500) NULL;
ALTER TABLE tin_bao ADD COLUMN noi_dung_bam BINARY(32) NULL;
