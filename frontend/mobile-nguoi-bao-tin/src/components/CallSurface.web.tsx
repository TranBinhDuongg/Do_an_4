import { useEffect, useRef } from 'react';
export default function CallSurface({ uri, phone, onState, onError }: { uri: string; phone: string; onState: (active: boolean) => void; onError: (message: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== new URL(uri).origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === 'voice-state') onState(event.data.active === true);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [uri, onState]);
  return <iframe ref={frame} src={uri} title="Gọi trực tiếp trung tâm cứu hộ" allow="microphone; autoplay" referrerPolicy="no-referrer"
    onLoad={() => frame.current?.contentWindow?.postMessage({ type: 'reporter-prefill', phone }, new URL(uri).origin)}
    onError={() => onError('Chưa tải được cuộc gọi. Kiểm tra kết nối mạng.')}
    style={{ width: '100%', height: '100%', flex: 1, border: 0, minHeight: 450, backgroundColor: '#FAF8F2' }} />;
}
