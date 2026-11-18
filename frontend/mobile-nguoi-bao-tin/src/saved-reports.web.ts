const storageKey = 'cuuho-owned-reports';
export async function loadSavedKeys(): Promise<string[]> {
  const data = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (!Array.isArray(data) || data.some(key => typeof key !== 'string')) throw new Error('Không đọc được mã tra cứu trên máy.');
  return data.slice(-100);
}
export async function rememberReport(key: string) {
  const keys = await loadSavedKeys();
  if (!keys.includes(key)) localStorage.setItem(storageKey, JSON.stringify([...keys, key].slice(-100)));
}
