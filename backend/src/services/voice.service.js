const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, randomBytes, createHash, randomInt } = require('node:crypto');
const AppError = require('../utils/app-error');

const digest = value => createHash('sha256').update(value).digest('hex');
class VoiceService {
  constructor(directory = path.resolve(__dirname, '../../storage/voice'), { now = Date.now, choose = randomInt } = {}) {
    this.directory = directory;
    this.calls = new Map();
    this.writes = new Map();
    this.presence = new Map();
    this.offers = new Map();
    this.attempted = new Map();
    this.now = now;
    this.choose = choose;
    this.ready = this.load();
  }
  async load() {
    await fs.mkdir(this.directory, { recursive: true });
    for (const file of await fs.readdir(this.directory)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(file)) continue;
      const call = JSON.parse(await fs.readFile(path.join(this.directory, file), 'utf8'));
      call.signals = [];
      if (call.status !== 'ended') { call.status = 'ended'; call.endedAt = new Date().toISOString(); }
      if (call.ai && ['active', 'connecting'].includes(call.ai.state)) { call.ai.state = 'ended'; call.ai.endReason = 'server_restarted'; }
      if (call.analysisState?.status === 'processing') call.analysisState = { status: 'failed', message: 'Máy chủ khởi động lại khi đang phân tích. Có thể thử lại.' };
      this.calls.set(call.id, call);
    }
  }
  save(call) {
    const snapshot = JSON.stringify({ ...call, signals: [] });
    const previous = this.writes.get(call.id) || Promise.resolve();
    const writing = previous.catch(() => {}).then(() => this.write(call.id, snapshot));
    this.writes.set(call.id, writing);
    return writing;
  }
  async write(id, snapshot) {
    // Unique temporary file avoids overlapping writes sharing the same temporary path.
    const target = path.join(this.directory, `${id}.json`);
    const temporary = `${target}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, snapshot);
    await fs.rename(temporary, target);
  }
  view(call) {
    const { callerKey, signals, ...publicCall } = call;
    return { ...publicCall, assignment: this.offers.get(call.id) || null };
  }
  heartbeat(user, { sessionId, ready }) {
    if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(sessionId) || typeof ready !== 'boolean') throw new AppError('Trạng thái trực không hợp lệ.', 400);
    this.presence.set(`${user.id}:${sessionId}`, { userId: user.id, name: user.name, ready, seenAt: this.now() });
    this.distribute();
    return { ready, onlineForSeconds: 15 };
  }
  distribute() {
    const now = this.now();
    const available = new Map();
    for (const [key, person] of this.presence) {
      if (now - person.seenAt >= 15000) { this.presence.delete(key); continue; }
      if (person.ready) available.set(person.userId, person);
    }
    const occupied = new Set([...this.calls.values()].filter(call => call.status === 'active').map(call => call.dispatcherId));
    for (const id of occupied) available.delete(id);
    for (const [id, offer] of this.offers) {
      if (this.calls.get(id)?.status !== 'ringing' || !available.has(offer.dispatcherId) || offer.expiresAt <= now) {
        this.offers.delete(id);
      }
    }
    const reserved = new Set([...this.offers.values()].map(offer => offer.dispatcherId));
    const waiting = [...this.calls.values()].filter(call => call.status === 'ringing').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const call of waiting) {
      if (this.offers.has(call.id)) continue;
      let candidates = [...available.values()].filter(person => !reserved.has(person.userId));
      if (!candidates.length) break;
      const tried = this.attempted.get(call.id) || new Set();
      const fresh = candidates.filter(person => !tried.has(person.userId));
      if (fresh.length) candidates = fresh;
      else tried.clear();
      const person = candidates[this.choose(candidates.length)];
      tried.add(person.userId); this.attempted.set(call.id, tried);
      this.offers.set(call.id, { dispatcherId: person.userId, name: person.name, expiresAt: now + 15000 });
      reserved.add(person.userId);
    }
    for (const id of this.attempted.keys()) if (this.calls.get(id)?.status !== 'ringing') this.attempted.delete(id);
  }
  get(id) {
    const call = this.calls.get(id);
    if (!call) throw new AppError('Không tìm thấy cuộc gọi.', 404);
    return call;
  }
  async create(body) {
    await this.ready;
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100 ||
        typeof body.phone !== 'string' || !/^[+0-9 ()-]{8,24}$/.test(body.phone) || !/^[0-9]{8,15}$/.test(body.phone.replace(/\D/g, '')) || body.consent !== true) {
      throw new AppError('Nhập tên, số liên hệ và đồng ý ghi âm, phân tích cuộc gọi.', 400);
    }
    this.expire();
    if ([...this.calls.values()].filter(c => c.status !== 'ended').length >= 10) throw new AppError('Hàng chờ đã đầy. Hãy thử lại sau.', 429);
    const token = randomBytes(32).toString('hex');
    const call = { id: randomUUID(), name: body.name.trim(), phone: body.phone.trim(), phoneVerified: false,
      consent: true, consentAt: new Date(this.now()).toISOString(), createdAt: new Date(this.now()).toISOString(),
      aiConsent: body.aiConsent === true,
      status: 'ringing', callerKey: digest(token), signals: [], dispatcherId: null, recording: null, analysis: null };
    this.calls.set(call.id, call);
    this.distribute();
    await this.save(call);
    return { ...this.view(call), token };
  }
  expire() {
    for (const call of this.calls.values()) {
      const age = this.now() - Date.parse(call.createdAt);
      if ((call.status === 'ringing' && age > 90000) || (['active', 'ai_connecting', 'ai_active'].includes(call.status) && age > 15 * 60000)) {
        call.status = 'ended'; call.endedAt = new Date().toISOString();
        void this.save(call).catch(() => {});
      }
    }
    this.distribute();
  }
  authorize(call, token, user, owner = false) {
    if (user) {
      if (owner && call.handledBy !== 'ai' && call.dispatcherId !== user.id) throw new AppError('Cuộc gọi do nhân viên khác tiếp nhận.', 403);
      return 'dispatcher';
    }
    if (typeof token !== 'string' || digest(token) !== call.callerKey) throw new AppError('Không có quyền truy cập cuộc gọi.', 403);
    return 'caller';
  }
  async claim(call, user) {
    if (call.status !== 'ringing') throw new AppError('Cuộc gọi đã kết thúc hoặc đã được tiếp nhận.', 409);
    if ([...this.calls.values()].some(c => c.status === 'active' && c.dispatcherId === user.id)) throw new AppError('Bạn đang có một cuộc gọi khác.', 409);
    call.dispatcherId = user.id; call.handledBy = 'human'; call.status = 'active'; call.acceptedAt = new Date().toISOString();
    this.distribute();
    await this.save(call);
  }
  signal(call, role, payload) {
    if (!['ringing', 'active'].includes(call.status)) throw new AppError('Cuộc gọi đã kết thúc hoặc chuyển sang AI.', 409);
    if (!payload || !['offer', 'answer', 'ice'].includes(payload.type) || JSON.stringify(payload).length > 20000 || call.signals.length >= 500) throw new AppError('Tín hiệu không hợp lệ.', 400);
    if ((payload.type === 'offer' && role !== 'caller') || (payload.type === 'answer' && role !== 'dispatcher')) throw new AppError('Sai vai trò cuộc gọi.', 403);
    call.signals.push({ seq: call.signals.length + 1, role, payload });
  }
  reserveAI(call, waitSeconds, maxConcurrent) {
    if (call.status !== 'ringing') throw new AppError('Cuộc gọi đã được tiếp nhận hoặc kết thúc.', 409);
    if (!call.aiConsent) throw new AppError('Người gọi chưa đồng ý đối thoại với AI.', 403);
    if (this.now() - Date.parse(call.createdAt) < waitSeconds * 1000) throw new AppError('Đang ưu tiên chờ nhân viên nhận cuộc gọi.', 409);
    if (call.ai?.attempted) throw new AppError('Đã thử kết nối AI cho cuộc gọi này. Hãy tiếp tục chờ nhân viên.', 409);
    if ([...this.calls.values()].filter(item => ['ai_active', 'ai_connecting'].includes(item.status)).length >= maxConcurrent) throw new AppError('Các phiên AI đang bận. Vui lòng tiếp tục chờ nhân viên.', 429);
    call.status = 'ai_connecting'; call.handledBy = 'ai';
    call.ai = { attempted: true, state: 'connecting', turns: [], startedAt: new Date().toISOString() };
    this.distribute();
  }
  async end(call) {
    if (call.status !== 'ended') { call.status = 'ended'; call.endedAt = new Date().toISOString(); this.distribute(); await this.save(call); }
  }
}
module.exports = { VoiceService };
