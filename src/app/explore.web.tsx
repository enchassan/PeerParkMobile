import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import api from '../services/api';
import { useParkingFilters } from '../components/parking-filters';
import { Field, Page, PageHeader, ParkingButton, Sheet } from '../components/parking-ui';
import { RoleDock } from '../components/role-dock';
import { radius, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';


interface ParkingSpot {
  _id: string;
  street_address: string;
  hourly_rate: number;
  spot_status: string;
  is_active: boolean;
  location: {
    coordinates: [number, number]; // [lng, lat]
  };
  host_id?: {
    full_name: string;
    phone_number: string;
  };
}

export default function ExploreWebScreen() {
  const router = useRouter();
  const colors = useParkingTheme();
  const { applied, revision } = useParkingFilters();
  const [refreshCount, setRefreshCount] = useState(0);
  const [spotError, setSpotError] = useState(false);
  const queryRequest = useRef(0);

  const [loading, setLoading] = useState(true);
  const [spots, setSpots] = useState<ParkingSpot[]>([]);
  const [selectedSpot, setSelectedSpot] = useState<ParkingSpot | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [bookingHours, setBookingHours] = useState(2);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  useEffect(() => {
    const request = ++queryRequest.current;
    const radius = revision ? applied.radius : 25;
    const maxPrice = revision ? applied.maxPrice : 1000;
    const query = searchQuery.trim().toLowerCase();
    const timeout = setTimeout(async () => {
      try {
        const response = await api.get('/spots/nearby', {
          params: { lat: 31.5204, lng: 74.3587, radius, maxPrice },
        });
        if (request !== queryRequest.current) return;
        const nearby: ParkingSpot[] = response.data?.spots || [];
        setSpots(query ? nearby.filter((spot) => spot.street_address.toLowerCase().includes(query)) : nearby);
        setSpotError(false);
      } catch (error) {
        if (request === queryRequest.current) setSpotError(true);
        console.warn('Failed to fetch parking spaces:', error);
      } finally {
        if (request === queryRequest.current) setLoading(false);
      }
    }, query ? 180 : 0);
    return () => {
      clearTimeout(timeout);
      queryRequest.current += 1;
    };
  }, [searchQuery, applied, revision, refreshCount]);

  const handleBookSpot = async () => {
    if (!selectedSpot) return;
    setBookingSubmitting(true);
    try {
      const now = new Date();
      const checkin = new Date(now.getTime() + 10 * 60 * 1000);
      const checkout = new Date(checkin.getTime() + bookingHours * 60 * 60 * 1000);

      await api.post('/bookings/request', {
        spot_id: selectedSpot._id,
        scheduled_checkin: checkin.toISOString(),
        scheduled_checkout: checkout.toISOString(),
      });

      alert(`Booking Requested for ${selectedSpot.street_address} (${bookingHours} hrs)! The host will review and approve it.`);
      setSelectedSpot(null);
      router.push({ pathname: '/bookings', params: { tab: 'pending' } });
    } catch (err: any) {
      alert(err.response?.data?.message || 'Booking failed.');
    } finally {
      setBookingSubmitting(false);
    }
  };

  return (
    <Page dock>
      <ScrollView contentContainerStyle={styles.content}>
        <PageHeader title="Explore parking" detail="Lahore" />
        <Field label="Search neighbourhoods" placeholder="DHA, Gulberg or Johar Town" value={searchQuery}
          onChangeText={setSearchQuery} returnKeyType="search" />
        <View style={[styles.map, { borderColor: colors.line, backgroundColor: colors.surface }]}>
          <iframe
            title="Map of Lahore"
            width="100%"
            height="320"
            style={{ border: 0, display: 'block' }}
            src="https://www.openstreetmap.org/export/embed.html?bbox=74.15%2C31.35%2C74.45%2C31.60&layer=mapnik&marker=31.5204%2C74.3587"
          />
        </View>

        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          {loading ? 'Finding parking' : `Parking spaces (${spots.length})`}
        </Text>
        {loading ? (
          <ActivityIndicator accessibilityLabel="Loading parking spaces" color={colors.ink} />
        ) : spotError ? (
          <View style={styles.result}>
            <Text style={[type.label, { color: colors.muted }]}>Parking spaces could not load.</Text>
            <ParkingButton label="Try again" secondary onPress={() => setRefreshCount((count) => count + 1)} />
          </View>
        ) : spots.length === 0 ? (
          <Text style={[type.label, { color: colors.muted }]}>No spaces match this search. Try a different neighbourhood or change your filters.</Text>
        ) : (
          <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            {spots.map((spot) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${spot.street_address}, Rs. ${spot.hourly_rate} per hour`}
                key={spot._id}
                onPress={() => setSelectedSpot(spot)}
                style={({ pressed }) => [styles.spot, {
                  borderColor: colors.line, backgroundColor: pressed ? colors.recessed : colors.surface,
                }]}
              >
                <View style={styles.spotText}>
                  <Text style={[styles.label, { color: colors.ink }]}>{spot.street_address}</Text>
                  {!!spot.host_id?.full_name && (
                    <Text style={[type.caption, { color: colors.muted }]}>{spot.host_id.full_name}</Text>
                  )}
                </View>
                <View style={styles.price}>
                  <Text style={[styles.label, { color: colors.ink }]}>Rs. {spot.hourly_rate}</Text>
                  <Text style={[type.caption, { color: colors.muted }]}>per hour</Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
      <RoleDock role="Driver" current="home" />

      <Sheet title="Request parking" visible={!!selectedSpot} dismissible={!bookingSubmitting} onClose={() => setSelectedSpot(null)}>
        {selectedSpot && (
          <View style={styles.result}>
            <Text style={[styles.heading, { color: colors.ink }]}>{selectedSpot.street_address}</Text>
            <Text style={[type.label, { color: colors.muted }]}>Rs. {selectedSpot.hourly_rate} per hour</Text>
            <View style={styles.spot}>
              <Text style={[styles.label, { color: colors.ink }]}>Duration</Text>
              <View style={styles.counter}>
                <Pressable accessibilityRole="button" accessibilityLabel="Decrease duration"
                  onPress={() => setBookingHours((current) => Math.max(1, current - 1))}
                  style={[styles.step, { backgroundColor: colors.recessed }]}>
                  <Text style={[styles.heading, { color: colors.ink }]}>−</Text>
                </Pressable>
                <Text style={[styles.label, { color: colors.ink }]}>{bookingHours} hr</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Increase duration"
                  onPress={() => setBookingHours((current) => Math.min(12, current + 1))}
                  style={[styles.step, { backgroundColor: colors.recessed }]}>
                  <Text style={[styles.heading, { color: colors.ink }]}>+</Text>
                </Pressable>
              </View>
            </View>
            <Text style={[styles.heading, { color: colors.ink }]}>Total Rs. {selectedSpot.hourly_rate * bookingHours}</Text>
            <ParkingButton label="Request booking" onPress={handleBookSpot} busy={bookingSubmitting} />
          </View>
        )}
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { alignSelf: 'center', width: '100%', maxWidth: 880, padding: space.page, gap: space.lg },
  map: { overflow: 'hidden', borderRadius: radius.panel, borderWidth: 1 },
  heading: { ...type.body, fontWeight: '700' },
  label: { ...type.label, fontWeight: '700' },
  result: { gap: space.md, alignSelf: 'stretch' },
  list: { borderWidth: 1, borderRadius: radius.panel, overflow: 'hidden' },
  spot: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: space.md, padding: space.md, borderBottomWidth: size.line,
  },
  spotText: { flex: 1, gap: space.xs },
  price: { alignItems: 'flex-end' },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  step: {
    width: size.touch, height: size.touch, borderRadius: radius.control,
    justifyContent: 'center', alignItems: 'center',
  },
});
