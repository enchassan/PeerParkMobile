import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { TouchableOpacity, StyleSheet, Text, View } from 'react-native';
import { brand, onBrand, radius, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';
import { ParkingButton, Sheet } from './parking-ui';

type FilterValues = { radius: number; maxPrice: number };
type FilterSession = {
  applied: FilterValues;
  revision: number;
  open: () => void;
  reset: () => void;
};

const initialFilters = { radius: 30, maxPrice: 500 };
const FilterContext = createContext<FilterSession | null>(null);
const distances = [5, 10, 20, 30];
const rates = [150, 250, 400, 500, 1000];

export function useParkingFilters() {
  const context = useContext(FilterContext);
  if (!context) throw new Error('Parking filters require ParkingFilterProvider');
  return context;
}

export function ParkingFilterProvider({ children }: { children: ReactNode }) {
  const [applied, setApplied] = useState(initialFilters);
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState(initialFilters);
  const [visible, setVisible] = useState(false);
  const close = () => setVisible(false);

  const open = useCallback(() => {
    setDraft(applied);
    setVisible(true);
  }, [applied]);
  const reset = useCallback(() => {
    setVisible(false);
    setApplied(initialFilters);
    setRevision(0);
  }, []);
  const session = useMemo(() => ({ applied, revision, open, reset }), [applied, revision, open, reset]);

  return (
    <FilterContext.Provider value={session}>
      {children}
      <Sheet title="Parking filters" visible={visible} onClose={close}>
        <Options label="Search radius" values={distances} value={draft.radius}
          format={(value) => `${value} km`}
          onChange={(radius) => setDraft((current) => ({ ...current, radius }))} />
        <Options label="Maximum hourly rate" values={rates} value={draft.maxPrice}
          format={(value) => `Rs. ${value}`}
          onChange={(maxPrice) => setDraft((current) => ({ ...current, maxPrice }))} />
        <ParkingButton label="Apply filters" onPress={() => {
          setApplied(draft);
          setRevision((current) => current + 1);
          close();
        }} />
      </Sheet>
    </FilterContext.Provider>
  );
}

function Options({ label, values, value, format, onChange }: {
  label: string;
  values: number[];
  value: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const colors = useParkingTheme();
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.options}>
        {values.map((option) => {
          const selected = value === option;
          return (
            <TouchableOpacity activeOpacity={0.72}
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onChange(option)}
              style={[styles.option, {
                borderColor: selected ? onBrand : colors.outline,
                backgroundColor: selected ? brand : colors.surface,
              }]}
            >
              <Text style={[styles.label, { color: selected ? onBrand : colors.ink }]}>{format(option)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm, marginBottom: space.xl },
  label: { ...type.label, fontWeight: '600' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  option: {
    minHeight: size.touch, paddingHorizontal: space.md, justifyContent: 'center',
    borderWidth: 1, borderRadius: radius.control,
  },
});
