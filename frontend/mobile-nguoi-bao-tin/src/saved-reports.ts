import { Directory, File, Paths } from 'expo-file-system';
const folder = () => new Directory(Paths.document, 'reporter-history');
export async function loadSavedKeys(): Promise<string[]> {
  const file = new File(folder(), 'keys.json');
  if (!file.exists) return [];
  const data = JSON.parse(await file.text());
  if (!Array.isArray(data) || data.some(key => typeof key !== 'string')) throw new Error('Không đọc được mã tra cứu trên máy.');
  return data.slice(-100);
}
export async function rememberReport(key: string) {
  const keys = await loadSavedKeys();
  if (keys.includes(key)) return;
  const directory = folder(); directory.create({ idempotent: true, intermediates: true });
  const temporary = new File(directory, 'keys.next.json');
  temporary.create({ overwrite: true });
  await temporary.write(JSON.stringify([...keys, key].slice(-100)));
  await temporary.move(new File(directory, 'keys.json'), { overwrite: true });
}
