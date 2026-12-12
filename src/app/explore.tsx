import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Image,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import MapView, { Marker, UrlTile, Polyline, Region } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import axios from 'axios';
import api from '../services/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useParkingFilters } from '../components/parking-filters';
import { IconButton, LoadingPage, ParkingButton, ParkingIcon } from '../components/parking-ui';
import { RoleDock } from '../components/role-dock';
import { brand, floatingShadow, onBrand, radius, route, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';

interface Host {
  _id: string;
  full_name: string;
  phone_number: string;
  email: string;
}

interface ParkingSpot {
  _id: string;
  street_address: string;
  special_instructions?: string;
  hourly_rate: number;
  spot_status: string;
  is_active: boolean;
  host_rating?: number | null;
  host_review_count?: number;
  location: {
    coordinates: [number, number]; // [longitude, latitude]
  };
  host_id?: Host;
  spot_images?: string[];
  availability?: { days: string[]; start_hour: number; end_hour: number };
}

interface RouteMeta {
  distanceKm: number;
  durationMins: number;
}

export default function ExploreScreen() {
  const router = useRouter();
  const colors = useParkingTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { applied, revision } = useParkingFilters();
  const { radius: selectedRadius, maxPrice } = applied;
  const nearbyRequest = useRef(0);
  const scheduleRequest = useRef(0);
  const routeRequest = useRef(0);
  const mapRef = useRef<MapView | null>(null);

  // User's Real Device GPS Location (Never overwritten by search)
  const [userLocation, setUserLocation] = useState<{
    latitude: number;
    longitude: number;
  }>({
    latitude: 31.5204,
    longitude: 74.3587,
  });

  const [mapRegion, setMapRegion] = useState<Region>({
    latitude: 31.5204,
    longitude: 74.3587,
    latitudeDelta: 0.12,
    longitudeDelta: 0.12,
  });

  // UI State
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [spotError, setSpotError] = useState(false);
  const [spots, setSpots] = useState<ParkingSpot[]>([]);
  const [selectedSpot, setSelectedSpot] = useState<ParkingSpot | null>(null);

  // Spot Availability Schedule State
  const [spotAvailability, setSpotAvailability] = useState<{
    isOccupied: boolean;
    badgeText: string;
    nextFreeTime: string | null;
  } | null>(null);
  const [loadingSchedule, setLoadingSchedule] = useState(false);

  // OSRM Routing State (FR-07)
  const [routeCoords, setRouteCoords] = useState<
    { latitude: number; longitude: number }[]
  >([]);
  const [routeMeta, setRouteMeta] = useState<RouteMeta | null>(null);
  const [fetchingRoute, setFetchingRoute] = useState(false);

  // Booking State
  const [arrivalOffsetHours, setArrivalOffsetHours] = useState<number>(0); // 0 = Now, 1 = +1hr, 2 = +2hr, etc.
  const [bookingHours, setBookingHours] = useState<number>(2);
  const [previewAt, setPreviewAt] = useState(Date.now);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Helper to format arrival and departure times
  const getReservationTimes = (now: number) => {
    const startMs =
      now +
      arrivalOffsetHours * 60 * 60 * 1000 +
      (arrivalOffsetHours === 0 ? 10 * 60 * 1000 : 0);
    const start = new Date(startMs);
    const end = new Date(start.getTime() + bookingHours * 60 * 60 * 1000);

    const formatTime = (d: Date) =>
      d.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

    return {
      start,
      end,
      startTimeStr: formatTime(start),
      endTimeStr: formatTime(end),
    };
  };

  // 2. Query Nearby Spots from Backend
  const fetchNearbySpots = useCallback(async (
    lat: number,
    lng: number,
    radius: number,
    priceLimit: number,
  ) => {
    const request = ++nearbyRequest.current;
    try {
      const response = await api.get('/spots/nearby', {
        params: { lat, lng, radius, maxPrice: priceLimit },
      });
      const fetched: ParkingSpot[] = response.data?.spots || [];
      if (request === nearbyRequest.current) {
        setSpots(fetched);
        setSpotError(false);
      }
    } catch (error: any) {
      if (request === nearbyRequest.current) setSpotError(true);
      console.warn('Failed to fetch spots:', error.message);
    }
  }, []);

  // 1. Initialize Location & Spots
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const loc = await Location.getCurrentPositionAsync({});
          const lat = loc.coords.latitude;
          const lng = loc.coords.longitude;

          setUserLocation({ latitude: lat, longitude: lng });

          const newReg = {
            latitude: lat,
            longitude: lng,
            latitudeDelta: 0.08,
            longitudeDelta: 0.08,
          };
          setMapRegion(newReg);
        }
      } catch (err) {
        console.warn('GPS fallback:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (loading) return;
    const request = setTimeout(() => {
      void fetchNearbySpots(userLocation.latitude, userLocation.longitude, selectedRadius, maxPrice);
    }, 0);
    return () => clearTimeout(request);
  }, [revision, loading, selectedRadius, maxPrice, userLocation, fetchNearbySpots]);

  // 3. Fetch Live Spot Availability Schedule
  const loadSpotSchedule = async (spotId: string) => {
    const request = ++scheduleRequest.current;
    setLoadingSchedule(true);
    try {
      const res = await api.get(`/spots/${spotId}/schedule`);
      if (request === scheduleRequest.current) setSpotAvailability(res.data);
    } catch {
      if (request === scheduleRequest.current) setSpotAvailability(null);
    } finally {
      if (request === scheduleRequest.current) setLoadingSchedule(false);
    }
  };

  // 4. OSRM Route Calculation (FR-07)
  const fetchDrivingRoute = async (spot: ParkingSpot) => {
    const request = ++routeRequest.current;
    setFetchingRoute(true);
    try {
      const startLng = userLocation.longitude;
      const startLat = userLocation.latitude;
      const endLng = spot.location.coordinates[0];
      const endLat = spot.location.coordinates[1];

      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson`;

      const response = await axios.get(osrmUrl, { timeout: 6000 });
      if (request !== routeRequest.current) return;
      const route = response.data?.routes?.[0];

      if (route && route.geometry?.coordinates) {
        const points = route.geometry.coordinates.map(
          (pt: [number, number]) => ({
            latitude: pt[1],
            longitude: pt[0],
          }),
        );

        setRouteCoords(points);
        setRouteMeta({
          distanceKm: Math.round((route.distance / 1000) * 10) / 10,
          durationMins: Math.max(1, Math.round(route.duration / 60)),
        });

        mapRef.current?.fitToCoordinates(points, {
          edgePadding: { top: insets.top + 108, right: 42, bottom: Math.min(320, height * 0.42), left: 42 },
          animated: true,
        });
      }
    } catch {
      if (request !== routeRequest.current) return;
      Alert.alert(
        'Routing Notice',
        'Could not fetch live road directions from OSRM.',
      );
    } finally {
      if (request === routeRequest.current) setFetchingRoute(false);
    }
  };

  const clearRoute = () => {
    routeRequest.current += 1;
    setFetchingRoute(false);
    setRouteCoords([]);
    setRouteMeta(null);
  };

  // 5. Address Search via Nominatim
  const handleAddressSearch = async () => {
    if (!searchQuery.trim()) return;

    setSearching(true);
    try {
      const query = `${searchQuery.trim()}, Lahore, Pakistan`;
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        query,
      )}&limit=1`;

      const response = await axios.get(url, {
        headers: { 'User-Agent': 'PeerPark-Mobile/1.0' },
      });

      if (response.data && response.data.length > 0) {
        const targetLat = parseFloat(response.data[0].lat);
        const targetLng = parseFloat(response.data[0].lon);

        const newRegion: Region = {
          latitude: targetLat,
          longitude: targetLng,
          latitudeDelta: 0.05,
          longitudeDelta: 0.05,
        };

        setMapRegion(newRegion);
        mapRef.current?.animateToRegion(newRegion, 1000);
        clearRoute();

        fetchNearbySpots(targetLat, targetLng, selectedRadius, maxPrice);
      } else {
        Alert.alert(
          'Area Not Found',
          'Could not locate that neighborhood in Lahore.',
        );
      }
    } catch {
      Alert.alert('Search Error', 'Unable to reach the geocoding service.');
    } finally {
      setSearching(false);
    }
  };

  // 7. Submit Booking with Selected Arrival Slot
  const handleBookSpot = async () => {
    if (!selectedSpot) return;

    setBookingSubmitting(true);
    try {
      const { start, end, startTimeStr, endTimeStr } = getReservationTimes(Date.now());

      await api.post('/bookings/request', {
        spot_id: selectedSpot._id,
        scheduled_checkin: start.toISOString(),
        scheduled_checkout: end.toISOString(),
      });

      Alert.alert(
        'Booking Requested!',
        `Your slot at ${selectedSpot.street_address} from ${startTimeStr} to ${endTimeStr} (${bookingHours} hrs) has been submitted for host approval.`,
        [
          {
            text: 'View in My Bookings',
            onPress: () => {
              setSelectedSpot(null);
              clearRoute();
              router.push({ pathname: '/bookings', params: { tab: 'pending' } });
            },
          },
          {
            text: 'Stay on Map',
            onPress: () => setSelectedSpot(null),
            style: 'cancel',
          },
        ],
      );
    } catch (error: any) {
      Alert.alert(
        'Slot Unavailable',
        error.response?.data?.message ||
          'Could not place booking request for this timeframe.',
      );
    } finally {
      setBookingSubmitting(false);
    }
  };

  // 8. Sign Out
  const reservation = getReservationTimes(previewAt);

  if (loading) return <LoadingPage label="Finding parking near you" />;

  return (
    <View style={[styles.container, { backgroundColor: colors.ground }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={mapRegion}
        showsUserLocation
        showsMyLocationButton={false}
        onPress={() => setSelectedSpot(null)}
        mapPadding={{ top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right }}
      >
        <UrlTile
          urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maximumZ={19}
          flipY={false}
          zIndex={1}
        />
        {routeCoords.length > 0 && (
          <Polyline coordinates={routeCoords} strokeColor={route} strokeWidth={5} zIndex={10} />
        )}
        {spots.map((spot) => {
          const [lng, lat] = spot.location.coordinates;
          const selected = selectedSpot?._id === spot._id;
          return (
            <Marker
              key={spot._id}
              coordinate={{ latitude: lat, longitude: lng }}
              zIndex={selected ? 999 : 2}
              accessibilityLabel={`${spot.street_address}, Rs. ${spot.hourly_rate} per hour`}
              onPress={(event) => {
                event.stopPropagation();
                setSelectedSpot(spot);
                setPreviewAt(Date.now());
                loadSpotSchedule(spot._id);
                fetchDrivingRoute(spot);
              }}
            >
              <View style={[styles.marker, {
                backgroundColor: selected ? brand : colors.surface,
                borderColor: selected ? onBrand : colors.outline,
              }]}>
                <Text style={[styles.markerText, { color: selected ? onBrand : colors.ink }]}>
                  Rs. {spot.hourly_rate}
                </Text>
              </View>
            </Marker>
          );
        })}
      </MapView>

      <View pointerEvents="box-none" style={[styles.overlay, { paddingTop: insets.top + space.sm }]}>
        <View style={[styles.searchPanel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.searchRow}>
            <ParkingIcon name="search" color={colors.muted} />
            <TextInput
              accessibilityLabel="Search for parking in Lahore"
              style={[styles.searchInput, { color: colors.ink }]}
              placeholder="Search a Lahore neighbourhood"
              placeholderTextColor={colors.muted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleAddressSearch}
              returnKeyType="search"
            />
            {searching ? (
              <ActivityIndicator color={colors.ink} accessibilityLabel="Searching" />
            ) : (
              <TouchableOpacity activeOpacity={0.72} accessibilityRole="button" onPress={handleAddressSearch} style={styles.searchButton}>
                <Text style={[styles.label, { color: colors.ink }]}>Search</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={[styles.resultRow, { borderColor: colors.line }]}>
            {routeMeta && <ParkingIcon name="route" small color={colors.info} />}
            <Text accessibilityLiveRegion="polite" style={[styles.resultText, { color: colors.muted }]}>
              {routeMeta
                ? `${routeMeta.distanceKm} km · About ${routeMeta.durationMins} min`
                : spotError
                  ? 'Parking spaces could not load'
                  : `${spots.length} ${spots.length === 1 ? 'space' : 'spaces'} nearby`}
            </Text>
            {routeMeta && <IconButton icon="close" label="Clear route" onPress={clearRoute} />}
            {!routeMeta && spotError && (
              <TouchableOpacity activeOpacity={0.72} accessibilityRole="button" style={styles.searchButton}
                onPress={() => fetchNearbySpots(mapRegion.latitude, mapRegion.longitude, selectedRadius, maxPrice)}>
                <Text style={[styles.label, { color: colors.ink }]}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View pointerEvents="box-none" style={styles.mapControls}>
          <View style={[styles.locationButton, { backgroundColor: colors.surface }]}>
            <IconButton icon="location" label="Centre on my location" onPress={() => {
              mapRef.current?.animateToRegion({ ...userLocation, latitudeDelta: 0.025, longitudeDelta: 0.025 });
            }} />
          </View>
        </View>

        {selectedSpot && (
          <View style={[styles.detailPanel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.spotHeader}>
              <View style={styles.spotTitle}>
                <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]} numberOfLines={2}>
                  {selectedSpot.street_address}
                </Text>
                <Text style={[type.caption, { color: colors.muted }]} numberOfLines={2}>
                  {selectedSpot.host_id?.full_name || 'Parking host'}
                </Text>
              </View>
              <IconButton icon="close" label="Close parking details" onPress={() => setSelectedSpot(null)} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.details}>
              {!!selectedSpot.spot_images?.length && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoRow}>
                  {selectedSpot.spot_images.map((url, index) => (
                    <Image key={`${url}-${index}`} accessibilityLabel={`Parking space photo ${index + 1}`}
                      source={{ uri: url }} style={styles.photo} resizeMode="cover" />
                  ))}
                </ScrollView>
              )}
              <View style={styles.spaceFacts}>
                <Text style={[styles.label, { color: colors.ink }]}>Rs. {selectedSpot.hourly_rate} / hr</Text>
                <Text style={[type.caption, { color: colors.muted }]}>
                  {selectedSpot.host_rating
                    ? `${selectedSpot.host_rating} / 5 · ${selectedSpot.host_review_count ?? 0} reviews`
                    : 'No host reviews yet'}
                </Text>
              </View>
              {!!selectedSpot.special_instructions && (
                <Text style={[type.label, { color: colors.muted }]}>{selectedSpot.special_instructions}</Text>
              )}
              {loadingSchedule ? (
                <ActivityIndicator style={styles.availability} color={colors.ink} accessibilityLabel="Checking availability" />
              ) : (
                <Text style={[styles.label, {
                  color: !spotAvailability ? colors.muted : spotAvailability.isOccupied ? colors.warning : colors.success,
                }]}>
                  {spotAvailability
                    ? spotAvailability.badgeText.replace(/^[^\p{L}\p{N}]+/u, '')
                    : 'Live availability unavailable'}
                  {spotAvailability?.nextFreeTime ? ` · ${spotAvailability.nextFreeTime}` : ''}
                </Text>
              )}

              <View style={[styles.bookingGroup, { borderColor: colors.line }]}>
                <Text style={[styles.label, { color: colors.ink }]}>Arrival</Text>
                <View accessibilityRole="radiogroup" accessibilityLabel="Arrival time" style={styles.arrivals}>
                  {arrivals.map(({ label, offset }) => {
                    const selected = arrivalOffsetHours === offset;
                    return (
                      <TouchableOpacity activeOpacity={0.72} key={offset} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                        onPress={() => { setArrivalOffsetHours(offset); setPreviewAt(Date.now()); }}
                        style={[styles.arrival, {
                          backgroundColor: selected ? brand : colors.recessed,
                        }]}>
                        <Text style={[styles.caption, { color: selected ? onBrand : colors.ink }]}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <View style={styles.spaceFacts}>
                  <Text style={[styles.label, { color: colors.ink }]}>Duration</Text>
                  <View style={styles.counter}>
                    <DurationButton label="Decrease duration" symbol="−" disabled={bookingHours <= 1}
                      onPress={() => { setBookingHours((current) => Math.max(1, current - 1)); setPreviewAt(Date.now()); }} />
                    <Text style={[styles.label, { color: colors.ink }]}>{bookingHours} hr</Text>
                    <DurationButton label="Increase duration" symbol="+" disabled={bookingHours >= 12}
                      onPress={() => { setBookingHours((current) => Math.min(12, current + 1)); setPreviewAt(Date.now()); }} />
                  </View>
                </View>
                <View style={styles.spaceFacts}>
                  <Text style={[type.caption, { color: colors.muted }]}>
                    {reservation.startTimeStr} to {reservation.endTimeStr}
                  </Text>
                  <Text style={[styles.label, { color: colors.ink }]}>
                    Rs. {selectedSpot.hourly_rate * bookingHours}
                  </Text>
                </View>
              </View>
            </ScrollView>
            <View style={[styles.sheetActions, { borderColor: colors.line }]}>
              <ParkingButton label="Route" secondary onPress={() => fetchDrivingRoute(selectedSpot)} busy={fetchingRoute} />
              <View style={styles.primaryAction}>
                <ParkingButton label="Request booking" onPress={handleBookSpot} busy={bookingSubmitting} />
              </View>
            </View>
          </View>
        )}
        <RoleDock role="Driver" current="home" />
      </View>
    </View>
  );
}

const arrivals = [
  { label: 'Now', offset: 0 },
  { label: 'In 1 hr', offset: 1 },
  { label: 'In 2 hrs', offset: 2 },
  { label: 'In 4 hrs', offset: 4 },
];

function DurationButton({ label, symbol, onPress, disabled }: {
  label: string; symbol: string; onPress: () => void; disabled: boolean;
}) {
  const colors = useParkingTheme();
  return (
    <TouchableOpacity activeOpacity={0.72} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress}
      style={[styles.step, {
        backgroundColor: colors.recessed, opacity: disabled ? 0.48 : 1,
      }]}>
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>{symbol}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill },
  searchPanel: {
    ...floatingShadow, marginHorizontal: space.lg, paddingHorizontal: space.md,
    borderRadius: radius.panel, borderWidth: size.line, maxWidth: 480,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  searchInput: { ...type.label, flex: 1, minHeight: size.touch },
  searchButton: { minHeight: size.touch, justifyContent: 'center', paddingHorizontal: space.xs },
  resultRow: {
    minHeight: 36, borderTopWidth: size.line, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingVertical: space.xxs,
  },
  resultText: { ...type.caption, flex: 1 },
  label: { ...type.label, fontWeight: '700' },
  caption: { ...type.caption, fontWeight: '600' },
  marker: { borderWidth: 1, borderRadius: radius.small, paddingHorizontal: space.sm, paddingVertical: space.xs },
  markerText: { ...type.caption, fontWeight: '800' },
  mapControls: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', padding: space.md },
  locationButton: { ...floatingShadow, borderRadius: radius.round },
  detailPanel: {
    maxHeight: '52%', maxWidth: 560, width: '94%', alignSelf: 'center',
    borderRadius: radius.sheet, borderWidth: size.line, ...floatingShadow,
  },
  spotHeader: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingTop: space.md, paddingHorizontal: space.lg, paddingBottom: space.sm,
  },
  spotTitle: { flex: 1, gap: space.xxs },
  sectionTitle: { fontSize: 18, lineHeight: 23, fontWeight: '700' },
  details: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
  photoRow: { gap: space.sm },
  photo: { width: 144, height: 84, borderRadius: radius.control },
  availability: { alignSelf: 'flex-start' },
  bookingGroup: { borderTopWidth: size.line, paddingTop: space.md, gap: space.md },
  spaceFacts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  arrivals: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  arrival: {
    flexGrow: 1, minHeight: size.touch, paddingHorizontal: space.sm,
    justifyContent: 'center', alignItems: 'center', borderRadius: radius.control,
  },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  step: { height: size.touch, width: size.touch, borderRadius: radius.control, justifyContent: 'center', alignItems: 'center' },
  sheetActions: { flexDirection: 'row', gap: space.sm, padding: space.md, borderTopWidth: size.line },
  primaryAction: { flex: 1 },
});
