import { readDraft, serializableDraft } from './report-composer';
import type { ComposerDraft } from './report-composer';

type Entry = { draft: ComposerDraft; image?: Blob; audio?: Blob };
let database: Promise<IDBDatabase> | undefined;
let cachedImage: { uri: string; blob: Blob } | undefined;
let restoredUrl: string | undefined;
let cachedAudio: { uri: string; blob: Blob } | undefined;
let restoredAudio: string | undefined;
function openDatabase() {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('cuuho-reporter-draft', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
  return database;
}
export async function retainPhoto(uri: string) { return uri; }
export async function retainAudio(uri: string, _mime: string) { return uri; }
export async function loadDraft(): Promise<ComposerDraft | undefined> {
  const db = await openDatabase();
  const entry = await new Promise<Entry | undefined>((resolve, reject) => {
    const request = db.transaction('drafts', 'readonly').objectStore('drafts').get('current');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (!entry) return;
  const draft = readDraft(entry.draft);
  if (draft.photo) {
    if (!(entry.image instanceof Blob) || !entry.image.size) throw new Error('Không tìm thấy ảnh của bản nháp.');
    if (restoredUrl) URL.revokeObjectURL(restoredUrl);
    restoredUrl = URL.createObjectURL(entry.image);
    draft.photo = restoredUrl;
    if (draft.pending) draft.pending.photo = restoredUrl;
    cachedImage = { uri: restoredUrl, blob: entry.image };
  }
  if (draft.audio) {
    if (!(entry.audio instanceof Blob) || !entry.audio.size) throw new Error('Không tìm thấy bản ghi của bản nháp.');
    if (restoredAudio) URL.revokeObjectURL(restoredAudio);
    restoredAudio = URL.createObjectURL(entry.audio);
    draft.audio.uri = restoredAudio;
    if (draft.pending?.audio) draft.pending.audio.uri = restoredAudio;
    cachedAudio = { uri: restoredAudio, blob: entry.audio };
  }
  return draft;
}
export async function saveDraft(value: ComposerDraft) {
  const draft = serializableDraft(value);
  let image: Blob | undefined;
  let audio: Blob | undefined;
  if (draft.audio) {
    if (cachedAudio?.uri === draft.audio.uri) audio = cachedAudio.blob;
    else {
      const response = await fetch(draft.audio.uri);
      if (!response.ok) throw new Error('Không đọc được bản ghi để lưu bản nháp.');
      audio = await response.blob(); cachedAudio = { uri: draft.audio.uri, blob: audio };
    }
  }
  if (draft.photo) {
    if (cachedImage?.uri === draft.photo) image = cachedImage.blob;
    else {
      const response = await fetch(draft.photo);
      if (!response.ok) throw new Error('Không đọc được ảnh để lưu bản nháp.');
      image = await response.blob(); cachedImage = { uri: draft.photo, blob: image };
    }
  }
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    // One transaction keeps the photograph and uncertain request together on reload.
    const transaction = db.transaction('drafts', 'readwrite');
    transaction.objectStore('drafts').put({ draft, image, audio }, 'current');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
export async function clearDraft() {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('drafts', 'readwrite');
    transaction.objectStore('drafts').delete('current');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  if (restoredUrl) URL.revokeObjectURL(restoredUrl);
  restoredUrl = undefined; cachedImage = undefined;
  if (restoredAudio) URL.revokeObjectURL(restoredAudio);
  restoredAudio = undefined; cachedAudio = undefined;
}
