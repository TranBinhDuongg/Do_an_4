import { WebView } from 'react-native-webview';
export default function CallSurface({ uri, phone, onState, onError }: { uri: string; phone: string; onState: (active: boolean) => void; onError: (message: string) => void }) {
  const origin = new URL(uri).origin;
  return <WebView source={{ uri }} style={{ flex: 1, backgroundColor: '#FAF8F2' }}
    originWhitelist={[origin]} onShouldStartLoadWithRequest={request => { try { return new URL(request.url).origin === origin; } catch { return false; } }}
    allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
    javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows={false} mixedContentMode="never"
    injectedJavaScript={`document.querySelector('input[name="phone"]').value = ${JSON.stringify(phone)}; true;`}
    onMessage={event => { try { const data = JSON.parse(event.nativeEvent.data); if (data.type === 'voice-state') onState(data.active === true); } catch { /* Ignore unrelated page messages. */ } }}
    onError={() => onError('Chưa tải được cuộc gọi. Kiểm tra mạng hoặc gọi qua SIM.')}
    onHttpError={() => onError('Máy chủ gọi chưa sẵn sàng. Hãy thử lại hoặc gọi qua SIM.')}
    onContentProcessDidTerminate={() => { onState(false); onError('Màn hình gọi đã bị hệ điều hành đóng. Hãy gọi lại.'); }} />;
}
