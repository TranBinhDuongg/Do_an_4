import { rescueTheme } from '../theme';
import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import Feather from '@expo/vector-icons/Feather';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { randomUUID } from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useNetworkState } from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ScrollViewInstance, TextInputInstance } from 'react-native';
import { canonicalPhone, locationIsUsable, normalizePhone, ReportError, submitReport } from '../reports';
import { PhoneVerification } from '../components/PhoneVerification';
import { useReportSession } from '../components/ReportSession';
import { ReporterNavigation } from '../components/ReporterNavigation';
import { useReportDraft } from '../components/useReportDraft';
import { retainPhoto } from '../draft-persistence';
import { animals, composeNote, detailsIssues, hasDraft, hasStrongPosition, hasValidPosition, situations } from '../report-composer';
import type { PhoneGrant } from '../phone-otp';
import { AudioNote, AudioPlayback } from '../components/AudioNote';
import { rememberReport } from '../saved-reports';

const hotline = (process.env.EXPO_PUBLIC_RESCUE_PHONE ?? '').trim();
const ink = rescueTheme.ink;
type IconName = React.ComponentProps<typeof Feather>['name'];
type Busy = 'camera' | 'location' | 'sending' | 'storage' | null;
function Icon({ name, size = 22, color = ink }: { name: IconName; size?: number; color?: string }) {
  return <Feather name={name} size={size} color={color} />;
}
function Button({ title, onPress, secondary, disabled, icon }: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean; icon?: IconName }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, secondary && s.secondary, (pressed || disabled) && s.dim]}>{icon && <Icon name={icon} size={19} color={secondary ? ink : rescueTheme.surface} />}<Text style={[s.buttonText, secondary && s.secondaryText]}>{title}</Text></Pressable>;
}
export default function ReporterScreen() {
  const session = useReportSession();
  const store = useReportDraft(session.phone);
  const currentDraft = store.current;
  const draftReady = store.ready;
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const [recording, setRecording] = useState(false);
  const { draft } = store;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'details' | 'confirm'>('details');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState('');
  const [showIssues, setShowIssues] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [phoneGrant, setPhoneGrant] = useState<PhoneGrant | undefined>(session.grant);
  const [now, setNow] = useState(Date.now);
  const workLock = useRef(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const phoneInput = useRef<TextInputInstance>(null);
  const locationInput = useRef<TextInputInstance>(null);
  const offsets = useRef<Record<string, number>>({});
  const review = step === 'confirm' || !!draft.pending;
  const issues = detailsIssues(draft, now);
  const strongGps = hasStrongPosition(draft.position, now);
  const weakGps = hasValidPosition(draft.position, now) && !strongGps;
  const verified = !!phoneGrant && phoneGrant.phone === canonicalPhone(draft.phone) && phoneGrant.expiresAt > now;
  const noteLength = composeNote(draft).length;
  const existing = hasDraft(draft);
  const blocked = !!busy || recording;
  const legacyPending = !!draft.pending && !draft.pending.intake;
  const retryAt = useRef(0);
  const sendRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    const retry = () => {
      if (draftReady && !offline && currentDraft.current.pending?.intake && Date.now() >= retryAt.current && !workLock.current) void sendRef.current();
    };
    retry();
    const timer = setInterval(retry, 15000);
    return () => clearInterval(timer);
  }, [offline, draftReady, currentDraft]);
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [open]);
  useEffect(() => {
    if (!phoneGrant) return;
    const timer = setTimeout(() => setPhoneGrant(undefined), Math.max(0, phoneGrant.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [phoneGrant]);
  function shareTrackingSession() {
    if (draft.phone) { session.setPhone(draft.phone); session.setGrant(verified ? phoneGrant : undefined); }
  }
  function track() { shareTrackingSession(); setOpen(false); router.navigate('/tin-da-gui'); }
  async function call() {
    if (!/^\+?[0-9]{3,15}$/.test(hotline)) { Alert.alert('Chưa có số trực cứu hộ', 'Số liên hệ của trung tâm chưa được cấu hình.'); return; }
    try { await Linking.openURL('tel:' + hotline); } catch { Alert.alert('Không mở được cuộc gọi', 'Bạn có thể gọi trực tiếp số ' + hotline + '.'); }
  }
  async function internetCall() {
    if (offline) { setError('Gọi Internet cần kết nối mạng. Bạn có thể gọi qua SIM hoặc lưu tin trên máy.'); return; }
    shareTrackingSession(); router.navigate('/goi-ho-tro');
  }
  async function begin() {
    if (!store.ready || workLock.current) return;
    workLock.current = true; setBusy('storage');
    try {
      if (draft.receipt) await store.reset();
      setNow(Date.now()); setError(''); setShowIssues(false); setConfirmDiscard(false); setStep(draft.pending ? 'confirm' : 'details'); setOpen(true);
    } catch { setError('Chưa tạo được bản nháp mới. Hãy thử lại.'); }
    finally { workLock.current = false; setBusy(null); }
  }
  function close() {
    if (blocked) return;
    if (review && !draft.pending && !draft.receipt) { setStep('details'); setError(''); }
    else setOpen(false);
  }
  async function discard() {
    if (workLock.current) return;
    workLock.current = true; setBusy('storage');
    try { await store.reset(); setError(''); setConfirmDiscard(false); setShowIssues(false); setStep('details'); }
    catch { setError('Chưa xóa được bản nháp. Hãy thử lại.'); }
    finally { workLock.current = false; setBusy(null); }
  }
  async function findLocation() {
    setBusy('location');
    let subscription: Location.LocationSubscription | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    let bestWeak: Location.LocationObject | undefined;
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('Chưa có quyền vị trí. Bạn có thể bật quyền GPS hoặc nhập rõ địa chỉ / mốc nhận biết bên dưới.');
      if (!await Location.hasServicesEnabledAsync()) throw new Error('GPS đang tắt. Bật vị trí hoặc nhập rõ địa chỉ / mốc nhận biết bên dưới.');
      const position = await new Promise<Location.LocationObject>((resolve, reject) => {
        timer = setTimeout(() => {
          if (bestWeak) resolve(bestWeak);
          else reject(new Error('Chưa lấy được GPS. Hãy nhập rõ địa chỉ / mốc nhận biết bên dưới để tiếp tục gửi tin.'));
        }, 20000);
        Location.watchPositionAsync({ accuracy: Location.Accuracy.High }, value => {
          if (locationIsUsable(value)) resolve(value);
          else if (value.coords.accuracy != null && Number.isFinite(value.coords.accuracy) && value.coords.accuracy >= 0 && (!bestWeak || value.coords.accuracy < (bestWeak.coords.accuracy ?? Infinity))) {
            bestWeak = value;
          }
        }).then(value => { if (finished) value.remove(); else subscription = value; }).catch(reject);
      });
      store.change({ position });
      if (!locationIsUsable(position)) {
        setError(`GPS đang yếu (sai số khoảng ${Math.ceil(position.coords.accuracy || 0)} m). Hãy nhập thêm địa chỉ / mốc nhận biết bên dưới.`);
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Chưa lấy được vị trí. Bạn có thể nhập địa chỉ bên dưới.'); }
    finally { finished = true; if (timer) clearTimeout(timer); subscription?.remove(); }
  }
  async function savePhoto(asset: ImagePicker.ImagePickerAsset, autoLocate: boolean) {
    const image = ImageManipulator.manipulate(asset.uri);
    if (Math.max(asset.width, asset.height) > 1600) image.resize(asset.width >= asset.height ? { width: 1600 } : { height: 1600 });
    const rendered = await image.renderAsync();
    const compressed = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
    const photo = await retainPhoto(compressed.uri);
    // Keep existing valid GPS instead of wiping it when retaking or choosing another photo.
    store.change({ photo });
    if (autoLocate && !hasStrongPosition(store.current.current.position)) await findLocation();
  }
  async function capture() {
    if (workLock.current || draft.pending) return;
    workLock.current = true; setBusy('camera'); setError('');
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) { setError('Chưa có quyền camera. Bạn có thể bật quyền hoặc chọn ảnh từ thư viện.'); return; }
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled) return;
      await savePhoto(result.assets[0], true);
    } catch { setError('Chưa chuẩn bị được ảnh. Kiểm tra camera và dung lượng trống rồi thử lại.'); }
    finally { workLock.current = false; setBusy(null); }
  }
  async function pickFromLibrary() {
    if (workLock.current || draft.pending) return;
    workLock.current = true; setBusy('camera'); setError('');
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) { setError('Chưa có quyền thư viện ảnh. Bật quyền trong cài đặt để chọn ảnh.'); return; }
      }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled) return;
      await savePhoto(result.assets[0], false);
    } catch { setError('Chưa đọc được ảnh từ thư viện. Hãy thử chọn ảnh khác.'); }
    finally { workLock.current = false; setBusy(null); }
  }
  async function locate() {
    if (workLock.current || draft.pending) return;
    workLock.current = true; setError('');
    try { await findLocation(); } finally { workLock.current = false; setBusy(null); }
  }
  async function next() {
    if (workLock.current) return;
    setShowIssues(true); setError('');
    const first = Object.keys(detailsIssues(store.current.current))[0];
    if (first) {
      scroll.current?.scrollTo({ y: Math.max(0, (offsets.current[first] || 0) - 16), animated: true });
      if (first === 'phone') phoneInput.current?.focus();
      else if (first === 'locationText') locationInput.current?.focus();
      return;
    }
    workLock.current = true; setBusy('storage');
    try { await store.flush(); setStep('confirm'); scroll.current?.scrollTo({ y: 0, animated: false }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Chưa lưu được bản nháp.'); }
    finally { workLock.current = false; setBusy(null); }
  }
  async function send() {
    if (workLock.current || recording) return;
    const current = store.current.current;
    if (current.pending && !current.pending.intake && (!phoneGrant || phoneGrant.phone !== canonicalPhone(current.phone) || phoneGrant.expiresAt <= Date.now())) { setPhoneGrant(undefined); setError('Tin cũ cần xác nhận số điện thoại để kiểm tra kết quả.'); return; }
    if (!current.pending && Object.keys(detailsIssues(current)).length) { setStep('details'); setShowIssues(true); setError('Kiểm tra ảnh, vị trí hoặc địa chỉ và số liên hệ trước khi gửi.'); return; }
    const validPos = hasValidPosition(current.position);
    const trimmedLocation = (current.locationText || '').trim();
    const pending = current.pending || {
      requestId: randomUUID(), photo: current.photo!, phone: normalizePhone(current.phone),
      ...(validPos ? { latitude: current.position!.coords.latitude, longitude: current.position!.coords.longitude, accuracy: current.position!.coords.accuracy!, capturedAt: current.position!.timestamp } : {}),
      ...(trimmedLocation ? { locationText: trimmedLocation } : {}),
      note: composeNote(current),
      intake: true, audio: current.audio, audioConsent: !!current.audioConsent,
    };
    workLock.current = true; setBusy('sending'); setError('');
    try {
      // Persist the exact request before dispatch, including its immutable retry key.
      await store.flush({ pending });
      if (pending.intake) await rememberReport(pending.requestId);
      if (offline) { setError('Đã lưu để gửi khi có mạng. Giữ hoặc mở lại app để tiếp tục gửi; trung tâm chưa nhận tin.'); return; }
      retryAt.current = Date.now() + 30000;
      let receipt;
      try { receipt = await submitReport({ ...pending, verificationToken: pending.intake ? undefined : phoneGrant?.token }); }
      catch (failure) {
        if (failure instanceof ReportError && failure.code === 'PHONE_VERIFICATION_REQUIRED') setPhoneGrant(undefined);
        else if (failure instanceof ReportError && !failure.uncertain) { await store.flush({ pending: undefined }); setStep('details'); }
        throw failure;
      }
      // Server success remains success even if the local receipt cannot be saved.
      await store.flush({ pending: undefined, receipt, photo: undefined, audio: undefined, audioConsent: false, position: undefined, locationText: '' }).catch(() => {});
      scroll.current?.scrollTo({ y: 0, animated: false });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Chưa xác nhận được kết quả. Gửi lại đúng tin này.'); }
    finally { workLock.current = false; setBusy(null); }
  }
  useEffect(() => { sendRef.current = send; });
  const savingLabel = store.saving ? 'Đang lưu bản nháp…' : 'Bản nháp được lưu trên máy';
  const busyText = busy === 'camera' ? 'Đang chuẩn bị ảnh…' : busy === 'location' ? 'Đang lấy vị trí. Bạn có thể nhập thông tin bên dưới.' : busy === 'sending' ? 'Đang gửi đến trung tâm…' : 'Đang xử lý bản nháp…';
  return <SafeAreaView style={s.page}><StatusBar style="dark" />
    <ScrollView contentContainerStyle={s.home}>
      <View style={s.header}><View style={s.row}><View style={s.brandIcon}><FontAwesome5 name="paw" size={22} color={rescueTheme.primary} /></View><View><Text style={s.brand}>Trạm cứu hộ</Text><Text style={s.small}>Cùng bạn bảo vệ động vật</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="Hướng dẫn báo tin" onPress={() => router.navigate('/huong-dan')} style={({pressed})=>[s.iconButton,pressed&&s.dim]}><Icon name="help-circle" /></Pressable></View>
      <View style={s.hero}>
        <View style={s.heroTop}><View style={s.heroTag}><Icon name="heart" size={16} color={rescueTheme.surface}/><Text style={s.heroTagText}>Mỗi tin báo đều có ý nghĩa</Text></View></View>
        <Text accessibilityRole="header" style={s.heroTitle}>Thấy con vật{'\n'}cần được giúp đỡ?</Text>
        <Text style={s.heroCopy}>Gửi thông tin hiện trường để trung tâm xác minh và kết nối đội cứu hộ.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={existing && !draft.receipt ? 'Tiếp tục tin báo đang lưu' : 'Bắt đầu báo tin'} accessibilityState={{disabled:!store.ready || blocked}} disabled={!store.ready || blocked} onPress={()=>void begin()} style={({pressed})=>[s.heroAction,(pressed || !store.ready || blocked)&&s.dim]}><Icon name="camera" color={rescueTheme.primary}/><Text style={s.heroActionText}>{existing && !draft.receipt ? 'Tiếp tục tin báo' : 'Báo tin cứu hộ'}</Text><Icon name="arrow-right" color={rescueTheme.primary}/></Pressable>
        <Text style={s.heroFoot}>{draft.pending ? 'Tin đang chờ gửi · Thông tin hiện trường được giữ nguyên' : 'Không cần tài khoản · Có thể lưu khi mất mạng'}</Text>
      </View>
      {offline && <View style={s.notice}><Text style={s.label}>Đang ngoại tuyến</Text><Text style={s.small}>Bạn vẫn có thể chụp ảnh, ghi âm và lấy GPS. Tin chỉ đến trung tâm sau khi có mạng. Cần trao đổi ngay, chọn Gọi qua SIM.</Text></View>}
      {!!store.loadError && <View style={s.errorBox}><Text accessibilityRole="alert" style={s.errorText}>{store.loadError}</Text><Button title="Thử khôi phục lại" secondary onPress={() => void store.reload()} /><Pressable accessibilityRole="button" onPress={() => setConfirmDiscard(true)} style={s.textButton}><Text style={s.dangerLink}>Xóa bản nháp không đọc được</Text></Pressable></View>}
      {!store.ready && !store.loadError && <View style={s.row}><ActivityIndicator color={ink} /><Text style={s.small}>Đang khôi phục tin của bạn…</Text></View>}
      {!!error && !open && <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>}
      {existing && !draft.receipt && <View style={s.row}><Icon name="save" size={15} color={rescueTheme.muted} /><Text style={[s.small, s.flex]}>{store.saveError || savingLabel}</Text><Pressable accessibilityRole="button" onPress={() => setConfirmDiscard(true)} style={s.textButton}><Text style={s.dangerLink}>Xóa</Text></Pressable></View>}
      {draft.receipt && <View style={s.receiptCard}><View style={s.row}><Icon name="check-circle" /><View style={s.flex}><Text style={s.label}>Đã gửi {draft.receipt.code}</Text><Text style={s.small}>Xem tiến độ và phản hồi của trung tâm.</Text></View></View><Button title="Theo dõi tin đã gửi" secondary icon="inbox" onPress={track} /></View>}
      {confirmDiscard && !open && <View style={s.errorBox}><Text style={s.label}>{draft.pending ? 'Tin có thể đã đến trung tâm.' : 'Xóa bản nháp trên máy?'}</Text><Text style={s.small}>{draft.pending ? 'Nên gửi lại cùng tin để kiểm tra kết quả. Xóa bản nháp sẽ mất mã gửi lại; không xóa tin đã lưu tại trung tâm.' : 'Ảnh và nội dung chưa gửi sẽ bị xóa khỏi thiết bị này.'}</Text><Button title="Giữ bản nháp" secondary onPress={() => setConfirmDiscard(false)} /><Button title="Xóa bản nháp" disabled={blocked} onPress={() => void discard()} /></View>}
      <View style={s.sectionHeading}><Text style={s.sectionTitle}>Kết nối với trung tâm</Text><Icon name="headphones" size={19}/></View>
      <View style={s.supportGrid}>
        <Pressable accessibilityRole="button" accessibilityLabel="Gọi qua Internet" onPress={internetCall} style={({pressed})=>[s.supportTile,pressed&&s.dim]}><View style={s.supportIcon}><Icon name="headphones" color={rescueTheme.primary}/></View><Text style={s.supportTitle}>Gọi Internet</Text><Text style={s.small}>Trao đổi ngay trong app</Text><View style={s.supportBottom}><Text style={s.supportMeta}>Cần kết nối mạng</Text><Icon name="arrow-up-right" size={17}/></View></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Gọi số trực cứu hộ" onPress={call} style={({pressed})=>[s.supportTile,pressed&&s.dim]}><View style={[s.supportIcon,s.simIcon]}><Icon name="phone" color={rescueTheme.ink}/></View><Text style={s.supportTitle}>Gọi qua SIM</Text><Text style={s.small}>Không cần Internet</Text><View style={s.supportBottom}><Text style={s.supportMeta}>{hotline || 'Chưa có số trực'}</Text><Icon name="arrow-up-right" size={17}/></View></Pressable>
      </View>
      <Pressable accessibilityRole="button" onPress={track} style={({pressed})=>[s.trackingLink,pressed&&s.dim]}><View style={s.supportIcon}><Icon name="inbox" color={rescueTheme.primary}/></View><View style={s.flex}><Text style={s.label}>Tin của bạn đang ở bước nào?</Text><Text style={s.small}>Xem tiến độ và phản hồi từ trung tâm</Text></View><Icon name="chevron-right" size={18}/></Pressable>
      <View style={s.safety}><Icon name="shield" size={20} color={rescueTheme.ink}/><View style={s.flex}><Text style={s.label}>An toàn của bạn là ưu tiên</Text><Text style={s.small}>Giữ khoảng cách. Không đến gần con vật chỉ để chụp ảnh.</Text><Pressable accessibilityRole="button" onPress={()=>router.navigate('/huong-dan')} style={s.textButton}><Text style={s.link}>Xem hướng dẫn báo tin →</Text></Pressable></View></View>
    </ScrollView>
    <ReporterNavigation active="home" onTracking={shareTrackingSession} />
    <Modal visible={open} animationType="none" onRequestClose={close}><SafeAreaView style={s.page}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.modalHeader}><Pressable accessibilityRole="button" accessibilityLabel={review && !draft.pending && !draft.receipt ? 'Quay lại thông tin hiện trường' : 'Đóng và giữ bản nháp'} disabled={blocked} onPress={close} style={s.iconButton}><Icon name={review && !draft.pending && !draft.receipt ? 'arrow-left' : 'x'} /></Pressable><View style={s.headerCenter}><Text style={s.modalTitle}>{draft.receipt ? 'Đã gửi tin' : review ? 'Xác nhận và gửi' : 'Thông tin hiện trường'}</Text><Text style={s.small}>{draft.receipt ? draft.receipt.code : review ? 'Bước 2 / 2' : 'Bước 1 / 2'}</Text></View><View style={s.iconButtonSpace} /></View>
      {!draft.receipt && <View style={s.progress}><View style={[s.progressStep,!review&&s.progressActive]}><Text style={[s.progressText,!review&&s.progressActiveText]}>1. Hiện trường</Text></View><Icon name="chevron-right" size={16}/><View style={[s.progressStep,review&&s.progressActive]}><Text style={[s.progressText,review&&s.progressActiveText]}>2. Kiểm tra & gửi</Text></View></View>}
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
        {draft.receipt ? <View style={s.success}><View style={s.successIcon}><Icon name="check" size={35} /></View><Text accessibilityRole="header" style={s.formTitle}>Trung tâm đã nhận tin</Text><Text selectable style={s.receiptCode}>{draft.receipt.code}</Text><Text style={s.copy}>Tin sẽ được điều phối viên xác minh trước khi cử đội cứu hộ. Bạn có thể theo dõi kết quả trong Tin đã gửi.</Text>{draft.receipt.phoneVerification === 'mock' && <Text style={s.small}>Tin thử nghiệm · OTP mô phỏng, chưa xác thực SMS thật.</Text>}<Button title="Theo dõi tiến độ" icon="inbox" onPress={track} /><Button title="Về trang báo tin" secondary onPress={() => setOpen(false)} /></View> : review ? <>
          {draft.pending && <View style={s.notice}><Text style={s.label}>Tin đã xếp gửi</Text><Text style={s.small}>App tiếp tục gửi khi có mạng và đang mở. Ảnh, vị trí hiện trường và lời nhắn được giữ nguyên; gửi lại không tạo trùng. Chỉ mã TB mới xác nhận trung tâm đã nhận.</Text></View>}
          <View style={s.summary}>{draft.photo && <Image source={{ uri: draft.photo }} style={s.summaryPhoto} accessibilityLabel="Ảnh sẽ gửi đến trung tâm" />}<View style={s.summaryBody}><Text style={s.label}>{composeNote(draft) || 'Tin báo bằng ảnh hiện trường'}</Text>{!!draft.locationText?.trim() && <View style={s.row}><Icon name="navigation" size={16} /><Text style={[s.small, s.flex]}>{draft.locationText.trim()}</Text></View>}<View style={s.row}><Icon name="map-pin" size={16} /><Text style={[s.small, s.flex]}>{hasValidPosition(draft.position, now) ? `Đã đính kèm GPS · sai số ${Math.ceil(draft.position!.coords.accuracy || 0)} m${weakGps ? ' (GPS yếu)' : ''}` : 'Không có tọa độ GPS · dùng địa chỉ mô tả'}</Text></View><View style={s.row}><Icon name="phone" size={16} /><Text style={s.label}>{normalizePhone(draft.phone)}</Text></View>{!draft.pending && <Pressable accessibilityRole="button" disabled={blocked} onPress={() => setStep('details')} style={s.textButton}><Text style={s.link}>Sửa thông tin</Text></Pressable>}</View></View>
          {draft.audio && <AudioPlayback audio={draft.audio} />}
          {draft.position && <Text style={s.small}>Vị trí ghi lúc {new Date(draft.position.timestamp).toLocaleString('vi-VN')}. {now - draft.position.timestamp > 300000 ? 'Tin gửi muộn vẫn giữ vị trí hiện trường; không cập nhật nếu bạn đã rời đi.' : ''}</Text>}
          {legacyPending && <PhoneVerification key={canonicalPhone(draft.phone)} phone={draft.phone} grant={phoneGrant} onVerified={setPhoneGrant} disabled={blocked} />}
          <Text style={s.small}>Bấm Gửi tin báo để chia sẻ ảnh, vị trí / địa chỉ hiện trường, số liên hệ và bản ghi nếu có. Khi mất mạng, tin sẽ chờ trên máy và gửi khi bạn mở app có mạng.</Text>
        </> : <>
          <Text style={s.copy}>Chụp từ nơi an toàn hoặc chọn ảnh đã chụp sẵn. Nếu GPS yếu, chỉ cần nhập rõ địa chỉ / mốc nhận biết.</Text>
          <View style={s.field} onLayout={event => { offsets.current.photo = event.nativeEvent.layout.y; }}><View style={s.between}><Text style={s.label}>01 · Ảnh hiện trường <Text style={s.required}>*</Text></Text><Text style={s.small}>1 ảnh là đủ</Text></View>
            {draft.photo ? <View style={s.photoBlock}><Image source={{ uri: draft.photo }} style={s.photo} accessibilityLabel="Ảnh hiện trường trong bản nháp" /><View style={s.photoActions}><Pressable accessibilityRole="button" disabled={blocked} onPress={capture} style={s.retake}><Icon name="camera" size={17} /><Text style={s.link}>Chụp lại</Text></Pressable><View style={s.actionDivider} /><Pressable accessibilityRole="button" disabled={blocked} onPress={pickFromLibrary} style={s.retake}><Icon name="image" size={17} /><Text style={s.link}>Chọn ảnh khác</Text></Pressable></View></View> : <><Pressable accessibilityRole="button" disabled={blocked} onPress={capture} style={[s.capture, showIssues && issues.photo && s.invalid]}><Icon name="camera" size={30} color={rescueTheme.primary} /><Text style={s.captureTitle}>Chụp ảnh hiện trường</Text><Text style={s.small}>Tự lấy GPS nếu chưa có vị trí</Text></Pressable><Button title="Chọn ảnh từ thư viện" secondary icon="image" disabled={blocked} onPress={() => void pickFromLibrary()} /></>}
            {showIssues && issues.photo && <Text style={s.fieldError}>{issues.photo}</Text>}
          </View>
          <View style={s.field} onLayout={event => { offsets.current.position = event.nativeEvent.layout.y; offsets.current.locationText = event.nativeEvent.layout.y; }}>
            <View style={s.between}><Text style={s.label}>02 · Vị trí hiện trường <Text style={s.required}>*</Text></Text><Text style={s.small}>{strongGps ? 'Đã có GPS' : 'GPS hoặc địa chỉ'}</Text></View>
            <View style={[s.location, showIssues && issues.position && s.invalid]}><View style={s.row}>{busy === 'location' ? <ActivityIndicator color={ink} /> : <Icon name="map-pin" size={21} />}<View style={s.flex}><Text style={s.label}>{busy === 'location' ? 'Đang lấy vị trí…' : strongGps ? 'Đã có vị trí GPS' : weakGps ? `GPS yếu (sai số ~${Math.ceil(draft.position!.coords.accuracy || 0)} m)` : draft.position ? 'Cần cập nhật GPS hoặc nhập địa chỉ' : 'Chưa có tọa độ GPS'}</Text><Text style={s.small}>{draft.position ? draft.position.coords.latitude.toFixed(5) + ', ' + draft.position.coords.longitude.toFixed(5) + ' · ' + new Date(draft.position.timestamp).toLocaleString('vi-VN') : 'Lấy GPS tại hiện trường hoặc nhập địa chỉ bên dưới'}</Text></View></View><Pressable accessibilityRole="button" disabled={blocked} onPress={locate} style={s.textButton}><Text style={s.link}>{draft.position ? 'Lấy lại khi còn ở hiện trường' : 'Lấy vị trí GPS'}</Text></Pressable></View>
            <View style={s.subField}>
              <Text style={s.label}>Địa chỉ / mốc nhận biết {strongGps ? <Text style={s.small}>(không bắt buộc)</Text> : <Text style={s.required}>*</Text>}</Text>
              <TextInput ref={locationInput} accessibilityLabel="Địa chỉ hoặc mốc nhận biết hiện trường" value={draft.locationText} onChangeText={locationText => store.change({ locationText })} editable={busy !== 'sending'} maxLength={300} placeholder="Ví dụ: Số 12 ngõ 45 Cầu Giấy, cạnh cổng chợ…" placeholderTextColor="#7C8983" style={[s.input, showIssues && (issues.locationText || issues.position) && s.invalid]} />
              <Text style={s.small}>{strongGps ? 'Có thể ghi thêm số nhà, hẻm hoặc điểm mốc giúp đội cứu hộ tìm nhanh hơn.' : 'Bắt buộc khi GPS lỗi, sai số > 200 m hoặc bạn chọn ảnh sau khi rời hiện trường.'}</Text>
            </View>
            {showIssues && (issues.locationText || issues.position) && <Text style={s.fieldError}>{issues.locationText || issues.position}</Text>}
          </View>
          <View style={s.field} onLayout={event => { offsets.current.phone = event.nativeEvent.layout.y; }}><Text style={s.label}>03 · Số điện thoại liên hệ <Text style={s.required}>*</Text></Text><TextInput ref={phoneInput} accessibilityLabel="Số điện thoại liên hệ" value={draft.phone} onChangeText={phone => { if (canonicalPhone(phone) !== canonicalPhone(draft.phone)) setPhoneGrant(undefined); store.change({ phone }); }} editable={busy !== 'sending'} keyboardType="phone-pad" autoComplete="tel" maxLength={24} placeholder="Nhập số để trung tâm gọi lại" placeholderTextColor="#7C8983" style={[s.input, showIssues && issues.phone && s.invalid]} />{showIssues && issues.phone ? <Text style={s.fieldError}>{issues.phone}</Text> : <Text style={s.small}>Trung tâm dùng số này để gọi lại xác minh. Không cần tài khoản hoặc SMS.</Text>}</View>
          <View style={s.field} onLayout={event => { offsets.current.note = event.nativeEvent.layout.y; }}><View style={s.between}><Text style={s.label}>04 · Thông tin bổ sung</Text><Text style={s.small}>Không bắt buộc</Text></View><Text style={s.small}>Chọn nhanh để trung tâm hiểu tình huống.</Text><View style={s.chips}>{animals.map(animal => <Pressable key={animal} accessibilityRole="button" accessibilityState={{ selected: draft.animal === animal }} onPress={() => store.change({ animal: draft.animal === animal ? '' : animal })} style={[s.chip, draft.animal === animal && s.chipSelected]}><Text style={[s.chipText, draft.animal === animal && s.chipTextSelected]}>{animal}</Text></Pressable>)}</View><View style={s.chips}>{situations.map(situation => <Pressable key={situation} accessibilityRole="button" accessibilityState={{ selected: draft.situation === situation }} onPress={() => store.change({ situation: draft.situation === situation ? '' : situation })} style={[s.chip, draft.situation === situation && s.chipSelected]}><Text style={[s.chipText, draft.situation === situation && s.chipTextSelected]}>{situation}</Text></Pressable>)}</View>
            <TextInput accessibilityLabel="Thông tin thêm về hiện trường" value={draft.note} onChangeText={note => store.change({ note })} multiline maxLength={460} placeholder="Ví dụ: 2 con, gần cổng sau, người báo đang đợi…" placeholderTextColor="#7C8983" style={[s.input, s.noteInput]} textAlignVertical="top" /><Text style={s.counter}>{noteLength}/500 ký tự gồm cả lựa chọn nhanh</Text>{showIssues && issues.note && <Text style={s.fieldError}>{issues.note}</Text>}
          </View>
          <AudioNote audio={draft.audio} consent={!!draft.audioConsent} disabled={blocked} onBusy={setRecording} onChange={async audio => { await store.flush({ audio, audioConsent: audio ? draft.audioConsent : false }); }} onConsent={audioConsent => store.change({ audioConsent })} />
          <Text style={s.small}>Ảnh, vị trí (GPS hoặc địa chỉ) và số liên hệ là bắt buộc. Bản ghi thay cho việc gõ mô tả. Tin chưa gửi vẫn được lưu trên máy.</Text>
        </>}
        {!!busy && <View accessibilityLiveRegion="polite" style={s.row}><ActivityIndicator color={ink} /><Text style={[s.small, s.flex]}>{busyText}</Text></View>}
        {!!error && <Text accessibilityRole="alert" style={s.errorText}>{error}</Text>}
        {!!store.saveError && <View style={s.errorBox}><Text accessibilityRole="alert" style={s.errorText}>{store.saveError}</Text><Button title="Thử lưu bản nháp" secondary disabled={blocked} onPress={() => void store.flush().catch(() => {})} /></View>}
      </ScrollView>
      {!draft.receipt && <View style={s.bottomAction}><View style={s.actionInner}><Button title={busy === 'sending' ? 'Đang gửi…' : review ? offline ? 'Lưu để gửi khi có mạng' : draft.pending ? 'Gửi lại ngay' : 'Gửi tin báo' : 'Tiếp tục'} icon={review ? 'send' : 'arrow-right'} disabled={blocked || (review && legacyPending && !verified)} onPress={() => void (review ? send() : next())} /><Text style={s.footer}>{review ? legacyPending && !verified ? 'Xác nhận số điện thoại để kiểm tra tin cũ.' : 'Trung tâm sẽ xác minh sau khi nhận tin.' : store.saveError ? 'Bản nháp chưa được lưu.' : savingLabel}</Text></View></View>}
    </KeyboardAvoidingView></SafeAreaView></Modal>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  hero: { backgroundColor: rescueTheme.primary, padding: 24, borderRadius: 24, gap: 16 }, heroTop: { flexDirection: 'row' }, heroTag: { flexDirection: 'row', alignItems: 'center', gap: 8 }, heroTagText: { color: '#E2EAFF', fontSize: 12, fontWeight: '600' }, heroTitle: { color: rescueTheme.surface, fontSize: 30, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 }, heroCopy: { color: '#E2EAFF', fontSize: 14, lineHeight: 22 }, heroAction: { backgroundColor: rescueTheme.surface, borderRadius: 12, minHeight: 56, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }, heroActionText: { flex: 1, color: '#1D4ED8', fontWeight: '800', fontSize: 16 }, heroFoot: { color: '#E2EAFF', fontSize: 12, lineHeight: 18 }, sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }, supportGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, supportTile: { flex: 1, minWidth: 140, backgroundColor: rescueTheme.surface, borderWidth: 1, borderColor: rescueTheme.border, borderRadius: 18, padding: 16, gap: 10 }, supportIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: rescueTheme.soft, justifyContent: 'center', alignItems: 'center' }, simIcon: { backgroundColor: '#FFF1D8' }, supportTitle: { fontSize: 16, fontWeight: '700', color: rescueTheme.ink }, supportBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingTop: 8 }, supportMeta: { fontSize: 11, lineHeight: 17, color: rescueTheme.muted, flex: 1 }, trackingLink: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: rescueTheme.surface, borderWidth: 1, borderColor: rescueTheme.border, padding: 16, borderRadius: 16 }, progress: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: 14, gap: 10, backgroundColor: rescueTheme.surface }, progressStep: { padding: 10, borderRadius: 8, flexShrink: 1 }, progressActive: { backgroundColor: rescueTheme.soft }, progressText: { color: rescueTheme.muted, fontSize: 13, fontWeight: '600' }, progressActiveText: { color: rescueTheme.primary },
  steps: { flexDirection: 'row', gap: 8, paddingVertical: 8 }, stepItem: { flex: 1, alignItems: 'center', gap: 8 }, stepIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: rescueTheme.soft, alignItems: 'center', justifyContent: 'center' }, stepText: { fontSize: 12, lineHeight: 18, color: rescueTheme.muted, textAlign: 'center', fontWeight: '600' },
  page: { flex: 1, backgroundColor: rescueTheme.canvas }, flex: { flex: 1 }, home: { padding: 20, paddingBottom: 28, gap: 20, maxWidth: 560, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  brandIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: rescueTheme.soft, justifyContent: 'center', alignItems: 'center' }, brand: { fontSize: 19, color: ink, fontWeight: '800', letterSpacing: -0.5 }, iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: rescueTheme.soft }, iconButtonSpace: { width: 44 }, intro: { gap: 12, paddingTop: 20, paddingBottom: 8 }, eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1.1, color: rescueTheme.muted }, title: { fontSize: 36, lineHeight: 44, fontWeight: '800', letterSpacing: -1.1, color: ink }, copy: { fontSize: 14, lineHeight: 23, color: rescueTheme.muted }, small: { fontSize: 12, lineHeight: 19, color: rescueTheme.muted }, label: { fontSize: 14, lineHeight: 21, fontWeight: '700', color: ink },
  primaryCard: { backgroundColor: rescueTheme.primary, borderRadius: 20, padding: 20, minHeight: 116, justifyContent: 'center' }, cameraIcon: { backgroundColor: '#216F73', borderRadius: 16, padding: 12 }, cardTitle: { color: rescueTheme.surface, fontSize: 19, fontWeight: '800', marginBottom: 5 }, cardCopy: { color: '#D9F4F0', fontSize: 12, lineHeight: 19 }, sectionDivider: { paddingTop: 8, marginTop: 0 }, sectionTitle: { fontSize: 16, fontWeight: '700', color: ink }, callRow: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 16, minHeight: 76, backgroundColor: rescueTheme.surface, borderRadius: 16, borderWidth: 1, borderColor: rescueTheme.border }, safety: { flexDirection: 'row', gap: 11, padding: 15, backgroundColor: rescueTheme.soft, borderRadius: 15 }, receiptCard: { padding: 17, gap: 14, backgroundColor: rescueTheme.soft, borderRadius: 18 },
  modalHeader: { padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: rescueTheme.border }, headerCenter: { alignItems: 'center', gap: 2 }, modalTitle: { fontSize: 16, fontWeight: '700', color: ink }, form: { padding: 16, paddingBottom: 24, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }, field: { gap: 12, padding: 18, backgroundColor: rescueTheme.surface, borderRadius: 16, borderWidth: 1, borderColor: rescueTheme.border }, required: { color: rescueTheme.accent }, capture: { minHeight: 148, padding: 20, alignItems: 'center', justifyContent: 'center', gap: 11, borderWidth: 1, borderStyle: 'dashed', borderColor: '#A8BDF0', backgroundColor: rescueTheme.soft, borderRadius: 18 }, captureTitle: { color: rescueTheme.accent, fontSize: 16, fontWeight: '700' },
  photoBlock: { borderRadius: 17, overflow: 'hidden', backgroundColor: rescueTheme.soft }, photo: { height: 175, width: '100%' }, photoActions: { flexDirection: 'row', alignItems: 'center' }, actionDivider: { width: 1, height: 24, backgroundColor: rescueTheme.border }, retake: { flex: 1, flexDirection: 'row', gap: 8, padding: 12, minHeight: 48, justifyContent: 'center', alignItems: 'center' }, subField: { gap: 8 }, location: { borderWidth: 1, borderColor: rescueTheme.border, padding: 15, borderRadius: 16, backgroundColor: rescueTheme.soft, gap: 6 }, input: { minHeight: 54, borderRadius: 14, borderWidth: 1, borderColor: rescueTheme.border, backgroundColor: rescueTheme.surface, padding: 15, fontSize: 16, lineHeight: 23, color: ink }, noteInput: { minHeight: 95, fontSize: 14 }, invalid: { borderColor: rescueTheme.accent }, fieldError: { color: rescueTheme.error, fontSize: 12, lineHeight: 19 }, counter: { fontSize: 12, color: rescueTheme.muted, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 15, borderRadius: 10, borderWidth: 1, borderColor: rescueTheme.border, backgroundColor: rescueTheme.surface, alignItems: 'center', justifyContent: 'center' }, chipSelected: { backgroundColor: rescueTheme.primary, borderColor: rescueTheme.primary }, chipText: { color: rescueTheme.muted, fontSize: 12, fontWeight: '600' }, chipTextSelected: { color: rescueTheme.surface },
  button: { minHeight: 54, borderRadius: 15, padding: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: rescueTheme.accent }, buttonText: { color: rescueTheme.surface, fontSize: 15, fontWeight: '700' }, secondary: { backgroundColor: rescueTheme.surface, borderWidth: 1, borderColor: rescueTheme.border }, secondaryText: { color: ink }, dim: { opacity: 0.5 }, bottomAction: { borderTopWidth: 1, borderTopColor: rescueTheme.border, backgroundColor: rescueTheme.surface }, actionInner: { paddingHorizontal: 22, paddingTop: 13, paddingBottom: 10, gap: 7, width: '100%', maxWidth: 560, alignSelf: 'center' }, footer: { fontSize: 12, lineHeight: 17, color: rescueTheme.muted, textAlign: 'center' },
  textButton: { minHeight: 48, justifyContent: 'center', alignItems: 'flex-start', paddingVertical: 8 }, link: { color: ink, fontSize: 12, fontWeight: '700' }, dangerLink: { color: rescueTheme.error, fontSize: 12, fontWeight: '600' }, summary: { backgroundColor: rescueTheme.surface, borderWidth: 1, borderColor: rescueTheme.border, borderRadius: 18, overflow: 'hidden' }, summaryPhoto: { height: 140, width: '100%' }, summaryBody: { padding: 17, gap: 12 }, notice: { backgroundColor: rescueTheme.warning, borderRadius: 15, padding: 16, gap: 8 }, errorBox: { backgroundColor: rescueTheme.errorSurface, borderRadius: 14, padding: 15, gap: 10 }, errorText: { color: rescueTheme.error, fontSize: 13, lineHeight: 21, paddingVertical: 5 },
  success: { gap: 20, paddingTop: 20 }, successIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: rescueTheme.soft, alignItems: 'center', justifyContent: 'center' }, formTitle: { color: ink, fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 }, receiptCode: { fontSize: 38, color: ink, fontWeight: '800', letterSpacing: -0.8 },
});
