const fs = require('node:fs/promises');
const path = require('node:path');
const AppError = require('../utils/app-error');
const { analyzeRecording } = require('./voice-analysis');
const { aiSettings } = require('./voice-ai-settings');

class VoiceAnalysisJobs {
  constructor(service, analyze = analyzeRecording) { this.service = service; this.analyze = analyze; this.jobs = new Map(); }
  run(call) {
    if (this.jobs.has(call.id)) return this.jobs.get(call.id);
    if (call.analysis) return Promise.resolve(call.analysis);
    const job = this.process(call).finally(() => this.jobs.delete(call.id));
    this.jobs.set(call.id, job); return job;
  }
  async process(call) {
    if (call.status !== 'ended') throw new AppError('Hãy kết thúc cuộc gọi trước khi phân tích.', 409);
    const turns = call.ai?.turns || [];
    const hasCallerSpeech = turns.some(turn => turn.role === 'caller' && turn.text.trim());
    if (!call.recording && !hasCallerSpeech) throw new AppError('Chưa có bản ghi hoặc lời thoại người gọi để phân tích.', 409);
    call.analysisState = { status: 'processing', updatedAt: new Date().toISOString() };
    await this.service.save(call);
    try {
      const transcript = call.recording ? undefined : turns.map(turn => `${turn.role === 'caller' ? 'Người báo' : 'Trợ lý AI'}: ${turn.text}`).join('\n');
      const bytes = call.recording ? await fs.readFile(path.join(this.service.directory, call.recording.filename)) : null;
      const result = await this.analyze(bytes, call.recording?.mime, transcript);
      call.analysis = { ...result, source: call.recording ? 'recording' : 'realtime', requiresReview: true };
      call.analysisState = { status: 'completed', updatedAt: new Date().toISOString() };
      await this.service.save(call); return call.analysis;
    } catch (error) {
      call.analysisState = { status: error.statusCode === 503 ? 'unavailable' : 'failed', message: error.statusCode ? error.message : 'Không phân tích được cuộc gọi. Có thể thử lại.', updatedAt: new Date().toISOString() };
      await this.service.save(call); throw error;
    }
  }
  enqueue(call) {
    if (aiSettings().autoAnalyze) void this.run(call).catch(() => {});
  }
}
module.exports = { VoiceAnalysisJobs };
