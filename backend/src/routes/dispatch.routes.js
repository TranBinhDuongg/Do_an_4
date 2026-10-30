const router = require('express').Router();
const { requireDispatcher } = require('../controllers/auth.controller');
const { DispatchRepository } = require('../repositories/dispatch.repository');
const { DispatchService, requireId } = require('../services/dispatch.service');
const AppError = require('../utils/app-error');
const repository = new DispatchRepository();
const service = new DispatchService(repository);
router.use(requireDispatcher);
router.get('/', async (req, res, next) => {
  try { const [reports, staff] = await Promise.all([repository.list(), repository.staff()]); res.json({ success: true, data: { reports, staff } }); }
  catch (error) { next(error); }
});
router.post('/manual', async (req, res, next) => {
  try { res.status(201).json({ success: true, data: await service.createManual(req.body, req.user) }); }
  catch (error) { next(error); }
});
router.get('/:id', async (req, res, next) => {
  try { res.json({ success: true, data: await repository.detail(requireId(req.params.id)) }); } catch (error) { next(error); }
});
for (const action of ['review', 'assign', 'progress']) router.post(`/:id/${action}`, async (req, res, next) => {
  try { res.json({ success: true, data: await service[action](req.params.id, req.body, req.user) }); } catch (error) { next(error); }
});
router.use((error, req, res, next) => {
  if (error.statusCode) return next(error);
  console.error('Dispatch request failed:', error.code || 'unknown');
  next(new AppError('Máy chủ chưa xử lý được yêu cầu. Hãy tải lại để kiểm tra kết quả.', 503));
});
module.exports = router;
