import * as storage from './draft-storage';
import { serializableDraft } from './report-composer';
import type { ComposerDraft } from './report-composer';

// Serialize writes across mounts too, so an older autosave cannot replace a sent receipt.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const task = queue.then(work); queue = task.catch(() => {}); return task;
}
export const loadDraft = () => enqueue(() => storage.loadDraft());
export const saveDraft = (draft: ComposerDraft) => { const snapshot = serializableDraft(draft); return enqueue(() => storage.saveDraft(snapshot)); };
export const clearDraft = () => enqueue(() => storage.clearDraft());
export const retainPhoto = (uri: string) => enqueue(() => storage.retainPhoto(uri));
export const retainAudio = (uri: string, mime: string) => enqueue(() => storage.retainAudio(uri, mime));
