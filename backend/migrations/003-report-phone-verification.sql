-- Run once; scripts/migrate-reports.js checks for existing columns.
ALTER TABLE tin_bao ADD COLUMN sdt_xac_thuc_bang ENUM('sms','mock') NULL;
ALTER TABLE tin_bao ADD COLUMN sdt_xac_thuc_luc DATETIME(3) NULL;
-- Mock checks are marked 'mock' and never receive a real verification timestamp.
