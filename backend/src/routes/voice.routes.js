const express = require('express');
const path = require('node:path');
const fs = require('node:fs/promises');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { randomUUID } = require('node:crypto');
const { VoiceService } = require('../services/voice.service');
const { analyzeRecording } = require('../services/voice-analysis');
const { VoiceAnalysisJobs } = require('../services/voice-analysis-jobs');
const { VoiceRealtime } = require('../services/voice-realtime');
const { VoiceGeminiLive } = require('../services/voice-gemini-live');
const { aiSettings } = require('../services/voice-ai-settings');
const { requireDispatcher } = require('../controllers/auth.controller');
const AppError = require('../utils/app-error');
function createVoiceRouter({ service = new VoiceService(), dispatcherAuth = requireDispatcher, analyze = analyzeRecording, realtimeOptions = {}, createReport } = {}) {
const router = express.Router();
const jobs = new VoiceAnalysisJobs(service, analyze);
const settings = realtimeOptions.settings || aiSettings;
const realtime = settings().provider === 'gemini' ? new VoiceGeminiLive(service, jobs, realtimeOptions) : new VoiceRealtime(service, jobs, realtimeOptions);
const createDispatchReport = createReport || ((payload, user) => {
  const { DispatchRepository } = require('../repositories/dispatch.repository');
  const { DispatchService } = require('../services/dispatch.service');
  return new DispatchService(new DispatchRepository()).createManual(payload, user);
});
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const ok = (res, data) => res.json({ success: true, data });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 24 * 1024 * 1024, files: 1, fields: 0 } });
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use('/ui', express.static(path.resolve(__dirname, '../../public/voice')));
router.get('/config', (req, res) => {
  let iceServers = [];
  try { iceServers = JSON.parse(process.env.VOICE_ICE_SERVERS || '[]'); } catch { return res.status(503).json({ success: false, message: 'Cấu hình ICE không hợp lệ.' }); }
  const ai = settings();
  ok(res, { iceServers, aiProvider: ai.provider, aiAvailable: ai.configured, aiVoiceAvailable: ai.available, aiWaitSeconds: ai.waitSeconds, aiMaxSeconds: ai.maxSeconds, autoAnalyze: ai.autoAnalyze, maxDurationSeconds: 600 });
});
const callLimitMessage = { success: false, message: 'Bạn đã gọi nhiều lần trong thời gian ngắn. Vui lòng chờ trước khi gọi lại.' };
router.post('/calls',
  rateLimit({ windowMs: 15 * 60000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false, message: callLimitMessage }),
  // Invalid forms and a full queue must not consume a caller's successful-call allowance.
  rateLimit({ windowMs: 15 * 60000, limit: 10, skipFailedRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, message: callLimitMessage }),
  wrap(async (req, res) => ok(res.status(201), await service.create(req.body))));
router.post('/presence', dispatcherAuth, wrap(async (req, res) => {
  await service.ready; service.expire();
  ok(res, service.heartbeat(req.user, req.body));
}));
router.get('/calls', dispatcherAuth, wrap(async (req, res) => {
  await service.ready; service.expire();
  ok(res, [...service.calls.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map(c => service.view(c)));
}));
// Caller capabilities grant access only to their own session; all dispatcher access uses the existing login.
router.use('/calls/:id', (req, res, next) => { void (async () => {
  await service.ready; service.expire();
  const call = service.get(req.params.id);
  req.voiceCall = call;
  if (req.get('Authorization')) {
    await new Promise((resolve, reject) => dispatcherAuth(req, res, error => error ? reject(error) : resolve()));
  }
  req.voiceRole = service.authorize(call, req.get('X-Call-Token'), req.user);
  if (req.user && req.method !== 'GET' && req.path !== '/claim') service.authorize(call, null, req.user, true);
  next();
})().catch(next); });
router.get('/calls/:id', (req, res) => {
  const after = Math.max(0, Number(req.query.after) || 0);
  const call = req.voiceCall;
  if (req.user) service.authorize(call, null, req.user, true);
  if (req.voiceRole === 'caller') realtime.touch(call);
  ok(res, { ...service.view(call), signals: call.signals.filter(event => event.seq > after && event.role !== req.voiceRole) });
});
router.post('/calls/:id/claim', dispatcherAuth, wrap(async (req, res) => {
  await service.claim(req.voiceCall, req.user); ok(res, service.view(req.voiceCall));
}));
router.post('/calls/:id/signals', (req, res) => { service.signal(req.voiceCall, req.voiceRole, req.body); ok(res, {}); });
router.post('/calls/:id/ai', wrap(async (req, res) => {
  if (req.voiceRole !== 'caller') throw new AppError('Chỉ người gọi được chuyển sang AI.', 403);
  ok(res, await realtime.start(req.voiceCall, req.body.sdp));
}));
router.post('/calls/:id/ai/ready', wrap(async (req, res) => {
  if (req.voiceRole !== 'caller') throw new AppError('Không có quyền điều khiển phiên AI.', 403);
  realtime.greet(req.voiceCall); ok(res, {});
}));
router.post('/calls/:id/end', wrap(async (req, res) => {
  if (req.voiceCall.handledBy === 'ai') await realtime.stop(req.voiceCall);
  else await service.end(req.voiceCall);
  ok(res, service.view(req.voiceCall));
}));
router.post('/calls/:id/recording', (req, res, next) => {
  if (req.voiceRole === 'caller' && req.voiceCall.handledBy === 'ai' && req.voiceCall.aiConsent) return next();
  dispatcherAuth(req, res, next);
}, (req, res, next) => upload.single('recording')(req, res, error => next(error ? new AppError(error.code === 'LIMIT_FILE_SIZE' ? 'Bản ghi tối đa 24 MiB.' : 'Chỉ gửi một bản ghi âm.', 400) : undefined)), wrap(async (req, res) => {
  const call = req.voiceCall;
  if (call.status !== 'ended' || !call.acceptedAt) throw new AppError('Cuộc gọi chưa kết thúc.', 409);
  if (call.recording) throw new AppError('Cuộc gọi đã có bản ghi.', 409);
  const file = req.file;
  if (!file?.buffer?.length || !['audio/webm', 'audio/mp4', 'audio/ogg'].includes(file.mimetype)) throw new AppError('Bản ghi âm không hợp lệ.', 400);
  const webm = file.buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const mp4 = file.buffer.toString('ascii', 4, 8) === 'ftyp';
  const ogg = file.buffer.toString('ascii', 0, 4) === 'OggS';
  if (!(file.mimetype === 'audio/webm' && webm || file.mimetype === 'audio/mp4' && mp4 || file.mimetype === 'audio/ogg' && ogg)) throw new AppError('Nội dung bản ghi không đúng định dạng.', 400);
  const filename = `${call.id}-${randomUUID()}.audio`;
  await fs.writeFile(path.join(service.directory, filename), file.buffer, { flag: 'wx' });
  call.recording = { filename, mime: file.mimetype, size: file.size, savedAt: new Date().toISOString() };
  await service.save(call); jobs.enqueue(call); ok(res, service.view(call));
}));
router.get('/calls/:id/recording', dispatcherAuth, (req, res, next) => {
  if (!req.voiceCall.recording) return next(new AppError('Chưa có bản ghi.', 404));
  const recording = req.voiceCall.recording;
  res.type(recording.mime); res.set('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(service.directory, recording.filename));
});
router.post('/calls/:id/analyze', dispatcherAuth, wrap(async (req, res) => {
  ok(res, await jobs.run(req.voiceCall));
}));
const intakePriorities = { 'Thông thường': 'binh_thuong', Cao: 'cao', 'Khẩn cấp': 'khan_cap' };
router.post('/calls/:id/intake', dispatcherAuth, wrap(async (req, res) => {
  const call = req.voiceCall;
  if (call.intake) return ok(res, call.intake);
  const fields = ['title', 'reporter', 'phone', 'location', 'animal', 'description', 'priority'];
  if (!fields.every(key => typeof req.body[key] === 'string' && req.body[key].trim() && req.body[key].length <= 3000) || !intakePriorities[req.body.priority]) throw new AppError('Kiểm tra và điền đủ thông tin trước khi lưu.', 400);
  if (call.status !== 'ended') throw new AppError('Hãy kết thúc cuộc gọi trước.', 409);
  const data = Object.fromEntries(fields.map(key => [key, req.body[key].trim()]));
  if (data.location.length > 300) throw new AppError('Địa điểm tối đa 300 ký tự.', 400);
  const openCase = req.body.openCase !== false;
  const description = [data.title, `Động vật: ${data.animal}`, data.description, `Người báo: ${data.reporter}`].join('\n').slice(0, 2000);
  const report = await createDispatchReport({
    source: 'cuoc_goi_internet',
    callId: call.id,
    phone: data.phone,
    locationText: data.location,
    description,
    priority: intakePriorities[data.priority],
    openCase,
  }, req.user);
  call.intake = {
    ...data,
    id: `CG-${call.id}`,
    reportId: report.id,
    reportCode: report.code,
    sourceCallId: call.id,
    status: report.rescue ? 'Chờ phân công' : 'Chờ xác minh',
    members: [],
    leader: '',
    log: [`${new Date().toISOString()} · ${req.user.name} xác nhận tin từ cuộc gọi (${report.code})`],
    reviewedAt: new Date().toISOString(),
    reviewedBy: req.user.id,
  };
  await service.save(call); ok(res, call.intake);
}));
router.attachServer = server => realtime.attachServer?.(server);
router.shutdown = async () => {
  await Promise.allSettled([...realtime.sessions.keys()].map(id => realtime.stop(service.get(id), 'server_shutdown')));
  await Promise.allSettled(jobs.jobs.values());
  await Promise.allSettled(service.writes.values());
};
return router;
}
module.exports = createVoiceRouter();
module.exports.createVoiceRouter = createVoiceRouter;
