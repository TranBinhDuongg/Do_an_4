import Feather from '@expo/vector-icons/Feather';
import { StyleSheet, Text, View } from 'react-native';
import { rescueTheme as t } from '../theme';

export function ReporterPageHeader({ title, description, icon }: { title: string; description: string; icon: React.ComponentProps<typeof Feather>['name'] }) {
  return <View style={s.header}><View style={s.icon} accessible={false}><Feather name={icon} size={26} color={t.primary} /></View><Text accessibilityRole="header" style={s.title}>{title}</Text><Text style={s.copy}>{description}</Text></View>;
}
const s = StyleSheet.create({
  header: { paddingVertical: 16, gap: 14 },
  icon: { width: 56, height: 56, borderRadius: 16, backgroundColor: t.soft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 30, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, color: t.ink },
  copy: { fontSize: 15, lineHeight: 24, color: t.muted },
});
