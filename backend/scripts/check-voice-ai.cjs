// Optional live smoke test. Uses configured Gemini quota with synthetic speech only.
require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env') });
const { GoogleGenAI } = require('@google/genai');
const { analyzeGemini } = require('../src/services/voice-gemini-analysis');

async function main() {
  if (!process.env.GEMINI_API_KEY) throw new Error('Missing Gemini configuration');
  const chunks = [];
  let resolveTurn, rejectTurn;
  const turn = new Promise((resolve, reject) => { resolveTurn = resolve; rejectTurn = reject; });
  const timer = setTimeout(() => rejectTurn(new Error('Live audio timed out')), 20000);
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  let live;
  try {
    live = await ai.live.connect({ model: process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
      config: { responseModalities: ['AUDIO'], inputAudioTranscription: {}, outputAudioTranscription: {}, systemInstruction: 'Bạn đang kiểm thử âm thanh tiếng Việt. Chỉ đọc câu kiểm thử được yêu cầu, không thêm nội dung.' },
      callbacks: { onmessage: message => {
        const content = message.serverContent;
        for (const part of content?.modelTurn?.parts || []) if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/pcm')) chunks.push(Buffer.from(part.inlineData.data, 'base64'));
        if (content?.turnComplete && chunks.length) resolveTurn();
      }, onerror: () => rejectTurn(new Error('Live API error')), onclose: () => { if (!chunks.length) rejectTurn(new Error('Live connection closed before audio')); } },
    });
    live.sendClientContent({ turns: [{ role: 'user', parts: [{ text: 'Đọc câu kiểm thử này: Đây là dữ liệu giả lập. Có một con chó bị thương ở chân gần cổng chợ X. Người báo vẫn ở hiện trường.' }] }], turnComplete: true });
    await turn;
  } finally { clearTimeout(timer); live?.close(); }
  const pcm = Buffer.concat(chunks), header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(pcm.length + 36, 4); header.write('WAVE', 8); header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(24000, 24); header.writeUInt32LE(48000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  const result = await analyzeGemini(Buffer.concat([header, pcm]), 'audio/wav');
  console.log(JSON.stringify({ liveAudioReceived: pcm.length > 0, seconds: Math.round(pcm.length / 48000), audioTranscribed: Boolean(result.transcript), structuredAnalysis: Boolean(result.draft.title), provider: result.provider }));
}
main().catch(error => { console.error(JSON.stringify({ status: error.statusCode || error.status || 'failed', message: error.statusCode ? error.message : 'Gemini smoke test failed; check model access/quota and connectivity.' })); process.exitCode = 1; });
