import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ReportSession } from '../components/ReportSession';
export default function Layout() {
  return <SafeAreaProvider><ReportSession><Stack screenOptions={{ headerShown: false }} /></ReportSession></SafeAreaProvider>;
}
