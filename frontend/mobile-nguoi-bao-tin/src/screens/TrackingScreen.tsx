import { ReporterPageHeader } from '../components/ReporterPageHeader';
import { rescueTheme } from '../theme';
import { useCallback, useEffect, useState } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { router, useFocusEffect } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { PhoneVerification } from '../components/PhoneVerification';
import { ReporterNavigation } from '../components/ReporterNavigation';
import { useReportSession } from '../components/ReportSession';
import { canonicalPhone, phoneIsValid, ReportError } from '../reports';
import { loadMyReports, reportStages } from '../tracking';
import type { TrackedReport } from '../tracking';
import { loadSavedKeys } from '../saved-reports';

const date = (value: string) => new Date(value).toLocaleString('vi-VN');
const stages = ['cho_xac_minh', 'cho_phan_cong', 'da_phan_cong', 'dang_di_chuyen', 'dang_xu_ly', 'hoan_thanh'];
function ReportCard({ report }: { report: TrackedReport }) {
  const [expanded, setExpanded] = useState(false);
  const status = report.rescue?.status || report.status;
  const stopped = ['tu_choi', 'da_huy'].includes(status);
  const step = status === 'da_xac_minh' ? 1 : stages.indexOf(status);
  return <View style={s.card}>
    <View style={s.row}><Text selectable style={s.code}>{report.code}</Text><View style={[s.badge, stopped && s.badgeStopped]}><Text style={[s.badgeText, stopped && s.stoppedText]}>{reportStages[status]}</Text></View></View>
    <Text style={s.description} numberOfLines={expanded ? undefined : 3}>{report.description || 'Tin báo bằng ảnh hiện trường'}</Text>
    <Text style={s.small}>Đã gửi {date(report.createdAt)}</Text>
    {report.phoneVerification === 'mock' && <Text style={s.mock}>Tin thử nghiệm · OTP mô phỏng</Text>}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={s.expand} onPress={() => setExpanded(value => !value)}><Text style={s.expandText}>{expanded ? 'Thu gọn' : 'Xem tiến độ & phản hồi'}</Text><Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={rescueTheme.ink} /></Pressable>
    {expanded && <View style={s.details}>
      {!stopped && stages.map((stage, index) => <View key={stage} style={s.step}><View style={[s.dot, index <= step && s.done]}>{index <= step && <Feather name="check" size={12} color={rescueTheme.surface} />}</View><Text style={[s.stepText, index === step && s.stepCurrent]}>{reportStages[stage]}</Text>{index === step && <Text style={s.current}>Hiện tại</Text>}</View>)}
      {report.reviewedAt && <Text style={s.small}>Xác minh: {date(report.reviewedAt)}</Text>}
      {report.rescue?.finishedAt && <Text style={s.small}>Kết thúc: {date(report.rescue.finishedAt)}</Text>}
      {(report.reason || report.rescue?.result) && <View style={s.feedback}><Text style={s.feedbackTitle}>Phản hồi từ trung tâm</Text><Text selectable style={s.copy}>{report.reason || report.rescue?.result}</Text></View>}
      {status === 'cho_xac_minh' && <Text style={s.copy}>Trung tâm đang chờ xác minh thông tin. Gửi tin thành công chưa đồng nghĩa đội cứu hộ đã nhận nhiệm vụ.</Text>}
      {['cho_phan_cong', 'da_phan_cong', 'da_xac_minh'].includes(status) && <Text style={s.copy}>Trung tâm đã tiếp nhận. Đội cứu hộ chưa xác nhận xuất phát.</Text>}
    </View>}
  </View>;
}
export default function TrackingScreen() {
  const [reports, setReports] = useState<TrackedReport[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [legacy, setLegacy] = useState(false);
  useFocusEffect(useCallback(() => {
    void revision;
    const controller = new AbortController();
    setLoading(true); setError('');
    void loadSavedKeys().then(keys => keys.length ? loadMyReports('', controller.signal, keys) : []).then(items => { if (!controller.signal.aborted) setReports(items); }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Chưa tải được tin đã gửi.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]));
  if (legacy) return <View style={s.flex}><Pressable accessibilityRole="button" onPress={() => setLegacy(false)} style={s.refresh}><Text style={s.refreshText}>‹ Về tin trên thiết bị</Text></Pressable><LegacyTrackingScreen /></View>;
  return <SafeAreaView style={s.page}><StatusBar style="dark" /><ScrollView contentContainerStyle={s.content}>
    <ReporterPageHeader icon="inbox" title="Tin của bạn" description="Theo dõi tiến độ cứu hộ và phản hồi của trung tâm." /><View style={s.privacy}><Feather name="lock" size={18} color={rescueTheme.primary}/><Text style={[s.small,s.flex]}>Mã tra cứu được lưu riêng trên thiết bị, không cần SMS. Xóa dữ liệu app sẽ mất các mã này.</Text></View>
    <Pressable accessibilityRole="button" disabled={loading} onPress={() => setRevision(value => value + 1)} style={s.refresh}><Feather name="refresh-cw" size={17} color={rescueTheme.ink} /><Text style={s.refreshText}>Cập nhật tiến độ</Text></Pressable>
    {loading && <ActivityIndicator color={rescueTheme.ink} />}
    {!!error && <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>}
    {reports.map(report => <ReportCard key={report.id} report={report} />)}
    {!loading && !error && !reports.length && <View style={s.empty}><View style={s.headerIcon}><Feather name="send" size={25} color={rescueTheme.primary}/></View><Text style={s.sectionTitle}>Chưa có tin đã được nhận</Text><Text style={s.copy}>Tin còn chờ mạng nằm ở trang báo tin. App chỉ hiển thị ở đây sau khi trung tâm đã nhận.</Text><Pressable accessibilityRole="button" onPress={() => router.navigate('/')} style={s.button}><Text style={s.buttonText}>Về báo tin</Text></Pressable></View>}
    <Pressable accessibilityRole="button" onPress={() => setLegacy(true)} style={s.expand}><Text style={s.small}>Tra cứu tin từ phiên bản cũ</Text></Pressable>
  </ScrollView><ReporterNavigation active="tracking" /></SafeAreaView>;
}
function LegacyTrackingScreen() {
  const { phone, setPhone, grant, setGrant } = useReportSession();
  const [result, setResult] = useState<{ token: string; revision: number; reports: TrackedReport[]; error: string; updatedAt: string }>({ token: '', revision: -1, reports: [], error: '', updatedAt: '' });
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const matching = !!grant && result.token === grant.token;
  const reports = matching ? result.reports : [];
  const loading = !!grant && (!matching || result.revision !== revision);
  const loaded = matching && !!result.updatedAt;
  const error = matching ? result.error : '';
  const updatedAt = matching ? result.updatedAt : '';
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => setGrant(undefined), Math.max(0, grant.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [grant, setGrant]);
  useEffect(() => {
    if (!grant || grant.phone !== canonicalPhone(phone) || grant.expiresAt <= Date.now()) return;
    const controller = new AbortController();
    loadMyReports(grant.token, controller.signal).then(items => {
      if (!controller.signal.aborted) setResult({ token: grant.token, revision, reports: items, error: '', updatedAt: new Date().toLocaleTimeString('vi-VN') });
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if (failure instanceof ReportError && failure.code === 'PHONE_VERIFICATION_REQUIRED') setGrant(undefined);
      setResult(previous => ({ token: grant.token, revision, reports: previous.token === grant.token ? previous.reports : [], updatedAt: previous.token === grant.token ? previous.updatedAt : '', error: failure instanceof Error ? failure.message : 'Chưa tải được tin báo.' }));
    });
    return () => controller.abort();
  }, [grant, phone, revision, setGrant]);
  const visible = reports.filter(report => `${report.code} ${report.description}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  return <SafeAreaView style={s.page}><StatusBar style="dark" /><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
    <View style={s.header}><View style={s.headerIcon}><Feather name="inbox" size={23} color={rescueTheme.ink} /></View><Text style={s.eyebrow}>ĐỒNG HÀNH CÙNG BẠN</Text></View>
    <Text accessibilityRole="header" style={s.title}>Tin bạn đã gửi.</Text><Text style={s.copy}>Theo dõi từng bước cứu hộ và nhận phản hồi từ trung tâm.</Text>
    <View style={s.verification}><Text style={s.label}>Số điện thoại đã dùng để báo tin</Text><TextInput accessibilityLabel="Số điện thoại tra cứu tin báo" value={phone} onChangeText={value => { if (canonicalPhone(value) !== canonicalPhone(phone)) setGrant(undefined); setPhone(value); }} keyboardType="phone-pad" autoComplete="tel" maxLength={24} placeholder="Nhập số của bạn" placeholderTextColor={rescueTheme.muted} style={s.input} />
      {phoneIsValid(phone) ? <PhoneVerification key={canonicalPhone(phone)} phone={phone} grant={grant} onVerified={setGrant} disabled={loading} /> : <Text style={s.small}>Xác thực OTP để chỉ xem những tin gắn với số của bạn. Không cần tạo tài khoản.</Text>}
    </View>
    {grant && <><View style={s.row}><View style={s.flex}><Text style={s.sectionTitle}>Lịch sử báo tin</Text><Text style={s.small}>{updatedAt ? `Cập nhật lúc ${updatedAt}` : 'Tối đa 100 tin gần nhất'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Làm mới tin đã gửi" disabled={loading} onPress={() => setRevision(value => value + 1)} style={s.refresh}><Feather name="refresh-cw" size={19} color={rescueTheme.ink} /><Text style={s.refreshText}>Làm mới</Text></Pressable></View>
      {loaded && reports.length > 0 && <TextInput accessibilityLabel="Tìm mã hoặc nội dung tin đã gửi" value={search} onChangeText={setSearch} placeholder="Tìm mã TB-… hoặc nội dung" placeholderTextColor={rescueTheme.muted} style={s.input} />}
    </>}
    {loading && <View style={s.loading}><ActivityIndicator color={rescueTheme.ink} /><Text accessibilityLiveRegion="polite" style={s.small}>Đang tải tin của bạn…</Text></View>}
    {!!error && <View style={s.error}><Text accessibilityRole="alert" style={s.errorText}>{error}</Text>{grant && <Pressable accessibilityRole="button" disabled={loading} onPress={() => setRevision(value => value + 1)} style={s.expand}><Text style={s.expandText}>Thử tải lại</Text></Pressable>}</View>}
    {visible.map(report => <ReportCard key={report.id} report={report} />)}
    {loaded && !loading && !error && visible.length === 0 && <View style={s.empty}><Feather name="inbox" size={34} color={rescueTheme.muted} /><Text style={s.sectionTitle}>{search ? 'Không tìm thấy tin phù hợp' : 'Chưa có tin báo nào'}</Text><Text style={s.copy}>{search ? 'Thử mã tin hoặc từ khóa khác.' : 'Tin gửi thành công bằng số điện thoại này sẽ được lưu tại đây.'}</Text><Pressable accessibilityRole="button" onPress={() => search ? setSearch('') : router.navigate('/')} style={s.button}><Text style={s.buttonText}>{search ? 'Xóa tìm kiếm' : 'Về trang báo tin'}</Text></Pressable></View>}
    <View style={s.privacy}><Feather name="lock" size={16} color={rescueTheme.muted} /><Text style={[s.small, s.flex]}>Ảnh, tọa độ và nhật ký nội bộ chỉ dành cho nhân viên điều phối.</Text></View>
  </ScrollView></KeyboardAvoidingView><ReporterNavigation active="tracking" /></SafeAreaView>;
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: rescueTheme.canvas }, flex: { flex: 1 }, content: { padding: 24, paddingBottom: 32, gap: 17, width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }, headerIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: rescueTheme.soft, justifyContent: 'center', alignItems: 'center' }, eyebrow: { color: rescueTheme.muted, fontSize: 12, letterSpacing: 1.5, fontWeight: '700' },
  title: { color: rescueTheme.ink, fontSize: 33, lineHeight: 41, letterSpacing: -1.1, fontWeight: '800' }, copy: { color: rescueTheme.muted, fontSize: 14, lineHeight: 23 }, small: { color: rescueTheme.muted, fontSize: 12, lineHeight: 19 }, label: { color: rescueTheme.ink, fontSize: 13, fontWeight: '700' },
  verification: { gap: 16, marginVertical: 8, padding: 20, backgroundColor: rescueTheme.surface, borderRadius: 16, borderWidth: 1, borderColor: rescueTheme.border }, input: { borderWidth: 1, borderColor: rescueTheme.border, backgroundColor: rescueTheme.surface, minHeight: 54, borderRadius: 15, padding: 15, color: rescueTheme.ink, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }, sectionTitle: { color: rescueTheme.ink, fontSize: 19, fontWeight: '700', marginBottom: 5 }, refresh: { borderWidth: 1, borderColor: rescueTheme.border, borderRadius: 10, backgroundColor: rescueTheme.surface, flexDirection: 'row', gap: 7, alignItems: 'center', minHeight: 48, paddingHorizontal: 8 }, refreshText: { fontSize: 12, fontWeight: '600', color: rescueTheme.ink },
  card: { backgroundColor: rescueTheme.surface, borderWidth: 1, borderColor: rescueTheme.border, borderRadius: 14, padding: 20, gap: 12 }, code: { color: rescueTheme.ink, fontSize: 14, fontWeight: '800' }, badge: { backgroundColor: rescueTheme.soft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 7 }, badgeText: { color: rescueTheme.primary, fontSize: 12, fontWeight: '700' }, badgeStopped: { backgroundColor: '#F7E9DE' }, stoppedText: { color: '#965438' }, description: { color: rescueTheme.ink, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  mock: { color: '#986437', fontSize: 11 }, expand: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: rescueTheme.border, paddingTop: 12, marginTop: 3 }, expandText: { color: rescueTheme.ink, fontSize: 12, fontWeight: '700' }, details: { gap: 15, paddingTop: 5 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 }, dot: { width: 20, height: 20, borderRadius: 10, backgroundColor: rescueTheme.soft, borderWidth: 1, borderColor: rescueTheme.border, alignItems: 'center', justifyContent: 'center' }, done: { backgroundColor: rescueTheme.primary, borderColor: rescueTheme.primary }, stepText: { color: rescueTheme.muted, fontSize: 12, flex: 1 }, stepCurrent: { color: rescueTheme.ink, fontWeight: '700' }, current: { color: rescueTheme.primary, fontSize: 10 },
  feedback: { padding: 15, borderRadius: 12, gap: 8, backgroundColor: rescueTheme.soft }, feedbackTitle: { color: rescueTheme.ink, fontSize: 12, fontWeight: '700' }, error: { padding: 16, backgroundColor: rescueTheme.errorSurface, borderRadius: 14 }, errorText: { color: rescueTheme.error, fontSize: 13, lineHeight: 21 }, empty: { alignItems: 'center', gap: 14, padding: 25, backgroundColor: rescueTheme.soft, borderRadius: 20 }, loading: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, paddingVertical: 15 },
  button: { backgroundColor: rescueTheme.primary, padding: 16, borderRadius: 12, minHeight: 50, alignItems: 'center' }, buttonText: { color: rescueTheme.surface, fontSize: 13, fontWeight: '700' }, privacy: { padding: 16, borderRadius: 12, backgroundColor: rescueTheme.soft, flexDirection: 'row', gap: 9, marginTop: 5 },
});
