const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const { phoneOtp } = require('../services/phone-otp.service');
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const limit = rateLimit({ windowMs: 900000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, message: 'Quá nhiều yêu cầu OTP. Vui lòng thử lại sau.' } });
router.post('/request', limit, async (req, res, next) => {
  try { res.json({ success: true, data: await phoneOtp.start(req.body?.phone) }); } catch (error) { next(error); }
});
router.post('/verify', limit, async (req, res, next) => {
  try { res.json({ success: true, data: await phoneOtp.check(req.body?.challengeId, req.body?.code) }); } catch (error) { next(error); }
});
module.exports = router;
