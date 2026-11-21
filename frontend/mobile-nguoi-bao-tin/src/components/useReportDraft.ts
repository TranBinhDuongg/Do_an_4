import { useCallback, useEffect, useRef, useState } from 'react';
import { clearDraft, loadDraft, saveDraft } from '../draft-persistence';
import { emptyDraft } from '../report-composer';
import type { ComposerDraft } from '../report-composer';

export function useReportDraft(initialPhone: string) {
  const [draft, setDraft] = useState(() => emptyDraft(initialPhone));
  const current = useRef(draft);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reload = useCallback(() => loadDraft().then(saved => {
      if (!alive.current) return;
      if (saved) { current.current = saved; setDraft(saved); }
      setReady(true); setLoadError('');
    }, () => { if (alive.current) setLoadError('Chưa khôi phục được bản nháp. Thử lại để tránh mất tin đang chờ.'); }), []);
  useEffect(() => {
    alive.current = true; void reload();
    return () => {
      alive.current = false;
      if (timer.current) { clearTimeout(timer.current); void saveDraft(current.current).catch(() => {}); }
    };
  }, [reload]);
  const persist = useCallback(async (snapshot: ComposerDraft) => {
    try {
      await saveDraft(snapshot);
      if (alive.current && current.current === snapshot) { setSaveError(''); setSaving(false); }
    } catch {
      if (alive.current && current.current === snapshot) { setSaveError('Chưa lưu được bản nháp trên máy. Thử lưu lại trước khi thoát.'); setSaving(false); }
      throw new Error('Không lưu được bản nháp. Hãy kiểm tra dung lượng trống rồi thử lại.');
    }
  }, []);
  function change(patch: Partial<ComposerDraft>) {
    const snapshot = { ...current.current, ...patch, updatedAt: Date.now() };
    current.current = snapshot; setDraft(snapshot); setSaving(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = undefined; void persist(snapshot).catch(() => {}); }, 350);
    return snapshot;
  }
  async function flush(patch: Partial<ComposerDraft> = {}) {
    const snapshot = change(patch);
    clearTimeout(timer.current); timer.current = undefined;
    await persist(snapshot); return snapshot;
  }
  async function reset() {
    if (timer.current) clearTimeout(timer.current); timer.current = undefined;
    await clearDraft();
    const next = emptyDraft(current.current.phone);
    current.current = next; setDraft(next); setReady(true); setLoadError(''); setSaveError(''); setSaving(false);
  }
  return { draft, current, ready, loadError, saveError, saving, change, flush, reset, reload };
}
