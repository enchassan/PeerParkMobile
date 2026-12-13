import { Easing, Platform, StyleSheet, type ViewStyle } from 'react-native';
import palette from './parking-palette.json';

export const { brand, onBrand, scrim, route } = palette;
export const parkingColors = { light: palette.light, dark: palette.dark };
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, page: 20, xl: 24, section: 32 };
export const radius = { small: 8, control: 12, panel: 16, sheet: 28, round: 999 };
export const size = { line: StyleSheet.hairlineWidth, touch: 48, icon: 22, smallIcon: 18 };
export const type = {
  caption: { fontSize: 12, lineHeight: 17 },
  label: { fontSize: 14, lineHeight: 20 },
  body: { fontSize: 16, lineHeight: 23 },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.65 },
};
export const motion = { press: 120, easeOut: Easing.bezier(0.23, 1, 0.32, 1) };
export const floatingShadow = {
  shadowColor: '#171815',
  shadowOffset: { width: 0, height: 3 },
  shadowOpacity: 0.12,
  shadowRadius: 9,
  elevation: 4,
};

export const activeDiscShadow = Platform.select<ViewStyle>({
  android: { elevation: 3, shadowColor: onBrand },
  web: { boxShadow: '0 2px 4px rgba(23, 24, 21, 0.22)' },
  default: {
    shadowColor: onBrand,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 2,
    shadowOpacity: 0.22,
  },
});
