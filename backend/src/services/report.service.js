const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const sharp = require('sharp');
const AppError = require('../utils/app-error');
const { validateReport, MAX_AGE_MS } = require('./report-input');
const { phoneOtp } = require('./phone-otp.service');
const storageDirectory = path.resolve(__dirname, '../../storage/report-images');
const hash = value => createHash('sha256').update(value).digest();

class ReportService {
  constructor(repository, directory = storageDirectory, verifyPhone = (token, phone) => phoneOtp.verifyGrant(token, phone)) { this.repository = repository; this.directory = directory; this.verifyPhone = verifyPhone; }
  receipt(row) {
    return { id: String(row.id), code: `TB-${row.id}`, status: row.trang_thai, createdAt: row.ngay_tao, phoneVerification: row.sdt_xac_thuc_bang || null };
  }
  async submit(body, file, token, options = {}) {
    const report = validateReport(body);
    const verification = options.intake ? { method: null, checkedAt: null } : this.verifyPhone(token, report.phone);
    if (options.intake) report.audioConsent = body.audioConsent === 'true';
    if (!file?.buffer?.length) throw new AppError('Cần một ảnh hiện trường.', 400);
    if (file.buffer.length > 5 * 1024 * 1024) throw new AppError('Ảnh tối đa 5 MB.', 400);
    const audio = options.audio;
    if (audio) {
      const bytes = audio.buffer;
      const mime = audio.mimetype?.split(';')[0];
      const valid = bytes?.length > 12 && bytes.length <= 5 * 1024 * 1024 && (
        mime === 'audio/webm' && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) ||
        ['audio/mp4', 'audio/x-m4a'].includes(mime) && bytes.toString('ascii', 4, 8) === 'ftyp' ||
        mime === 'audio/ogg' && bytes.toString('ascii', 0, 4) === 'OggS');
      if (!valid) throw new AppError('Bản ghi cần là M4A, WebM hoặc Ogg, tối đa 5 MB.', 400);
      audio.mime = mime === 'audio/x-m4a' ? 'audio/mp4' : mime;
    }
    const key = hash(report.requestId);
    const digest = createHash('sha256').update(JSON.stringify(report)).update(file.buffer);
    if (audio) digest.update(audio.mime).update(audio.buffer);
    const fingerprint = digest.digest();
    const existing = await this.repository.findByKey(key);
    if (existing) return this.replay(existing, fingerprint);
    if (!options.intake && report.capturedAt != null && Date.now() - report.capturedAt > MAX_AGE_MS) throw new AppError('Vị trí đã quá 5 phút. Hãy cập nhật vị trí rồi gửi lại.', 400);
    let image;
    try {
      const input = sharp(file.buffer, { limitInputPixels: 24000000, failOn: 'warning', animated: false });
      const metadata = await input.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format) || metadata.pages > 1) throw new Error('format');
      // Decode actual bytes, normalize orientation and strip metadata (including EXIF).
      image = await input.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    } catch { throw new AppError('Ảnh không hợp lệ. Hãy chụp lại ảnh JPEG, PNG hoặc WebP.', 400); }
    await fs.mkdir(this.directory, { recursive: true });
    const filename = `${randomUUID()}.jpg`;
    const target = path.join(this.directory, filename);
    await fs.writeFile(target, image, { flag: 'wx' });
    const audioFile = audio ? `${randomUUID()}.${audio.mime === 'audio/mp4' ? 'm4a' : audio.mime === 'audio/ogg' ? 'ogg' : 'webm'}` : null;
    if (audio) await fs.writeFile(path.join(this.directory, audioFile), audio.buffer, { flag: 'wx' });
    try { return this.receipt(await this.repository.create(report, key, fingerprint, filename, verification, audio ? { filename: audioFile, mime: audio.mime } : null)); }
    catch (error) {
      // A retry racing the first request must return its original receipt.
      const saved = await this.repository.findByKey(key).catch(() => null);
      if (saved && error.code === 'ER_DUP_ENTRY') {
        await fs.unlink(target).catch(() => {});
        if (audioFile) await fs.unlink(path.join(this.directory, audioFile)).catch(() => {});
        return this.replay(saved, fingerprint);
      }
      // Retain the image if commit outcome is unknown; never break a saved report.
      throw error;
    }
  }
  replay(row, fingerprint) {
    if (!row.noi_dung_bam || !row.noi_dung_bam.equals(fingerprint)) throw new AppError('Yêu cầu này đã dùng cho nội dung khác. Hãy tạo tin báo mới.', 409);
    return this.receipt(row);
  }
}
module.exports = { ReportService, storageDirectory };
