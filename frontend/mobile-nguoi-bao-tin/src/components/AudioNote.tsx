import { rescueTheme } from '../theme';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import Feather from '@expo/vector-icons/Feather';
import type { AudioNote as Note } from '../reports';
import { retainAudio } from '../draft-persistence';

export function AudioPlayback({ audio }: { audio: Note }) {
  const player = useAudioPlayer(audio.uri);
  const status = useAudioPlayerStatus(player);
  const [error, setError] = useState('');
  async function play() {
    try {
      if (status.playing) { player.pause(); return; }
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (status.didJustFinish) await player.seekTo(0);
      player.play(); setError('');
    } catch { setError('Chưa phát được bản ghi. Hãy thử nghe lại.'); }
  }
  return <View><Pressable accessibilityRole="button" onPress={() => void play()} style={s.button}><Feather name={status.playing ? 'pause' : 'play'} size={18} color={rescueTheme.ink} /><Text style={s.label}>{status.playing ? 'Tạm dừng' : 'Nghe bản ghi'} · {Math.ceil(audio.durationMs / 1000)} giây</Text></Pressable>{!!error && <Text style={s.error}>{error}</Text>}</View>;
}
export function AudioNote({ audio, consent, disabled, onChange, onConsent, onBusy }: { audio?: Note; consent: boolean; disabled: boolean; onChange: (audio?: Note) => Promise<void>; onConsent: (value: boolean) => void; onBusy: (value: boolean) => void }) {
  const webMime = Platform.OS === 'web' && typeof MediaRecorder !== 'undefined' ? ['audio/webm', 'audio/mp4', 'audio/ogg'].find(mime => MediaRecorder.isTypeSupported(mime)) : undefined;
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000, web: { mimeType: webMime || 'audio/webm', bitsPerSecond: 64000 } });
  const state = useAudioRecorderState(recorder, 250);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const active = useRef(false);
  const started = useRef(0);
  const lock = useRef(false);
  const stopRef = useRef<() => Promise<void>>(async () => {});
  async function stop() {
    if (!active.current || lock.current) return;
    lock.current = true; setWorking(true);
    try {
      const durationMs = Math.min(120000, Math.max(1, recorder.getStatus().durationMillis || Date.now() - started.current));
      await recorder.stop(); active.current = false;
      if (!recorder.uri) throw new Error('Chưa có âm thanh để lưu. Hãy ghi lại.');
      const mime = Platform.OS === 'web' ? (webMime || 'audio/webm') : 'audio/mp4';
      const uri = await retainAudio(recorder.uri, mime);
      await onChange({ uri, mime, durationMs });
      setError('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Chưa lưu được bản ghi.'); }
    finally { active.current = false; lock.current = false; setWorking(false); onBusy(false); await setAudioModeAsync({ allowsRecording: false }).catch(() => {}); }
  }
  useEffect(() => { stopRef.current = stop; });
  useEffect(() => {
    const timer = setInterval(() => { if (active.current && Date.now() - started.current >= 120000) void stopRef.current(); }, 500);
    const subscription = AppState.addEventListener('change', value => { if (value !== 'active') void stopRef.current(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  async function start() {
    if (lock.current || disabled) return;
    lock.current = true; setWorking(true); onBusy(true); setError('');
    try {
      if (Platform.OS === 'web' && !webMime) throw new Error('Trình duyệt chưa hỗ trợ ghi âm. Bạn vẫn có thể gửi ảnh và mô tả.');
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error('Cần quyền micro để ghi lời nhắn.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      started.current = Date.now(); active.current = true; recorder.record();
    } catch (failure) { active.current = false; onBusy(false); setError(failure instanceof Error ? failure.message : 'Chưa bật được micro.'); }
    finally { lock.current = false; setWorking(false); }
  }
  return <View style={s.box}>
    <Text style={s.label}>Nói thêm về tình huống</Text>
    <Text style={s.copy}>Không bắt buộc · tối đa 2 phút. Nêu con vật, tình trạng và điểm nhận biết gần đó.</Text>
    {audio && !state.isRecording && <><AudioPlayback audio={audio} /><Pressable accessibilityRole="button" disabled={disabled || working} onPress={() => void onChange(undefined).catch(() => setError('Chưa xóa được bản ghi.'))} style={s.button}><Text style={s.error}>Xóa để ghi lại</Text></Pressable></>}
    {(!audio || state.isRecording) && <Pressable accessibilityRole="button" disabled={working || (disabled && !state.isRecording)} onPress={() => void (active.current ? stop() : start())} style={[s.button, state.isRecording && s.recording]}><Feather name={state.isRecording ? 'square' : 'mic'} color={rescueTheme.ink} size={20} /><Text style={s.label}>{working ? 'Đang xử lý…' : state.isRecording ? `Dừng và lưu · ${Math.floor(state.durationMillis / 1000)} giây` : 'Ghi lời nhắn'}</Text></Pressable>}
    {audio && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent, disabled }} disabled={disabled} onPress={() => onConsent(!consent)} style={s.button}><Feather name={consent ? 'check-square' : 'square'} color={rescueTheme.ink} size={22} /><Text style={[s.copy, { flex: 1 }]}>Cho phép gửi bản ghi đến dịch vụ AI của trung tâm để chép lời, tóm tắt. Nhân viên vẫn kiểm tra lại.</Text></Pressable>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </View>;
}
const s = StyleSheet.create({ box: { gap: 10, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: rescueTheme.border, backgroundColor: rescueTheme.soft }, label: { fontSize: 14, fontWeight: '700', color: rescueTheme.ink }, copy: { fontSize: 12, lineHeight: 19, color: rescueTheme.muted }, button: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }, recording: { backgroundColor: rescueTheme.warning, padding: 12, borderRadius: 10 }, error: { color: rescueTheme.error, fontSize: 12, lineHeight: 19 } });
