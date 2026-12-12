import { useRouter } from 'expo-router';
import { TouchableOpacity, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { brand, floatingShadow, onBrand, radius, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';
import { useParkingFilters } from './parking-filters';
import { ParkingIcon } from './parking-ui';

type Item = 'home' | 'bookings' | 'filters' | 'add' | 'profile';

const driverItems = ['home', 'bookings', 'filters', 'profile'] as const;
const hostItems = ['home', 'add', 'profile'] as const;
const labels: Record<Item, string> = {
  home: 'Home', bookings: 'My bookings', filters: 'Filters', add: 'Add new', profile: 'Profile',
};

export function RoleDock({ role, current, onAdd }: {
  role: 'Driver' | 'Host';
  current: 'home' | 'bookings' | 'profile';
  onAdd?: () => void;
}) {
  const router = useRouter();
  const colors = useParkingTheme();
  const insets = useSafeAreaInsets();
  const filters = useParkingFilters();
  const host = role === 'Host';
  const items = host ? hostItems : driverItems;

  function activate(item: Item) {
    switch (item) {
      case 'filters': return filters.open();
      case 'add':
        if (onAdd) return onAdd();
        return router.dismissTo({ pathname: '/host', params: { add: '1' } });
      case 'home': return router.dismissTo(host ? '/host' : '/explore');
      case 'bookings': return router.navigate('/bookings');
      case 'profile': return router.navigate('/profile');
    }
  }

  return (
    <View pointerEvents="box-none" style={[styles.inset, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
      <View style={[styles.dock, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {items.map((item) => {
          const selected = item === current;
          const action = item === 'filters' || item === 'add';
          return (
            <TouchableOpacity activeOpacity={0.72}
              key={item}
              accessibilityRole={action ? 'button' : 'tab'}
              accessibilityLabel={labels[item]}
              accessibilityState={action ? undefined : { selected }}
              onPress={() => { if (!selected) activate(item); }}
              style={styles.item}
            >
              <View style={[styles.disk, { backgroundColor: selected ? brand : colors.recessed }]}>
                <ParkingIcon name={item} color={selected ? onBrand : colors.ink} small />
              </View>
              <Text style={[styles.label, { color: colors.ink, fontWeight: selected ? '700' : '500' }]}>
                {labels[item]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inset: { paddingTop: space.sm, paddingHorizontal: space.md, alignItems: 'center' },
  dock: {
    ...floatingShadow, flexDirection: 'row', padding: space.xs, borderRadius: radius.sheet,
    borderWidth: size.line, gap: space.xs, maxWidth: 336, width: '100%',
  },
  item: {
    flex: 1, alignItems: 'center', gap: space.xxs,
    minHeight: size.touch, paddingVertical: space.xxs,
  },
  disk: { width: 40, height: 40, borderRadius: radius.round, alignItems: 'center', justifyContent: 'center' },
  label: { ...type.caption, textAlign: 'center' },
});
