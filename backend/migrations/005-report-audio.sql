-- Apply with node scripts/migrate-reports.js (idempotent).
ALTER TABLE tin_bao ADD COLUMN audio_file VARCHAR(64) NULL;
ALTER TABLE tin_bao ADD COLUMN audio_mime VARCHAR(32) NULL;
ALTER TABLE tin_bao ADD COLUMN audio_ai_consent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tin_bao ADD COLUMN audio_analysis JSON NULL;
