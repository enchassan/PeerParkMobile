import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Field } from './parking-ui';
import { space } from '../constants/parking';
import type { HostSpotMapProps, SpotCoordinates } from './host-spot-map';

type Coordinate = keyof SpotCoordinates;

export default function HostSpotMap({ coordinates, onPick }: HostSpotMapProps) {
  const { lat, lng } = coordinates;
  const extent = 0.008;
  const bounds = [lng - extent, lat - extent, lng + extent, lat + extent].join(',');
  const url = `https://www.openstreetmap.org/export/embed.html?bbox=${bounds}&layer=mapnik&marker=${lat},${lng}`;

  return (
    <View style={styles.picker}>
      <iframe title="Parking entrance map" src={url} width="100%" height={200} style={{ display: 'block', border: 0 }} />
      <View style={styles.fields}>
        {(['lat', 'lng'] as const).map((key) => (
          <View key={key} style={styles.field}>
            <CoordinateField
              key={coordinates[key]}
              coordinate={key}
              original={coordinates[key]}
              onChange={(value) => onPick({ ...coordinates, [key]: value })}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

function CoordinateField({ coordinate, original, onChange }: {
  coordinate: Coordinate;
  original: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(original));

  const commit = () => {
    const value = Number(draft);
    const limit = coordinate === 'lat' ? 90 : 180;
    if (draft.trim() && Number.isFinite(value) && Math.abs(value) <= limit) {
      onChange(value);
    } else {
      setDraft(String(original));
    }
  };

  return (
    <Field
      label={coordinate === 'lat' ? 'Latitude' : 'Longitude'}
      value={draft}
      onChangeText={setDraft}
      onBlur={commit}
      onSubmitEditing={commit}
      inputMode="decimal"
    />
  );
}

const styles = StyleSheet.create({
  picker: { gap: space.md },
  fields: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.sm, paddingBottom: space.sm },
  field: { flex: 1 },
});
