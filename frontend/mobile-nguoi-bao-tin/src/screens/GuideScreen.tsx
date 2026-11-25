import { ReporterPageHeader } from '../components/ReporterPageHeader';
import { rescueTheme } from '../theme';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ReporterNavigation } from '../components/ReporterNavigation';
export default function GuideScreen() {
  return <SafeAreaView style={s.page}><ScrollView contentContainerStyle={s.content}>
    <ReporterPageHeader icon="shield" title="Báo tin đúng cách" description="Một vài bước đơn giản để giúp đỡ con vật và giữ an toàn cho bạn." />
    {[
      ['01', 'Quan sát từ nơi an toàn', 'Giữ khoảng cách, tránh làm con vật hoảng sợ. Nếu hiện trường nguy hiểm, rời đến vị trí an toàn trước khi liên hệ đội cứu hộ.'],
      ['02', 'Chụp / chọn ảnh & vị trí', 'Chụp ảnh hoặc chọn ảnh có sẵn từ thư viện. Nếu GPS yếu hoặc đã rời hiện trường, bạn có thể nhập rõ địa chỉ và mốc nhận biết.'],
      ['03', 'Gõ hoặc ghi lời nhắn', 'Nhập số để trung tâm gọi lại. Chọn nhanh tình huống, gõ thêm hoặc ghi âm tối đa 2 phút. Có thể nghe lại trước khi gửi. Không cần SMS.'],
      ['04', 'Kiểm tra và gửi', 'Bấm Tiếp tục để xem ảnh, vị trí, số liên hệ và bản ghi. Khi có mạng, Gửi tin báo để nhận mã TB-…; nếu mất mạng, chọn Lưu để gửi khi có mạng.'],
    ].map(([number, title, copy]) => <View key={number} style={s.step}><Text style={s.number}>{number}</Text><View style={s.flex}><Text style={s.stepTitle}>{title}</Text><Text style={s.copy}>{copy}</Text></View></View>)}
    <View style={s.note}><Text style={s.stepTitle}>Mất mạng vẫn giữ được tin</Text><Text style={s.copy}>Chụp ảnh, lấy GPS và dừng ghi âm để lưu trên máy. Chỉ tin đã bấm gửi mới tự tiếp tục gửi khi mở app có mạng. Giữ vị trí đã lấy tại hiện trường, không lấy lại khi đã rời đi. Đóng hẳn app thì việc gửi chờ đến lần mở tiếp theo.</Text></View>
    <View style={s.note}><Text style={s.stepTitle}>Cần nói chuyện ngay?</Text><Text style={s.copy}>Gọi Internet ngay trong app khi có mạng. Khi không có dữ liệu mạng, gọi qua SIM và trả cước theo nhà mạng. Gọi SIM không tự chuyển ảnh, GPS hoặc âm thanh lên web điều phối; hãy nói rõ nơi xảy ra và tình trạng.</Text></View>
    <Pressable accessibilityRole="button" onPress={() => router.navigate('/')} style={s.button}><Text style={s.buttonText}>Bắt đầu báo tin →</Text></Pressable>
  </ScrollView><ReporterNavigation active="guide" /></SafeAreaView>;
}
const s = StyleSheet.create({ page: { flex: 1, backgroundColor: rescueTheme.canvas }, content: { padding: 24, paddingBottom: 32, gap: 19, maxWidth: 560, alignSelf: 'center', width: '100%' }, eyebrow: { color: rescueTheme.muted, fontSize: 12, letterSpacing: 1.3, fontWeight: '700' }, title: { color: rescueTheme.ink, fontSize: 32, fontWeight: '800', lineHeight: 40, letterSpacing: -1 }, copy: { color: rescueTheme.muted, fontSize: 14, lineHeight: 23 }, flex: { flex: 1, gap: 8 }, step: { flexDirection: 'row', gap: 16, borderWidth: 1, borderColor: rescueTheme.border, padding: 20, borderRadius: 16, backgroundColor: rescueTheme.surface }, number: { fontSize: 22, fontWeight: '800', color: rescueTheme.primary, paddingTop: 2 }, stepTitle: { color: rescueTheme.ink, fontSize: 16, lineHeight: 23, fontWeight: '700' }, note: { backgroundColor: rescueTheme.soft, padding: 20, borderRadius: 19, gap: 10 }, button: { backgroundColor: rescueTheme.primary, padding: 18, minHeight: 54, alignItems: 'center', borderRadius: 14 }, buttonText: { color: rescueTheme.surface, fontSize: 15, fontWeight: '700' } });
