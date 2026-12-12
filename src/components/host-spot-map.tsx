import { useImperativeHandle, useRef, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, UrlTile, type Region } from 'react-native-maps';

export type SpotCoordinates = { lat: number; lng: number };
export type HostSpotMapHandle = Pick<MapView, 'animateToRegion'>;
export type HostSpotMapProps = {
  ref?: Ref<HostSpotMapHandle>;
  coordinates: SpotCoordinates;
  onPick: (coordinates: SpotCoordinates) => void;
};

export default function HostSpotMap({ ref, coordinates, onPick }: HostSpotMapProps) {
  const nativeMap = useRef<MapView>(null);
  useImperativeHandle(ref, () => ({
    animateToRegion: (region: Region, duration?: number) => nativeMap.current?.animateToRegion(region, duration),
  }));
  const { lat: latitude, lng: longitude } = coordinates;

  return (
    <MapView
      ref={nativeMap}
      style={styles.map}
      initialRegion={{ latitude, longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 }}
      onPress={({ nativeEvent }) => onPick({
        lat: nativeEvent.coordinate.latitude, lng: nativeEvent.coordinate.longitude,
      })}
    >
      <UrlTile urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maximumZ={19} flipY={false} />
      <Marker
        accessibilityLabel="Parking entrance"
        coordinate={{ latitude, longitude }}
        draggable
        onDragEnd={({ nativeEvent }) => onPick({
          lat: nativeEvent.coordinate.latitude, lng: nativeEvent.coordinate.longitude,
        })}
      />
    </MapView>
  );
}

const styles = StyleSheet.create({ map: { width: '100%', height: 200 } });
