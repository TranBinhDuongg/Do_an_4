import { rescueTheme } from '../theme';
import Feather from '@expo/vector-icons/Feather';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
export function ReporterNavigation({ active, onTracking }: { active: 'home' | 'tracking' | 'guide'; onTracking?: () => void }) {
  const items = [
    { key: 'home', label: 'Báo tin', icon: 'home' as const, path: '/' as const },
    { key: 'tracking', label: 'Tin đã gửi', icon: 'inbox' as const, path: '/tin-da-gui' as const },
    { key: 'guide', label: 'Hướng dẫn', icon: 'help-circle' as const, path: '/huong-dan' as const },
  ];
  return <View style={s.bar}>{items.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: active === item.key }} onPress={() => { if (active !== item.key) { if (item.key === 'tracking') onTracking?.(); router.navigate(item.path); } }} style={({ pressed }) => [s.item, active === item.key && s.activeItem, pressed && { opacity: 0.65 }]}><Feather name={item.icon} size={21} color={active === item.key ? rescueTheme.primary : rescueTheme.muted} /><Text style={[s.label, active === item.key && s.selected]}>{item.label}</Text></Pressable>)}</View>;
}
const s = StyleSheet.create({
  activeItem: { borderTopColor: rescueTheme.primary, backgroundColor: rescueTheme.surface },
  bar: { gap: 8, paddingHorizontal: 16, flexDirection: 'row', borderTopWidth: 1, borderTopColor: rescueTheme.border, backgroundColor: rescueTheme.surface, paddingTop: 0, paddingBottom: 6, width: '100%', maxWidth: 560, alignSelf: 'center' },
  item: { flex: 1, borderTopWidth: 3, borderTopColor: rescueTheme.surface, paddingTop: 10, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 6 },
  label: { fontSize: 12, color: rescueTheme.muted }, selected: { color: rescueTheme.primary, fontWeight: '700' },
});
