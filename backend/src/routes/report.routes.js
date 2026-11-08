const router = require('express').Router();
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const path = require('node:path');
const AppError = require('../utils/app-error');
const repository = require('../repositories/report.repository');
const { ReportService, storageDirectory } = require('../services/report.service');
const { requireDispatcher } = require('../controllers/auth.controller');
const service = new ReportService(repository);
const { phoneOtp } = require('../services/phone-otp.service');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, fieldSize: 4096, parts: 12 } });
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, message: 'Bạn đã gửi nhiều lần. Vui lòng thử lại sau hoặc gọi đội cứu hộ.' } });
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use('/dispatch', require('./dispatch.routes'));
const lookupLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 90, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, message: 'Bạn tra cứu quá nhiều lần. Vui lòng chờ rồi thử lại.' } });
// A random per-report capability replaces SMS for the new intake flow.
// A phone number or a sequential report id alone never grants access.
router.post('/saved', lookupLimiter, async (req, res, next) => {
  try {
    const keys = req.body?.keys;
    if (!Array.isArray(keys) || !keys.length || keys.length > 100 || !keys.every(key => typeof key === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))) throw new AppError('Mã tra cứu không hợp lệ.', 400);
    const { DispatchRepository } = require('../repositories/dispatch.repository');
    res.json({ success: true, data: await new DispatchRepository().saved(keys) });
  } catch (error) { next(error); }
});
const intakeUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 2, fields: 10, fieldSize: 4096, parts: 14 } }).fields([{ name: 'photo', maxCount: 1 }, { name: 'audio', maxCount: 1 }]);
router.post('/intake', limiter, (req, res, next) => intakeUpload(req, res, error => {
  if (error) return next(new AppError(error.code === 'LIMIT_FILE_SIZE' ? 'Mỗi ảnh hoặc bản ghi tối đa 5 MB.' : 'Chỉ gửi một ảnh và một bản ghi âm.', 400));
  service.submit(req.body, req.files?.photo?.[0], null, { intake: true, audio: req.files?.audio?.[0] })
    .then(data => res.status(201).json({ success: true, data }))
    .catch(error => next(error.statusCode ? error : new AppError('Máy chủ chưa xác nhận lưu tin. Hãy gửi lại cùng tin báo.', 503)));
}));
const analysisJobs = new Map();
const analysisLimit = rateLimit({ windowMs: 15 * 60000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
router.post('/:id/analyze-audio', requireDispatcher, analysisLimit, async (req, res, next) => {
  try {
    if (!/^[1-9][0-9]*$/.test(req.params.id)) throw new AppError('Không tìm thấy tin.', 404);
    const audio = await repository.audio(req.params.id);
    if (!audio?.filename) throw new AppError('Tin không có bản ghi.', 404);
    if (!audio.consent) throw new AppError('Người báo chưa đồng ý phân tích bản ghi bằng AI.', 403);
    if (audio.analysis) return res.json({ success: true, data: audio.analysis });
    if (!analysisJobs.has(req.params.id)) {
      if (analysisJobs.size >= 2) throw new AppError('Đang phân tích các bản ghi khác. Hãy thử lại sau.', 503);
      const id = req.params.id;
      const job = (async () => {
        const bytes = await require('node:fs/promises').readFile(path.join(storageDirectory, audio.filename));
        const data = await require('../services/voice-analysis').analyzeRecording(bytes, audio.mime);
        await repository.saveAnalysis(id, data);
        return data;
      })().finally(() => analysisJobs.delete(id));
      analysisJobs.set(id, job);
    }
    res.json({ success: true, data: await analysisJobs.get(req.params.id) });
  } catch (error) { next(error); }
});
router.get('/:id/audio', requireDispatcher, async (req, res, next) => {
  try {
    if (!/^[1-9][0-9]*$/.test(req.params.id)) throw new AppError('Không tìm thấy bản ghi.', 404);
    const audio = await repository.audio(req.params.id);
    if (!audio?.filename || !/^[0-9a-f-]{36}\.(m4a|ogg|webm)$/.test(audio.filename)) throw new AppError('Không tìm thấy bản ghi.', 404);
    res.type(audio.mime).set('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(storageDirectory, audio.filename), error => { if (error && !res.headersSent) next(new AppError('Không tìm thấy bản ghi.', 404)); });
  } catch (error) { next(error); }
});
router.get('/mine', lookupLimiter, async (req, res, next) => {
  let grant;
  try { grant = phoneOtp.verifyGrant(req.get('X-Phone-Verification')); }
  catch { return res.status(401).json({ success: false, code: 'PHONE_VERIFICATION_REQUIRED', message: 'Hãy xác thực lại số điện thoại để xem tin đã gửi.' }); }
  try {
    const { DispatchRepository } = require('../repositories/dispatch.repository');
    res.json({ success: true, data: await new DispatchRepository().mine(grant) });
  } catch (error) { next(error); }
});
router.post('/', limiter, (req, res, next) => {
  try { phoneOtp.verifyGrant(req.get('X-Phone-Verification')); next(); }
  catch (error) { res.status(401).json({ success: false, code: 'PHONE_VERIFICATION_REQUIRED', message: error.message }); }
}, (req, res, next) => upload.single('photo')(req, res, error => {
  if (error) return next(new AppError(error.code === 'LIMIT_FILE_SIZE' ? 'Ảnh tối đa 5 MB.' : 'Chỉ gửi một ảnh cùng thông tin tin báo.', 400));
  service.submit(req.body, req.file, req.get('X-Phone-Verification')).then(receipt => res.status(201).json({ success: true, data: receipt })).catch(error => {
    if (error.code === 'PHONE_VERIFICATION_REQUIRED') return res.status(401).json({ success: false, code: error.code, message: error.message });
    if (error.statusCode) return next(error);
    console.error('Report persistence failed:', error.code || 'unknown');
    next(new AppError('Máy chủ chưa xác nhận lưu tin báo. Vui lòng thử lại.', 503));
  });
}));
router.get('/', requireDispatcher, async (req, res, next) => {
  try { res.json({ success: true, data: await repository.list() }); } catch (error) { next(error); }
});
router.get('/:id/photo', requireDispatcher, async (req, res, next) => {
  try {
    if (!/^[1-9][0-9]*$/.test(req.params.id)) throw new AppError('Không tìm thấy ảnh.', 404);
    const filename = await repository.photo(req.params.id);
    if (!filename || !/^[0-9a-f-]{36}\.jpg$/.test(filename)) throw new AppError('Không tìm thấy ảnh.', 404);
    res.type('jpeg');
    res.set('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(storageDirectory, filename), error => { if (error && !res.headersSent) next(new AppError('Không tìm thấy ảnh.', 404)); });
  } catch (error) { next(error); }
});
module.exports = router;
