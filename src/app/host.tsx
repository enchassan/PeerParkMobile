import React, { useState, useEffect, useCallback, useRef } from 'react';
import HostSpotMap, { type HostSpotMapHandle } from '../components/host-spot-map';
import { connectSocket } from '../services/socket';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  Switch,
  RefreshControl,
  Linking,
  Platform,
  Image,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import axios from 'axios';
import { storage } from '../services/storage';
import api from '../services/api';
import { Field, LoadingPage, Page, PageHeader, Sheet } from '../components/parking-ui';
import { RoleDock } from '../components/role-dock';
import { brand, onBrand, space } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';


interface SpotAvailability {
  days: string[];
  start_hour: number;
  end_hour: number;
}

interface ParkingSpot {
  _id: string;
  street_address: string;
  special_instructions?: string;
  hourly_rate: number;
  spot_images?: string[];
  availability?: SpotAvailability;
  is_active: boolean;
  spot_status: string;
  location: {
    coordinates: [number, number]; // [lng, lat]
  };
}

interface BookingRequest {
  _id: string;
  spot_id?: {
    _id: string;
    street_address: string;
    hourly_rate: number;
  };
  driver_id?: {
    _id: string;
    full_name: string;
    phone_number: string;
    email: string;
  };
  scheduled_checkin: string;
  scheduled_checkout: string;
  total_fee: number;
  rating?: number;
  review_comment?: string;
  booking_status: string;
}

const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TIME_WINDOWS = [
  { label: '24/7', start_hour: 0, end_hour: 24 },
  { label: '08:00 - 20:00', start_hour: 8, end_hour: 20 },
  { label: '09:00 - 18:00', start_hour: 9, end_hour: 18 },
  { label: '18:00 - 24:00', start_hour: 18, end_hour: 24 },
];

export default function HostScreen() {
  const router = useRouter();
  const colors = useParkingTheme();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [section, setSection] = useState<'Spaces' | 'Bookings' | 'Reviews'>('Spaces');

  // Host Data State
  const miniMapRef = useRef<HostSpotMapHandle | null>(null);
  const [hostUser, setHostUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [spots, setSpots] = useState<ParkingSpot[]>([]);
  const [pendingBookings, setPendingBookings] = useState<BookingRequest[]>([]);
  const [activeBookings, setActiveBookings] = useState<BookingRequest[]>([]);
  const [completedBookings, setCompletedBookings] = useState<BookingRequest[]>(
    [],
  );
  const [totalEarnings, setTotalEarnings] = useState<number>(0);

  // Add / Edit Spot Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingSpotId, setEditingSpotId] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [newRate, setNewRate] = useState('150');
  const [geocoding, setGeocoding] = useState(false);
  const [creatingSpot, setCreatingSpot] = useState(false);
  const [coords, setCoords] = useState<{ lng: number; lat: number }>({
    lng: 74.3587,
    lat: 31.5204, // Default: Lahore
  });
  const [spotPhotos, setSpotPhotos] = useState<
    { uri: string; base64?: string; isRemote?: boolean }[]
  >([]);
  const [availableDays, setAvailableDays] = useState<string[]>(ALL_DAYS);
  const [timeWindow, setTimeWindow] = useState({ start_hour: 0, end_hour: 24 });

  // 1. Load Host Profile & Data (with live /auth/me verification sync)
  const loadHostData = useCallback(async () => {
    try {
      const storedUserData = await storage.getItem('userData');
      let user = storedUserData ? JSON.parse(storedUserData) : null;

      try {
        const meRes = await api.get('/auth/me');
        if (meRes.data?.user) {
          user = meRes.data.user;
          await storage.setItem('userData', JSON.stringify(user));
        }
      } catch {
        // Fall back to cached userData if offline
      }

      setHostUser(user);
      const userId = user?.id || user?._id;

      // Fetch host's own spots
      const spotsRes = await api.get('/spots/my');
      const mySpots: ParkingSpot[] = spotsRes.data?.spots || [];
      setSpots(mySpots);

      // Fetch bookings to filter requests, reviews, and compute earnings
      const bookingsRes = await api.get('/bookings');
      const allBookings: BookingRequest[] = bookingsRes.data?.bookings || [];

      const myBookings = allBookings.filter((b: any) => {
        const hostId = b.host_id?._id || b.host_id;
        return userId ? hostId === userId : true;
      });

      const pending = myBookings.filter((b) => b.booking_status === 'Pending');
      setPendingBookings(pending);

      const active = myBookings.filter((b) =>
        ['Confirmed', 'Active_Parking'].includes(b.booking_status),
      );
      setActiveBookings(active);

      const completed = myBookings.filter(
        (b) => b.booking_status === 'Completed',
      );
      setCompletedBookings(completed);

      const earnings = completed.reduce(
        (sum, b) => sum + (Number(b.total_fee) || 0),
        0,
      );
      setTotalEarnings(earnings);
    } catch (error: any) {
      console.warn('Failed to load host dashboard:', error.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadHostData);
  }, [loadHostData]);

  useEffect(() => {
    let activeSocket: any = null;

    (async () => {
      activeSocket = await connectSocket();
      if (!activeSocket) return;

      activeSocket.on('new_booking_request', (data: any) => {
        Alert.alert(
          'New Booking Request',
          data?.message || 'You have a new parking request.',
        );
        loadHostData();
      });

      activeSocket.on('booking_status_updated', () => {
        loadHostData();
      });

      activeSocket.on('booking_expired', () => {
        loadHostData();
      });
    })();

    return () => {
      if (activeSocket) {
        activeSocket.off('new_booking_request');
        activeSocket.off('booking_status_updated');
        activeSocket.off('booking_expired');
      }
    };
  }, [loadHostData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadHostData();
  };

  const handleCallPhone = (phone?: string) => {
    if (!phone) return;
    Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`);
  };

  const toggleDay = (day: string) => {
    setAvailableDays((prev) =>
      prev.includes(day)
        ? prev.length > 1
          ? prev.filter((d) => d !== day)
          : prev
        : [...prev, day],
    );
  };

  const handlePickSpotPhoto = async () => {
    if (spotPhotos.length >= 3) {
      Alert.alert(
        'Limit Reached',
        'You can upload up to 3 photos per parking spot.',
      );
      return;
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Permission Required',
        'Please allow photo library access to add spot photos.',
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.6,
      base64: true,
    });

    if (!result.canceled && result.assets?.[0]?.base64) {
      const asset = result.assets[0];
      const mime = asset.mimeType || 'image/jpeg';
      setSpotPhotos((prev) => [
        ...prev,
        {
          uri: asset.uri,
          base64: `data:${mime};base64,${asset.base64}`,
          isRemote: false,
        },
      ]);
    }
  };

  // Center mini-map on host's current GPS when opening Add New Space
  const openAddSpotModal = useCallback(async () => {
    if (hostUser && !hostUser.is_profile_verified) {
      Alert.alert(
        'Verification Pending',
        'Your CNIC is awaiting Admin approval. Once approved in the Admin Panel, pull down to refresh and list your spot.',
      );
      return;
    }

    setEditingSpotId(null);
    setNewAddress('');
    setSpecialInstructions('');
    setNewRate('150');
    setSpotPhotos([]);
    setAvailableDays(ALL_DAYS);
    setTimeWindow({ start_hour: 0, end_hour: 24 });
    setShowAddModal(true);

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({});
        const lat = loc.coords.latitude;
        const lng = loc.coords.longitude;
        setCoords({ lat, lng });
        miniMapRef.current?.animateToRegion(
          {
            latitude: lat,
            longitude: lng,
            latitudeDelta: 0.015,
            longitudeDelta: 0.015,
          },
          500,
        );
      }
    } catch {
      // Keep default Lahore coordinates if GPS unavailable
    }
  }, [hostUser]);

  const consumedAdd = useRef(false);
  useEffect(() => {
    if (add !== '1') consumedAdd.current = false;
    if (add === '1' && !loading && !consumedAdd.current) {
      consumedAdd.current = true;
      router.setParams({ add: undefined });
      void openAddSpotModal();
    }
  }, [add, loading, openAddSpotModal, router]);

  // Pre-fill modal for editing an existing spot
  const openEditSpotModal = (spot: ParkingSpot) => {
    const [lng, lat] = spot.location?.coordinates || [74.3587, 31.5204];
    setEditingSpotId(spot._id);
    setNewAddress(spot.street_address);
    setSpecialInstructions(spot.special_instructions || '');
    setNewRate(String(spot.hourly_rate));
    setCoords({ lat, lng });
    setSpotPhotos(
      (spot.spot_images || []).map((url) => ({ uri: url, isRemote: true })),
    );
    setAvailableDays(
      spot.availability?.days?.length ? spot.availability.days : ALL_DAYS,
    );
    setTimeWindow({
      start_hour: spot.availability?.start_hour ?? 0,
      end_hour: spot.availability?.end_hour ?? 24,
    });
    setShowAddModal(true);

    setTimeout(() => {
      miniMapRef.current?.animateToRegion(
        {
          latitude: lat,
          longitude: lng,
          latitudeDelta: 0.015,
          longitudeDelta: 0.015,
        },
        400,
      );
    }, 200);
  };

  // 2. Toggle Spot Visibility
  const handleToggleSpot = async (spotId: string) => {
    try {
      await api.patch(`/spots/${spotId}/toggle`);
      setSpots((prev) =>
        prev.map((s) =>
          s._id === spotId ? { ...s, is_active: !s.is_active } : s,
        ),
      );
    } catch (error: any) {
      Alert.alert(
        'Error',
        error.response?.data?.message || 'Failed to toggle visibility.',
      );
    }
  };

  const handleDeleteSpot = (spotId: string) => {
    Alert.alert('Delete Spot', 'Remove this parking space permanently?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/spots/${spotId}`);
            setSpots((prev) => prev.filter((s) => s._id !== spotId));
          } catch (error: any) {
            Alert.alert(
              'Error',
              error.response?.data?.message || 'Failed to delete spot.',
            );
          }
        },
      },
    ]);
  };

  // 3. Respond to Incoming Booking Request
  const handleBookingDecision = async (
    bookingId: string,
    decision: 'Accept' | 'Decline',
  ) => {
    try {
      await api.patch(`/bookings/${bookingId}/respond`, { decision });

      Alert.alert(
        decision === 'Accept' ? 'Booking Accepted!' : 'Booking Declined',
        decision === 'Accept'
          ? 'The driver has been notified to proceed with payment and parking.'
          : 'The time slot has been released back to your calendar.',
      );

      await loadHostData();
    } catch (error: any) {
      Alert.alert(
        'Decision Failed',
        error.response?.data?.message || 'Could not update booking.',
      );
    }
  };

  // 4. Jump Pin to Address using Nominatim
  const handleAutoGeocode = async () => {
    if (!newAddress.trim()) {
      Alert.alert(
        'Address Required',
        'Please enter a street address to locate.',
      );
      return;
    }

    setGeocoding(true);
    try {
      const query = `${newAddress.trim()}, Lahore, Pakistan`;
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        query,
      )}&limit=1`;

      const response = await axios.get(url, {
        headers: { 'User-Agent': 'PeerPark-HostModule/1.0' },
      });

      if (response.data && response.data.length > 0) {
        const lat = parseFloat(response.data[0].lat);
        const lon = parseFloat(response.data[0].lon);
        setCoords({ lat, lng: lon });
        miniMapRef.current?.animateToRegion(
          {
            latitude: lat,
            longitude: lon,
            latitudeDelta: 0.015,
            longitudeDelta: 0.015,
          },
          600,
        );
      } else {
        Alert.alert(
          'Pin Not Found Automatically',
          'Tap directly on the map or drag the red pin to mark your exact spot.',
        );
      }
    } catch {
      Alert.alert(
        'Notice',
        'Could not reach geocoder. Drag the pin on the map to your exact spot.',
      );
    } finally {
      setGeocoding(false);
    }
  };

  // 5. Create or Update Parking Spot (with Cloudinary image uploads + availability)
  const handleSaveSpot = async () => {
    if (!newAddress.trim() || !newRate.trim()) {
      Alert.alert(
        'Required Fields',
        'Please provide an address and hourly rate.',
      );
      return;
    }

    setCreatingSpot(true);
    try {
      const uploadedUrls: string[] = [];
      for (const photo of spotPhotos) {
        if (photo.isRemote) {
          uploadedUrls.push(photo.uri);
        } else if (photo.base64) {
          const upRes = await api.post('/upload/image', {
            image: photo.base64,
            folder: 'peerpark/spots',
          });
          if (upRes.data?.url) {
            uploadedUrls.push(upRes.data.url);
          }
        }
      }

      const payload = {
        street_address: newAddress.trim(),
        special_instructions: specialInstructions.trim(),
        hourly_rate: Number(newRate),
        spot_images: uploadedUrls,
        availability: {
          days: availableDays,
          start_hour: timeWindow.start_hour,
          end_hour: timeWindow.end_hour,
        },
        location: {
          type: 'Point',
          coordinates: [coords.lng, coords.lat],
        },
      };

      if (editingSpotId) {
        const response = await api.patch(`/spots/${editingSpotId}`, payload);
        const updated = response.data?.spot;
        if (updated) {
          setSpots((prev) =>
            prev.map((s) => (s._id === editingSpotId ? updated : s)),
          );
        }
        setShowAddModal(false);
        setEditingSpotId(null);
        Alert.alert('Spot Updated!', 'Your changes are now live.');
      } else {
        const response = await api.post('/spots/create', {
          ...payload,
          is_active: true,
        });
        const created = response.data?.spot;
        if (created) {
          setSpots((prev) => [created, ...prev]);
          setShowAddModal(false);
          Alert.alert(
            'Spot Created!',
            'Your parking space is now live on the driver map.',
          );
        }
      }
    } catch (error: any) {
      Alert.alert(
        editingSpotId ? 'Update Failed' : 'Creation Failed',
        error.response?.data?.message || 'Could not save spot.',
      );
    } finally {
      setCreatingSpot(false);
    }
  };

  const ratedBookings = completedBookings.filter((booking) => (booking.rating ?? 0) > 0);
  const avgRating =
    ratedBookings.length > 0
      ? (
          ratedBookings.reduce((sum, b) => sum + Number(b.rating || 0), 0) /
          ratedBookings.length
        ).toFixed(1)
      : null;

  if (loading) return <LoadingPage label="Loading your parking spaces" />;

  return (
    <Page dock>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: space.page }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.ink} />
        }
      >
        <PageHeader title="Host dashboard" detail={hostUser?.full_name} />

        {/* Verification Status Banner */}
        {hostUser && !hostUser.is_profile_verified ? (
          <View className="bg-warningSurface dark:bg-warningSurface-night p-4 rounded-panel border border-line dark:border-line-night mb-5">
            <Text className="text-warning dark:text-warning-night text-caption font-extrabold">
              CNIC verification pending
            </Text>
            <Text className="text-muted dark:text-muted-night text-caption mt-1 leading-4">
              You can list a space after approval. Pull down to check your verification status.
            </Text>
          </View>
        ) : hostUser?.is_profile_verified ? (
          <View className="self-start bg-successSurface dark:bg-successSurface-night px-3 py-1 rounded-full border border-line dark:border-line-night mb-5">
            <Text className="text-success dark:text-success-night text-caption font-bold">
              CNIC verified
            </Text>
          </View>
        ) : null}

        {/* 1. Net Earnings & Rating Card */}
        <View className="bg-surface dark:bg-surface-night p-6 rounded-panel border border-line dark:border-line-night mb-6">
          <View className="flex-row items-center justify-between">
            <Text className="text-muted dark:text-muted-night text-caption font-semibold">
              Completed booking total
            </Text>
            <View className="bg-warningSurface dark:bg-warningSurface-night px-2.5 py-1 rounded-full border border-line dark:border-line-night">
              <Text className="text-warning dark:text-warning-night text-caption font-bold">

                {avgRating
                  ? `${avgRating} (${ratedBookings.length})`
                  : 'No ratings yet'}
              </Text>
            </View>
          </View>
          <View className="flex-row flex-wrap items-baseline gap-2 mt-2">
            <Text className="text-heading font-bold text-ink dark:text-ink-night">
              Rs. {totalEarnings.toLocaleString()}
            </Text>

          </View>
          <View className="flex-row items-center gap-2 mt-4 pt-3 border-t border-line dark:border-line-night">

            <Text className="text-muted dark:text-muted-night text-caption">
              {spots.length} {spots.length === 1 ? 'space' : 'spaces'} listed
            </Text>
          </View>
        </View>

        <View accessibilityRole="tablist" className="mb-5 flex-row gap-1 rounded-panel bg-recessed dark:bg-recessed-night p-1">
          {(['Spaces', 'Bookings', 'Reviews'] as const).map((item) => (
            <TouchableOpacity key={item} accessibilityRole="tab" accessibilityState={{ selected: section === item }}
              onPress={() => setSection(item)}
              className={`flex-1 min-h-12 justify-center items-center rounded-control ${section === item ? 'bg-surface dark:bg-surface-night' : ''}`}>
              <Text className={`text-label font-semibold ${section === item ? 'font-bold text-ink dark:text-ink-night' : 'text-muted dark:text-muted-night'}`}>
                {item}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {section === 'Spaces' && (
          <View className="mb-6">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-ink dark:text-ink-night text-base font-bold">
                Parking spaces ({spots.length})
              </Text>
              <TouchableOpacity accessibilityRole="button"
                onPress={openAddSpotModal}
                className="bg-brand px-3 min-h-12 justify-center rounded-control active:opacity-90"
              >
                <Text className="text-onbrand text-caption font-bold">
                  Add new
                </Text>
              </TouchableOpacity>
            </View>

            {spots.length === 0 ? (
              <View className="bg-surface dark:bg-surface-night p-6 rounded-panel border border-line dark:border-line-night items-center">
                <Text className="text-muted dark:text-muted-night text-label">
                  No parking spots listed yet.
                </Text>
                <TouchableOpacity accessibilityRole="button"
                  onPress={openAddSpotModal}
                  className="mt-3 bg-recessed dark:bg-recessed-night px-4 py-2 rounded-control border border-outline dark:border-outline-night"
                >
                  <Text className="text-ink dark:text-ink-night text-caption font-bold">
                    List Your Driveway
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View className="gap-3">
                {spots.map((spot) => (
                  <View
                    key={spot._id}
                    className="bg-surface dark:bg-surface-night p-4 rounded-panel border border-line dark:border-line-night"
                  >
                    <View className="flex-row items-center justify-between">
                      <View className="flex-1 pr-3">
                        <Text
                          className="text-ink dark:text-ink-night font-bold text-label"
                          numberOfLines={1}
                        >
                          {spot.street_address}
                        </Text>
                        {spot.special_instructions ? (
                          <Text
                            className="text-muted dark:text-muted-night text-caption mt-0.5"
                            numberOfLines={1}
                          >
                            {spot.special_instructions}
                          </Text>
                        ) : null}
                        <View className="flex-row items-center flex-wrap gap-2 mt-1">
                          <Text className="text-ink dark:text-ink-night text-caption font-bold">
                            Rs. {spot.hourly_rate}/hr
                          </Text>
                          <Text className="text-muted dark:text-muted-night text-caption">•</Text>
                          <Text
                            className={`text-caption font-semibold ${
                              spot.spot_status === 'Approved'
                                ? 'text-success dark:text-success-night'
                                : 'text-warning dark:text-warning-night'
                            }`}
                          >
                            {spot.spot_status}
                          </Text>
                          {spot.availability ? (
                            <>
                              <Text className="text-muted dark:text-muted-night text-caption">•</Text>
                              <Text className="text-muted dark:text-muted-night text-caption">
                                {spot.availability.start_hour === 0 &&
                                spot.availability.end_hour === 24
                                  ? '24/7'
                                  : `${String(spot.availability.start_hour).padStart(2, '0')}:00–${String(spot.availability.end_hour).padStart(2, '0')}:00`}
                              </Text>
                            </>
                          ) : null}
                        </View>
                      </View>

                      <View className="flex-row items-center gap-2">
                        <Text className="text-muted dark:text-muted-night text-caption font-semibold">
                          {spot.is_active ? 'Live' : 'Hidden'}
                        </Text>
                        <Switch
                          value={spot.is_active}
                          onValueChange={() => handleToggleSpot(spot._id)}
                          trackColor={{ false: colors.outline, true: brand }}
                          thumbColor={onBrand}
                          {...(Platform.OS === 'web' ? { activeThumbColor: onBrand } : {})}
                          accessibilityLabel={`Publish ${spot.street_address}`}
                        />
                      </View>
                    </View>

                    <View className="flex-row gap-2 mt-3 pt-2.5 border-t border-line dark:border-line-night">
                      <TouchableOpacity accessibilityRole="button"
                        onPress={() => openEditSpotModal(spot)}
                        className="flex-1 bg-ground dark:bg-ground-night min-h-12 justify-center rounded-control items-center border border-line dark:border-line-night"
                      >
                        <Text className="text-muted dark:text-muted-night text-caption font-bold">
                          Edit details
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button"
                        onPress={() => handleDeleteSpot(spot._id)}
                        className="bg-dangerSurface dark:bg-dangerSurface-night px-4 min-h-12 justify-center rounded-control items-center border border-line dark:border-line-night"
                      >
                        <Text className="text-danger dark:text-danger-night text-caption font-bold">
                          Delete
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

        )}

        {section === 'Bookings' && (
          <View>
            {/* 3. Pending Booking Requests Section */}
            <View className="mb-6">
              <Text className="text-ink dark:text-ink-night text-base font-bold mb-3">
                Pending Requests ({pendingBookings.length})
              </Text>

              {pendingBookings.length === 0 ? (
                <View className="bg-surface dark:bg-surface-night p-5 rounded-panel border border-line dark:border-line-night items-center">
                  <Text className="text-muted dark:text-muted-night text-caption">
                    No pending reservation requests right now.
                  </Text>
                </View>
              ) : (
                <View className="gap-3">
                  {pendingBookings.map((b) => (
                    <View
                      key={b._id}
                      className="bg-surface dark:bg-surface-night p-4 rounded-panel border border-line dark:border-line-night"
                    >
                      <View className="flex-row justify-between items-start mb-2">
                        <View>
                          <Text className="text-ink dark:text-ink-night font-bold text-label">
                            {b.driver_id?.full_name || 'Driver'}
                          </Text>
                          <Text className="text-muted dark:text-muted-night text-caption">
                            Spot: {b.spot_id?.street_address || 'Your Driveway'}
                          </Text>
                        </View>
                        <View className="items-end bg-successSurface dark:bg-successSurface-night px-2 py-1 rounded-lg border border-line dark:border-line-night">
                          <Text className="text-ink dark:text-ink-night font-bold text-caption">
                            Est. Rs. {b.total_fee}
                          </Text>
                        </View>
                      </View>

                      <View className="flex-row items-center justify-between mb-3">
                        <Text className="text-muted dark:text-muted-night text-caption">
                          Phone: {b.driver_id?.phone_number || 'N/A'}
                        </Text>
                        {!!b.driver_id?.phone_number && (
                          <TouchableOpacity accessibilityRole="button"
                            onPress={() =>
                              handleCallPhone(b.driver_id?.phone_number)
                            }
                            className="bg-recessed dark:bg-recessed-night px-3 min-h-12 justify-center rounded-control border border-outline dark:border-outline-night"
                          >
                            <Text className="text-ink dark:text-ink-night text-caption font-bold">
                              Call
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {/* Accept / Decline Action Buttons */}
                      <View className="flex-row gap-2 pt-2 border-t border-line dark:border-line-night">
                        <TouchableOpacity accessibilityRole="button"
                          onPress={() => handleBookingDecision(b._id, 'Decline')}
                          className="flex-1 bg-ground dark:bg-ground-night py-2.5 rounded-control items-center border border-line dark:border-line-night"
                        >
                          <Text className="text-danger dark:text-danger-night font-bold text-caption">
                            Decline
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity accessibilityRole="button"
                          onPress={() => handleBookingDecision(b._id, 'Accept')}
                          className="flex-1 bg-brand py-2.5 rounded-control items-center"
                        >
                          <Text className="text-onbrand font-bold text-caption">
                            Accept Booking
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* 4. Active & Upcoming Sessions Section */}
            <View className="mb-6">
              <Text className="text-ink dark:text-ink-night text-base font-bold mb-3">
                Active &amp; Upcoming ({activeBookings.length})
              </Text>

              {activeBookings.length === 0 ? (
                <View className="bg-surface dark:bg-surface-night p-5 rounded-panel border border-line dark:border-line-night items-center">
                  <Text className="text-muted dark:text-muted-night text-caption">
                    No confirmed or active drivers right now.
                  </Text>
                </View>
              ) : (
                <View className="gap-3">
                  {activeBookings.map((b) => {
                    const isParked = b.booking_status === 'Active_Parking';
                    return (
                      <View
                        key={b._id}
                        className={`bg-surface dark:bg-surface-night p-4 rounded-panel border ${
                          isParked ? 'border-line dark:border-line-night' : 'border-line dark:border-line-night'
                        }`}
                      >
                        <View className="flex-row justify-between items-start mb-1.5">
                          <View className="flex-1 pr-2">
                            <Text className="text-ink dark:text-ink-night font-bold text-label">
                              {b.driver_id?.full_name || 'Driver'}
                            </Text>
                            <Text className="text-muted dark:text-muted-night text-caption">
                              {b.spot_id?.street_address || 'Your Driveway'}
                            </Text>
                          </View>
                          <View
                            className={`px-2.5 py-1 rounded-full ${
                              isParked ? 'bg-infoSurface dark:bg-infoSurface-night' : 'bg-successSurface dark:bg-successSurface-night'
                            }`}
                          >
                            <Text
                              className={`text-caption font-bold ${
                                isParked ? 'text-info dark:text-info-night' : 'text-success dark:text-success-night'
                              }`}
                            >
                              {isParked ? 'Parked Now' : 'Confirmed'}
                            </Text>
                          </View>
                        </View>
                        <View className="flex-row items-center justify-between mt-1">
                          <Text className="text-muted dark:text-muted-night text-caption">
                            Phone: {b.driver_id?.phone_number || 'N/A'} • Est. Rs.{' '}
                            {b.total_fee}
                          </Text>
                          {!!b.driver_id?.phone_number && (
                            <TouchableOpacity accessibilityRole="button"
                              onPress={() =>
                                handleCallPhone(b.driver_id?.phone_number)
                              }
                              className="bg-recessed dark:bg-recessed-night px-3 min-h-12 justify-center rounded-control border border-outline dark:border-outline-night"
                            >
                              <Text className="text-ink dark:text-ink-night text-caption font-bold">
                                Call
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

          </View>
        )}

        {section === 'Reviews' && (
          <View className="mb-10">
            <Text className="text-ink dark:text-ink-night text-base font-bold mb-3">
              Driver Reviews ({ratedBookings.length})
            </Text>

            {ratedBookings.length === 0 ? (
              <View className="bg-surface dark:bg-surface-night p-5 rounded-panel border border-line dark:border-line-night items-center">
                <Text className="text-muted dark:text-muted-night text-caption">
                  No completed sessions or reviews yet.
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                {completedBookings.slice(0, 5).map((b) => (
                  <View
                    key={b._id}
                    className="bg-surface dark:bg-surface-night p-4 rounded-panel border border-line dark:border-line-night"
                  >
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-ink dark:text-ink-night font-bold text-label">
                        {b.driver_id?.full_name || 'Driver'}
                      </Text>
                      <Text className="text-warning dark:text-warning-night text-caption font-bold">
                        {b.rating} / 5
                      </Text>
                    </View>
                    <Text className="text-muted dark:text-muted-night text-caption">
                      {b.spot_id?.street_address || 'Your Driveway'} • Rs.{' '}
                      {b.total_fee}
                    </Text>
                    {!!b.review_comment && (
                      <Text className="text-muted dark:text-muted-night text-caption italic mt-2 bg-ground dark:bg-ground-night p-2.5 rounded-control border border-line dark:border-line-night">
                        {b.review_comment}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <RoleDock role="Host" current="home" onAdd={openAddSpotModal} />

      <Sheet
        visible={showAddModal}
        title={editingSpotId ? 'Edit parking space' : 'Add parking space'}
        dismissible={!creatingSpot}
        onClose={() => setShowAddModal(false)}
      >
      <Text className="text-muted dark:text-muted-night text-caption font-semibold mb-1.5">
        {Platform.OS === 'web' ? 'Locate the parking entrance' : 'Place the pin at the parking entrance'}
      </Text>
      <View className="rounded-panel overflow-hidden border border-line dark:border-line-night mb-3">
        <HostSpotMap ref={miniMapRef} coordinates={coords} onPick={setCoords} />
      </View>

      {Platform.OS !== 'web' && (
        <View className="mb-4 bg-ground dark:bg-ground-night p-2.5 rounded-control flex-row flex-wrap justify-between gap-2">
          <Text className="text-muted dark:text-muted-night text-caption">Lat. {coords.lat.toFixed(5)}</Text>
          <Text className="text-muted dark:text-muted-night text-caption">Lng. {coords.lng.toFixed(5)}</Text>
        </View>
      )}

      <View className="mb-4">
        <Field
          label="Street address or landmark"
          placeholder="House number, street and neighbourhood"
          value={newAddress}
          onChangeText={setNewAddress}
        />

        <TouchableOpacity accessibilityRole="button"
          onPress={handleAutoGeocode}
          disabled={geocoding}
          className="mt-2 bg-recessed dark:bg-recessed-night min-h-12 py-2 px-3 rounded-lg border border-outline dark:border-outline-night self-start flex-row items-center gap-1.5 disabled:opacity-50"
        >
          {geocoding ? (
            <ActivityIndicator size="small" color={colors.ink} />
          ) : (
            <Text className="text-ink dark:text-ink-night text-caption font-bold">
              Find address on map
            </Text>
          )}
        </TouchableOpacity>
      </View>

      <View className="gap-4 mb-5">
        <Field
          label="Parking instructions (optional)"
          placeholder="Gate, entrance or parking instructions"
          value={specialInstructions}
          onChangeText={setSpecialInstructions}
          multiline
          numberOfLines={2}
        />
        <Field
          label="Hourly rate (PKR)"
          value={newRate}
          onChangeText={setNewRate}
          keyboardType="numeric"
        />
      </View>

      {/* Spot Photos (up to 3) */}
      <View className="mb-5">
        <View className="flex-row justify-between items-center mb-2">
          <Text className="text-muted dark:text-muted-night text-caption font-semibold">
            Spot Verification Photos ({spotPhotos.length}/3)
          </Text>
          <TouchableOpacity accessibilityRole="button"
            onPress={handlePickSpotPhoto}
            className="bg-recessed dark:bg-recessed-night px-3 min-h-12 justify-center rounded-control border border-outline dark:border-outline-night"
          >
            <Text className="text-ink dark:text-ink-night text-caption font-bold">
              + Add Photo
            </Text>
          </TouchableOpacity>
        </View>

        {spotPhotos.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              {spotPhotos.map((p, idx) => (
                <TouchableOpacity accessibilityRole="button"
                  key={`${p.uri}-${idx}`}
                  onPress={() =>
                    setSpotPhotos((prev) =>
                      prev.filter((_, i) => i !== idx),
                    )
                  }
                  accessibilityLabel={`Remove parking photo ${idx + 1}`} className="relative"
                >
                  <Image
                    source={{ uri: p.uri }}
                    className="w-20 h-20 rounded-control border border-line dark:border-line-night"
                    resizeMode="cover"
                  />
                  <View className="absolute top-1 right-1 bg-surface dark:bg-surface-night rounded-full px-1.5">
                    <Text className="text-ink dark:text-ink-night text-caption font-bold">
                      ✕
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        )}
      </View>

      {/* Availability Calendar Days */}
      <View className="mb-4">
        <Text className="text-muted dark:text-muted-night text-caption font-semibold mb-2">
          Available Days
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          {ALL_DAYS.map((day) => {
            const active = availableDays.includes(day);
            return (
              <TouchableOpacity accessibilityRole="button"
                key={day}
                accessibilityState={{ selected: active }}
                onPress={() => toggleDay(day)}
                className={`px-3 min-h-12 justify-center rounded-control border ${
                  active
                    ? 'bg-brand border-outline dark:border-outline-night'
                    : 'bg-ground dark:bg-ground-night border-line dark:border-line-night'
                }`}
              >
                <Text
                  className={`text-caption font-bold ${
                    active ? 'text-onbrand' : 'text-muted dark:text-muted-night'
                  }`}
                >
                  {day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Operating Hours Window */}
      <View className="mb-6">
        <Text className="text-muted dark:text-muted-night text-caption font-semibold mb-2">
          Operating Hours
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {TIME_WINDOWS.map((win) => {
            const selected =
              timeWindow.start_hour === win.start_hour &&
              timeWindow.end_hour === win.end_hour;
            return (
              <TouchableOpacity accessibilityRole="button"
                key={win.label}
                onPress={() =>
                  setTimeWindow({
                    start_hour: win.start_hour,
                    end_hour: win.end_hour,
                  })
                }
                className={`px-3 py-2 rounded-control border ${
                  selected
                    ? 'bg-recessed dark:bg-recessed-night border-outline dark:border-outline-night'
                    : 'bg-ground dark:bg-ground-night border-line dark:border-line-night'
                }`}
              >
                <Text
                  className={`text-caption font-bold ${
                    selected ? 'text-ink dark:text-ink-night' : 'text-muted dark:text-muted-night'
                  }`}
                >
                  {win.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Submit Button */}
      <TouchableOpacity accessibilityRole="button"
        onPress={handleSaveSpot}
        disabled={creatingSpot}
        className="w-full bg-brand py-4 rounded-control items-center active:opacity-90 mb-4 disabled:opacity-50"
      >
        {creatingSpot ? (
          <ActivityIndicator color={onBrand} />
        ) : (
          <Text className="text-onbrand font-bold text-base">
            {editingSpotId ? 'Save Changes' : 'Submit Space Listing'}
          </Text>
        )}
      </TouchableOpacity>
      </Sheet>
    </Page>
  );
}
