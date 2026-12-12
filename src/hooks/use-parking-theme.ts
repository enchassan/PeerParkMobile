import { useColorScheme } from './use-color-scheme';
import { parkingColors } from '../constants/parking';

export function useParkingTheme() {
  return parkingColors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
