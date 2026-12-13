import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  BackHandler,
  Alert,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import MapView, { Marker, UrlTile, Polyline, Region } from 'react-native-maps';
import * as Location from 'expo-location';
import { useNavigation, useRouter } from 'expo-router';
import axios from 'axios';
import api from '../services/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useParkingFilters } from '../components/parking-filters';
import { IconButton, LoadingPage, ParkingButton, ParkingIcon, StatusLabel } from '../components/parking-ui';
import { BookingDuration, BookingEstimate, ParkingSpotPhotos, ParkingSpotSummary, type ParkingSpotSummaryData } from '../components/parking-spot-details';
import { RoleDock } from '../components/role-dock';
import { brand, floatingShadow, onBrand, radius, route, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';

interface Host {
  _id: string;
  full_name: string;
  phone_number: string;
  email: string;
}

interface ParkingSpot extends ParkingSpotSummaryData {
  _id: string;
  special_instructions?: string;
  is_active: boolean;
  location: {
    coordinates: [number, number]; // [longitude, latitude]
  };
  host_id?: Host;
  availability?: { days: string[]; start_hour: number; end_hour: number };
}

interface RouteMeta {
  distanceKm: number;
  durationMins: number;
}

function getReservationTimes(now: number, arrivalOffsetHours: number, bookingHours: number) {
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
}

export default function ExploreScreen() {
  const router = useRouter();
  const navigation = useNavigation();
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
  const [bookingOpen, setBookingOpen] = useState(false);
  const panelHeight = useRef(0);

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

  const closeSpot = () => {
    panelHeight.current = 0;
    setBookingOpen(false);
    setSelectedSpot(null);
  };

  useEffect(() => {
    if (!bookingOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false;
      if (!bookingSubmitting) setBookingOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [bookingOpen, bookingSubmitting, navigation]);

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

        const top = insets.top + size.touch * 2 + space.lg;
        const dock = size.touch + space.xs * 2 + space.sm + Math.max(insets.bottom, space.sm);
        const bottom = Math.min((panelHeight.current || height * 0.42) + dock, height - top - size.touch);
        mapRef.current?.fitToCoordinates(points, {
          edgePadding: {
            top, bottom: Math.max(insets.bottom, bottom),
            left: insets.left + space.xl, right: insets.right + space.xl,
          },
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
  const handleBookSpot = async (now: number) => {
    if (!selectedSpot) return;

    setBookingSubmitting(true);
    try {
      const { start, end, startTimeStr, endTimeStr } = getReservationTimes(now, arrivalOffsetHours, bookingHours);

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
              closeSpot();
              clearRoute();
              router.push({ pathname: '/bookings', params: { tab: 'pending' } });
            },
          },
          {
            text: 'Stay on Map',
            onPress: closeSpot,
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
  const reservation = getReservationTimes(previewAt, arrivalOffsetHours, bookingHours);
  const hasPhotos = selectedSpot?.spot_images?.some(Boolean);

  if (loading) return <LoadingPage label="Finding parking near you" />;

  return (
    <View style={[styles.container, { backgroundColor: colors.ground }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={mapRegion}
        showsUserLocation
        showsMyLocationButton={false}
        onPress={closeSpot}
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
                setBookingOpen(false);
                clearRoute();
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

      <View pointerEvents="box-none" style={[styles.overlay, {
        paddingTop: insets.top + space.sm, paddingLeft: insets.left, paddingRight: insets.right,
      }]}>
        <View style={[styles.searchPanel, { backgroundColor: colors.surface }]}>
          <View style={styles.searchRow}>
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
            <IconButton icon="search" label="Search" onPress={handleAddressSearch} accent busy={searching} />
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
          <View
            onLayout={(event) => { panelHeight.current = event.nativeEvent.layout.height; }}
            style={[
              styles.detailPanel,
              {
                backgroundColor: colors.surface,
                borderColor: colors.line,
                maxHeight: height * (bookingOpen ? 0.58 : 0.48),
              },
            ]}
          >
            {bookingOpen && (
              <View style={styles.bookingHeader}>
                <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]}>
                  Request parking
                </Text>
                <IconButton icon="close" label="Back to parking details" disabled={bookingSubmitting}
                  onPress={() => setBookingOpen(false)} />
              </View>
            )}
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.details}
              style={styles.detailScroll}
              nestedScrollEnabled
            >
              {!bookingOpen && hasPhotos && (
                <View>
                  <ParkingSpotPhotos key={selectedSpot._id} images={selectedSpot.spot_images}
                    height={Math.min(148, height * 0.17)} />
                  <View style={styles.photoAction}>
                    <IconButton icon="close" label="Close parking details" onPress={closeSpot} />
                  </View>
                </View>
              )}
              <ParkingSpotSummary
                spot={selectedSpot}
                compact={bookingOpen}
                action={!bookingOpen && !hasPhotos
                  ? <IconButton icon="close" label="Close parking details" onPress={closeSpot} />
                  : undefined}
              />
              {loadingSchedule ? (
                <Text accessibilityLiveRegion="polite" style={[type.caption, { color: colors.muted }]}>
                  Checking availability…
                </Text>
              ) : (
                <StatusLabel
                  state={!spotAvailability ? 'disabled' : spotAvailability.isOccupied ? 'warning' : 'success'}
                  label={spotAvailability
                    ? [spotAvailability.badgeText.replace(/^[^\p{L}\p{N}]+/u, ''), spotAvailability.nextFreeTime]
                        .filter(Boolean).join(' · ')
                    : 'Live availability unavailable'}
                />
              )}

              {bookingOpen ? (
                <View style={[styles.bookingGroup, { borderColor: colors.line }]}>
                  <Text style={[styles.label, { color: colors.ink }]}>Arrival</Text>
                  <View accessibilityRole="radiogroup" accessibilityLabel="Arrival time" style={styles.arrivals}>
                    {arrivals.map(({ label, offset }) => {
                      const selected = arrivalOffsetHours === offset;
                      return (
                        <TouchableOpacity key={offset} activeOpacity={0.72} accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          onPress={() => { setArrivalOffsetHours(offset); setPreviewAt(Date.now()); }}
                          style={[styles.arrival, { backgroundColor: selected ? brand : colors.recessed }]}>
                          <Text style={[styles.caption, { color: selected ? onBrand : colors.ink }]}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <BookingDuration hours={bookingHours} onChange={(hours) => {
                    setBookingHours(hours);
                    setPreviewAt(Date.now());
                  }} />
                  <BookingEstimate total={selectedSpot.hourly_rate * bookingHours}
                    window={`${reservation.startTimeStr} to ${reservation.endTimeStr}`} />
                </View>
              ) : !!selectedSpot.special_instructions && (
                <View style={[styles.bookingGroup, { borderColor: colors.line }]}>
                  <Text style={[styles.label, { color: colors.ink }]}>Parking instructions</Text>
                  <Text style={[type.label, { color: colors.muted }]}>{selectedSpot.special_instructions}</Text>
                </View>
              )}
            </ScrollView>
            <View style={[styles.sheetActions, { borderColor: colors.line }]}>
              <View style={styles.primaryAction}>
                {bookingOpen ? (
                  <ParkingButton label="Request booking" onPress={() => { void handleBookSpot(Date.now()); }} busy={bookingSubmitting} />
                ) : (
                  <ParkingButton label="Book this spot" onPress={() => {
                    setPreviewAt(Date.now());
                    setBookingOpen(true);
                  }} />
                )}
              </View>
              {!bookingOpen && (
                <IconButton icon="directions" label="Show driving route" busy={fetchingRoute}
                  onPress={() => fetchDrivingRoute(selectedSpot)} />
              )}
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

const styles = StyleSheet.create({
  container: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill },
  searchPanel: {
    marginHorizontal: space.lg, paddingHorizontal: space.sm,
    borderRadius: radius.panel, maxWidth: 480,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  searchInput: { ...type.label, flex: 1, minHeight: size.touch, paddingLeft: space.sm },
  searchButton: { minHeight: size.touch, justifyContent: 'center', paddingHorizontal: space.xs },
  resultRow: {
    minHeight: 36, borderTopWidth: size.line, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingVertical: space.xxs, paddingHorizontal: space.sm,
  },
  resultText: { ...type.caption, flex: 1 },
  label: { ...type.label, fontWeight: '700' },
  caption: { ...type.caption, fontWeight: '600' },
  marker: { borderWidth: 1, borderRadius: radius.small, paddingHorizontal: space.sm, paddingVertical: space.xs },
  markerText: { ...type.caption, fontWeight: '800' },
  mapControls: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', padding: space.md },
  locationButton: { ...floatingShadow, borderRadius: radius.round },
  detailPanel: {
    maxWidth: 560, width: '94%', alignSelf: 'center',
    borderRadius: radius.sheet, borderWidth: size.line, ...floatingShadow,
  },
  bookingHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm,
    paddingHorizontal: space.md, paddingTop: space.sm,
  },
  sectionTitle: { ...type.body, fontSize: 20, lineHeight: 25, fontWeight: '700', flex: 1 },
  detailScroll: { flexGrow: 0, flexShrink: 1 },
  details: { gap: space.sm, padding: space.md },
  photoAction: { position: 'absolute', top: space.sm, right: space.sm },
  bookingGroup: { borderTopWidth: size.line, paddingTop: space.md, gap: space.sm },
  arrivals: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  arrival: {
    flexGrow: 1, minHeight: size.touch, paddingHorizontal: space.sm,
    justifyContent: 'center', alignItems: 'center', borderRadius: radius.control,
  },
  sheetActions: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.md, paddingVertical: space.sm, borderTopWidth: size.line,
  },
  primaryAction: { flex: 1 },
});
