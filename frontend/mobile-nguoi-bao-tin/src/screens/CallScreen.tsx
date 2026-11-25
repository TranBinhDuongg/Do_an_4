import { ReporterPageHeader } from '../components/ReporterPageHeader';
import { rescueTheme } from '../theme';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePreventRemove } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AudioModule } from 'expo-audio';
import { useNetworkState } from 'expo-network';
import CallSurface from '../components/CallSurface';
import { useReportSession } from '../components/ReportSession';
import { API_URL } from '../config';
const hotline = (process.env.EXPO_PUBLIC_RESCUE_PHONE || '').trim();
export default function CallScreen() {
  const { phone } = useReportSession();
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  usePreventRemove(active, () => {
    setError('Hãy bấm Kết thúc trong màn hình gọi và lưu bản ghi còn chờ trước khi rời đi.');
    if (Platform.OS !== 'web') Alert.alert('Cuộc gọi còn mở', 'Bấm Kết thúc và lưu bản ghi còn chờ trước khi rời màn hình.');
  });
  async function open() {
    if (opening) return;
    setOpening(true); setError('');
    try {
      const url = new URL(API_URL);
      if (url.protocol !== 'https:' && !(Platform.OS === 'web' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Gọi trong app cần máy chủ HTTPS để dùng micro.');
      if (Platform.OS !== 'web' && !(await AudioModule.requestRecordingPermissionsAsync()).granted) throw new Error('Cần cho phép micro để gọi Internet.');
      setReady(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Chưa mở được cuộc gọi.'); }
    finally { setOpening(false); }
  }
  async function sim() {
    if (!/^\+?[0-9]{3,15}$/.test(hotline)) { setError('Trung tâm chưa cấu hình số trực.'); return; }
    try { await Linking.openURL('tel:' + hotline); } catch { setError('Không mở được trình quay số. Gọi trực tiếp: ' + hotline); }
  }
  return <SafeAreaView style={s.page}>
    <View style={s.header}><Pressable accessibilityRole="button" disabled={active} onPress={() => router.canGoBack() ? router.back() : router.replace('/')} style={s.back}><Text style={s.label}>‹ Về báo tin</Text></Pressable><Text style={s.label}>Gọi qua Internet</Text></View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {offline && <Text style={s.error}>Mất kết nối Internet. Bạn có thể gọi qua SIM sau khi kết thúc cuộc gọi này.</Text>}
    {ready ? <CallSurface uri={API_URL + '/voice/ui/?embedded=1'} phone={phone} onState={setActive} onError={setError} /> : <View style={s.content}>
      <ReporterPageHeader icon="headphones" title="Kết nối người trực" description="Trao đổi trực tiếp với trung tâm ngay trong app. Cho phép micro và giữ app mở trong cuộc gọi." />
      <Pressable accessibilityRole="button" disabled={opening || offline} onPress={() => void open()} style={[s.button, (opening || offline) && { opacity: 0.5 }]}><Text style={s.white}>{opening ? 'Đang mở…' : 'Mở màn hình gọi'}</Text></Pressable>
    </View>}
    {!active && <Pressable accessibilityRole="button" onPress={() => void sim()} style={s.sim}><Text style={s.label}>Gọi qua SIM {hotline ? '· ' + hotline : ''}</Text><Text style={s.copy}>Không cần Internet · cước theo nhà mạng</Text></Pressable>}
  </SafeAreaView>;
}
const s = StyleSheet.create({ page: { flex: 1, backgroundColor: rescueTheme.canvas }, header: { padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: rescueTheme.border }, back: { minHeight: 48, justifyContent: 'center', padding: 8 }, label: { fontSize: 14, color: rescueTheme.ink, fontWeight: '700' }, content: { padding: 24, gap: 20, width: '100%', maxWidth: 560, alignSelf: 'center', flex: 1 }, title: { fontSize: 30, lineHeight: 38, color: rescueTheme.ink, fontWeight: '800' }, copy: { color: rescueTheme.muted, fontSize: 13, lineHeight: 21 }, button: { backgroundColor: rescueTheme.primary, minHeight: 56, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, white: { color: 'white', fontWeight: '700' }, error: { color: rescueTheme.error, padding: 16, fontSize: 13 }, sim: { backgroundColor: rescueTheme.surface, padding: 18, gap: 5, borderTopWidth: 1, borderColor: rescueTheme.border } });
