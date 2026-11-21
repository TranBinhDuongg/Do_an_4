import { rescueTheme } from '../theme';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { canonicalPhone } from '../reports';
import { requestOtp, verifyOtp } from '../phone-otp';
import type { OtpChallenge, PhoneGrant } from '../phone-otp';

export function PhoneVerification({ phone, grant, onVerified, disabled }: { phone: string; grant?: PhoneGrant; onVerified: (value: PhoneGrant | undefined) => void; disabled: boolean }) {
  const [challenge, setChallenge] = useState<OtpChallenge>();
  const [code, setCode] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const alive = useRef(true);
  const locked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!challenge && !grant) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [challenge, grant]);
  async function request() {
    if (locked.current || disabled) return;
    locked.current = true;
    setWorking(true); setError('');
    try { const result = await requestOtp(phone); if (!alive.current) return; setChallenge(result); setCode(''); setNow(Date.now()); onVerified(undefined); }
    catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : 'Chưa nhận được OTP.'); }
    finally { locked.current = false; if (alive.current) setWorking(false); }
  }
  async function verify() {
    if (!challenge || locked.current || disabled) return;
    locked.current = true;
    setWorking(true); setError('');
    try {
      const result = await verifyOtp(challenge.challengeId, code);
      if (!alive.current) return;
      if (result.phone !== canonicalPhone(phone)) throw new Error('Số điện thoại đã thay đổi. Hãy nhận mã mới.');
      onVerified(result); setChallenge(undefined); setCode(''); setNow(Date.now());
    } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : 'Mã OTP chưa hợp lệ.'); }
    finally { locked.current = false; if (alive.current) setWorking(false); }
  }
  const valid = grant && grant.phone === canonicalPhone(phone) && grant.expiresAt > now;
  const cooldown = challenge ? Math.max(0, Math.ceil((challenge.resendAt - now) / 1000)) : 0;
  return <View style={s.panel}>
    {valid ? <><Text style={s.title}>{grant.method === 'mock' ? 'Đã kiểm tra OTP mô phỏng' : 'Số điện thoại đã xác thực SMS'}</Text><Text style={s.copy}>{grant.method === 'mock' ? 'Chỉ dùng thử luồng. Không chứng minh bạn sử dụng số điện thoại này và không gửi SMS thật.' : 'Có thể dùng phiên xác thực này trong 30 phút. Đổi số phải xác thực lại.'}</Text></> : <>
      <Text style={s.title}>Xác thực số điện thoại</Text>
      <Text style={s.copy}>Không cần tài khoản. Xác nhận số liên hệ để gửi và theo dõi tin báo. Dùng số Việt Nam 10 chữ số hoặc dạng +84…</Text>
      {challenge?.mode === 'mock' && <View style={s.demo}><Text style={s.title}>CHẾ ĐỘ THỬ NGHIỆM — KHÔNG GỬI SMS</Text><Text selectable style={s.code}>Mã thử: {challenge.demoCode}</Text><Text style={s.copy}>Nhập mã này bên dưới để thử. Đây không phải xác thực chủ số.</Text></View>}
      {challenge && <>
        <Text style={s.copy}>{challenge.expiresAt > now ? `Mã có hiệu lực ${Math.ceil((challenge.expiresAt - now) / 60000)} phút nữa.` : 'Mã đã hết hạn. Hãy nhận mã mới.'}</Text>
        <TextInput accessibilityLabel="Mã OTP 6 chữ số" placeholder="Nhập 6 chữ số" keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} value={code} onChangeText={value => setCode(value.replace(/[^0-9]/g, ''))} editable={!working && !disabled} style={s.input} />
        <Pressable accessibilityRole="button" disabled={working || disabled || code.length !== 6 || challenge.expiresAt <= now} onPress={verify} style={({ pressed }) => [s.button, (pressed || working || disabled || code.length !== 6 || challenge.expiresAt <= now) && s.dim]}><Text style={s.buttonText}>Xác nhận OTP</Text></Pressable>
      </>}
      <Pressable accessibilityRole="button" disabled={working || disabled || cooldown > 0} onPress={request} style={({ pressed }) => [s.outline, (pressed || working || disabled || cooldown > 0) && s.dim]}><Text style={s.title}>{cooldown > 0 ? `Nhận mã mới sau ${cooldown}s` : challenge ? 'Nhận mã mới' : 'Nhận mã OTP'}</Text></Pressable>
    </>}
    {working && <ActivityIndicator color={rescueTheme.ink} accessibilityLabel="Đang xử lý OTP" />}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </View>;
}
const s = StyleSheet.create({
  panel: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: rescueTheme.border, gap: 12, backgroundColor: rescueTheme.soft },
  title: { color: rescueTheme.ink, fontSize: 13, fontWeight: '700', lineHeight: 20 }, copy: { color: rescueTheme.muted, fontSize: 12, lineHeight: 19 },
  demo: { padding: 12, backgroundColor: rescueTheme.warning, borderRadius: 10, gap: 8 }, code: { color: rescueTheme.ink, fontSize: 24, fontWeight: '700', letterSpacing: 2 },
  input: { padding: 14, minHeight: 52, borderWidth: 1, borderColor: rescueTheme.border, backgroundColor: rescueTheme.surface, color: rescueTheme.ink, borderRadius: 12, fontSize: 20, letterSpacing: 5 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 12, backgroundColor: rescueTheme.ink, borderRadius: 12 }, buttonText: { color: rescueTheme.surface, fontWeight: '700', fontSize: 14 },
  outline: { minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: rescueTheme.border, borderRadius: 12, backgroundColor: rescueTheme.surface }, dim: { opacity: 0.5 }, error: { color: rescueTheme.error, fontSize: 13, lineHeight: 20 },
});
