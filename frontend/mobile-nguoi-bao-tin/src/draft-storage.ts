import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { readDraft, serializableDraft } from './report-composer';
import type { ComposerDraft } from './report-composer';

const directory = () => new Directory(Paths.document, 'reporter-draft');
export async function retainPhoto(uri: string) {
  const folder = directory(); folder.create({ idempotent: true, intermediates: true });
  const target = new File(folder, `${randomUUID()}.jpg`);
  await new File(uri).copy(target);
  return target.uri;
}
export async function retainAudio(uri: string, mime: string) {
  const folder = directory(); folder.create({ idempotent: true, intermediates: true });
  const target = new File(folder, `${randomUUID()}.${mime === 'audio/mp4' ? 'm4a' : mime === 'audio/ogg' ? 'ogg' : 'webm'}`);
  await new File(uri).copy(target);
  return target.uri;
}
export async function loadDraft(): Promise<ComposerDraft | undefined> {
  const file = new File(directory(), 'draft.json');
  if (!file.exists) return;
  const draft = readDraft(JSON.parse(await file.text()));
  if (draft.photo && !new File(draft.photo).exists) throw new Error('Không tìm thấy ảnh của bản nháp.');
  if (draft.audio && !new File(draft.audio.uri).exists) throw new Error('Không tìm thấy bản ghi của bản nháp.');
  return draft;
}
export async function saveDraft(value: ComposerDraft) {
  const folder = directory(); folder.create({ idempotent: true, intermediates: true });
  const temporary = new File(folder, 'draft.next.json');
  temporary.create({ overwrite: true });
  await temporary.write(JSON.stringify(serializableDraft(value)));
  await temporary.move(new File(folder, 'draft.json'), { overwrite: true });
}
export async function clearDraft() {
  const folder = directory();
  if (folder.exists) folder.delete();
}
