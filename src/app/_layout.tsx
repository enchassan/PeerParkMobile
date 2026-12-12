import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ParkingFilterProvider } from '../components/parking-filters';
import { useColorScheme } from '../hooks/use-color-scheme';
import { useParkingTheme } from '../hooks/use-parking-theme';
import '../global.css';

export default function RootLayout() {
  const colors = useParkingTheme();
  const dark = useColorScheme() === 'dark';

  return (
    <ParkingFilterProvider>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground } }} />
    </ParkingFilterProvider>
  );
}
