const integer = (value, fallback, min, max) => Number.isFinite(Number(value)) && value !== '' && value !== undefined ? Math.min(max, Math.max(min, Math.floor(Number(value)))) : fallback;
function aiSettings() {
  const provider = process.env.VOICE_AI_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'openai');
  const configured = provider === 'gemini' ? Boolean(process.env.GEMINI_API_KEY) : Boolean(process.env.OPENAI_API_KEY);
  return {
    provider, configured,
    available: configured && process.env.VOICE_AI_ENABLED !== 'false',
    autoAnalyze: process.env.VOICE_AUTO_ANALYZE !== 'false',
    waitSeconds: integer(process.env.VOICE_AI_WAIT_SECONDS, 20, 10, 60),
    maxSeconds: integer(process.env.VOICE_AI_MAX_SECONDS, 180, 30, 300),
    maxConcurrent: integer(process.env.VOICE_AI_MAX_CONCURRENT, 5, 1, 10),
    model: provider === 'gemini' ? process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live' : process.env.VOICE_REALTIME_MODEL || 'gpt-realtime-mini',
  };
}
module.exports = { aiSettings };
