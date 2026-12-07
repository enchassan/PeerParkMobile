import React, { useState, useEffect, useCallback, useRef } from 'react';
import MapView, { Marker, UrlTile } from 'react-native-maps';
import { connectSocket, disconnectSocket } from '../services/socket';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Switch,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  Linking,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import axios from 'axios';
import { storage } from '../services/storage';
import api from '../services/api';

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

  // Host Data State
  const miniMapRef = useRef<MapView | null>(null);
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
      } catch (e) {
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
    loadHostData();
  }, [loadHostData]);

  useEffect(() => {
    let activeSocket: any = null;

    (async () => {
      activeSocket = await connectSocket();
      if (!activeSocket) return;

      activeSocket.on('new_booking_request', (data: any) => {
        Alert.alert(
          '🔔 New Booking Request',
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
  const openAddSpotModal = async () => {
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
    } catch (err) {
      // Keep default Lahore coordinates if GPS unavailable
    }
  };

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
    } catch (err) {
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

  // 6. Logout
  const handleLogout = async () => {
    disconnectSocket();
    await storage.deleteItem('userToken');
    await storage.deleteItem('userRole');
    await storage.deleteItem('userData');
    router.replace('/' as any);
  };

  const ratedBookings = completedBookings.filter((b) => (b.rating ?? 0) > 0);
  const avgRating =
    ratedBookings.length > 0
      ? (
          ratedBookings.reduce((sum, b) => sum + Number(b.rating || 0), 0) /
          ratedBookings.length
        ).toFixed(1)
      : null;

  if (loading) {
    return (
      <View className="flex-1 justify-center items-center bg-[#0B0F19]">
        <ActivityIndicator size="large" color="#10B981" />
        <Text className="text-gray-400 mt-3 text-sm">
          Loading Host Command Center...
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#0B0F19]">
      <ScrollView
        className="flex-1 px-5 pt-12 pb-8"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#10B981"
          />
        }
      >
        {/* Top Header */}
        <View className="flex-row items-center justify-between mb-4">
          <View>
            <Text className="text-xs uppercase tracking-wider text-[#10B981] font-semibold">
              Host Command Center
            </Text>
            <Text className="text-2xl font-extrabold text-white">
              {hostUser?.full_name || 'Host Dashboard'}
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              onPress={() => router.push('/profile' as any)}
              className="bg-[#1A2235] px-3 py-2 rounded-xl border border-gray-800"
            >
              <Text className="text-gray-200 text-xs font-semibold">
                👤 Profile
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleLogout}
              className="bg-[#1A2235] px-3 py-2 rounded-xl border border-gray-800"
            >
              <Text className="text-gray-300 text-xs font-semibold">
                Sign Out
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Verification Status Banner */}
        {hostUser && !hostUser.is_profile_verified ? (
          <View className="bg-amber-500/15 p-4 rounded-2xl border border-amber-500/40 mb-5">
            <Text className="text-amber-400 text-xs font-extrabold uppercase tracking-wider">
              ⏳ CNIC Verification Pending
            </Text>
            <Text className="text-gray-300 text-xs mt-1 leading-4">
              Your host profile is awaiting Admin approval. Spot creation is
              locked until verified—pull down to refresh once approved.
            </Text>
          </View>
        ) : (
          <View className="self-start bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-500/30 mb-5">
            <Text className="text-emerald-400 text-[11px] font-bold">
              ✓ CNIC Verified Host
            </Text>
          </View>
        )}

        {/* 1. Net Earnings & Rating Card */}
        <View className="bg-[#1A2235] p-6 rounded-3xl border border-gray-800 mb-6 shadow-xl">
          <View className="flex-row items-center justify-between">
            <Text className="text-gray-400 text-xs font-semibold uppercase tracking-wider">
              Total Net Earnings
            </Text>
            <View className="bg-amber-500/15 px-2.5 py-1 rounded-full border border-amber-500/30">
              <Text className="text-amber-400 text-[11px] font-bold">
                ★{' '}
                {avgRating
                  ? `${avgRating} (${ratedBookings.length})`
                  : 'New Host'}
              </Text>
            </View>
          </View>
          <View className="flex-row items-baseline gap-2 mt-2">
            <Text className="text-3xl font-extrabold text-[#10B981]">
              Rs. {totalEarnings.toLocaleString()}
            </Text>
            <Text className="text-gray-400 text-xs">PKR</Text>
          </View>
          <View className="flex-row items-center gap-2 mt-4 pt-3 border-t border-gray-800">
            <View className="h-2 w-2 rounded-full bg-[#10B981]" />
            <Text className="text-gray-400 text-xs">
              {spots.length} spaces registered • Auto-clearing via
              JazzCash/EasyPaisa
            </Text>
          </View>
        </View>

        {/* 2. Active Listings Section */}
        <View className="mb-6">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="text-white text-base font-bold uppercase tracking-wider">
              Active Listings ({spots.length})
            </Text>
            <TouchableOpacity
              onPress={openAddSpotModal}
              className="bg-[#10B981] px-3 py-1.5 rounded-xl active:opacity-90"
            >
              <Text className="text-[#0B0F19] text-xs font-bold">
                + Add New
              </Text>
            </TouchableOpacity>
          </View>

          {spots.length === 0 ? (
            <View className="bg-[#1A2235]/60 p-6 rounded-2xl border border-gray-800 items-center">
              <Text className="text-gray-400 text-sm">
                No parking spots listed yet.
              </Text>
              <TouchableOpacity
                onPress={openAddSpotModal}
                className="mt-3 bg-[#10B981]/20 px-4 py-2 rounded-xl border border-[#10B981]/40"
              >
                <Text className="text-[#10B981] text-xs font-bold">
                  List Your Driveway
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View className="space-y-3">
              {spots.map((spot) => (
                <View
                  key={spot._id}
                  className="bg-[#1A2235] p-4 rounded-2xl border border-gray-800"
                >
                  <View className="flex-row items-center justify-between">
                    <View className="flex-1 pr-3">
                      <Text
                        className="text-white font-bold text-sm"
                        numberOfLines={1}
                      >
                        {spot.street_address}
                      </Text>
                      {spot.special_instructions ? (
                        <Text
                          className="text-gray-400 text-[11px] mt-0.5"
                          numberOfLines={1}
                        >
                          {spot.special_instructions}
                        </Text>
                      ) : null}
                      <View className="flex-row items-center flex-wrap gap-2 mt-1">
                        <Text className="text-[#10B981] text-xs font-bold">
                          Rs. {spot.hourly_rate}/hr
                        </Text>
                        <Text className="text-gray-500 text-[10px]">•</Text>
                        <Text
                          className={`text-[10px] font-semibold ${
                            spot.spot_status === 'Approved'
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {spot.spot_status}
                        </Text>
                        {spot.availability ? (
                          <>
                            <Text className="text-gray-500 text-[10px]">•</Text>
                            <Text className="text-gray-400 text-[10px]">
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
                      <Text className="text-gray-400 text-xs font-semibold">
                        {spot.is_active ? 'Live' : 'Hidden'}
                      </Text>
                      <Switch
                        value={spot.is_active}
                        onValueChange={() => handleToggleSpot(spot._id)}
                        trackColor={{ false: '#374151', true: '#10B981' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                  </View>

                  <View className="flex-row gap-2 mt-3 pt-2.5 border-t border-gray-800">
                    <TouchableOpacity
                      onPress={() => openEditSpotModal(spot)}
                      className="flex-1 bg-[#0B0F19] py-2 rounded-xl items-center border border-gray-700"
                    >
                      <Text className="text-gray-200 text-xs font-bold">
                        ✏️ Edit Details
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDeleteSpot(spot._id)}
                      className="bg-rose-500/15 px-4 py-2 rounded-xl items-center border border-rose-500/30"
                    >
                      <Text className="text-rose-400 text-xs font-bold">
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* 3. Pending Booking Requests Section */}
        <View className="mb-6">
          <Text className="text-white text-base font-bold uppercase tracking-wider mb-3">
            Pending Requests ({pendingBookings.length})
          </Text>

          {pendingBookings.length === 0 ? (
            <View className="bg-[#1A2235]/60 p-5 rounded-2xl border border-gray-800 items-center">
              <Text className="text-gray-400 text-xs">
                No pending reservation requests right now.
              </Text>
            </View>
          ) : (
            <View className="space-y-3">
              {pendingBookings.map((b) => (
                <View
                  key={b._id}
                  className="bg-[#1A2235] p-4 rounded-2xl border border-amber-500/30"
                >
                  <View className="flex-row justify-between items-start mb-2">
                    <View>
                      <Text className="text-white font-bold text-sm">
                        {b.driver_id?.full_name || 'Driver'}
                      </Text>
                      <Text className="text-gray-400 text-xs">
                        Spot: {b.spot_id?.street_address || 'Your Driveway'}
                      </Text>
                    </View>
                    <View className="items-end bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/30">
                      <Text className="text-[#10B981] font-bold text-xs">
                        Est. Rs. {b.total_fee}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row items-center justify-between mb-3">
                    <Text className="text-gray-400 text-xs">
                      Phone: {b.driver_id?.phone_number || 'N/A'}
                    </Text>
                    {!!b.driver_id?.phone_number && (
                      <TouchableOpacity
                        onPress={() =>
                          handleCallPhone(b.driver_id?.phone_number)
                        }
                        className="bg-[#10B981]/15 px-2.5 py-1 rounded-lg border border-[#10B981]/40"
                      >
                        <Text className="text-[#10B981] text-[11px] font-bold">
                          📞 Call
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Accept / Decline Action Buttons */}
                  <View className="flex-row gap-2 pt-2 border-t border-gray-800">
                    <TouchableOpacity
                      onPress={() => handleBookingDecision(b._id, 'Decline')}
                      className="flex-1 bg-[#0B0F19] py-2.5 rounded-xl items-center border border-rose-500/40"
                    >
                      <Text className="text-rose-400 font-bold text-xs">
                        Decline
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleBookingDecision(b._id, 'Accept')}
                      className="flex-1 bg-[#10B981] py-2.5 rounded-xl items-center"
                    >
                      <Text className="text-[#0B0F19] font-bold text-xs">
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
          <Text className="text-white text-base font-bold uppercase tracking-wider mb-3">
            Active &amp; Upcoming ({activeBookings.length})
          </Text>

          {activeBookings.length === 0 ? (
            <View className="bg-[#1A2235]/60 p-5 rounded-2xl border border-gray-800 items-center">
              <Text className="text-gray-400 text-xs">
                No confirmed or active drivers right now.
              </Text>
            </View>
          ) : (
            <View className="space-y-3">
              {activeBookings.map((b) => {
                const isParked = b.booking_status === 'Active_Parking';
                return (
                  <View
                    key={b._id}
                    className={`bg-[#1A2235] p-4 rounded-2xl border ${
                      isParked ? 'border-sky-500/40' : 'border-emerald-500/30'
                    }`}
                  >
                    <View className="flex-row justify-between items-start mb-1.5">
                      <View className="flex-1 pr-2">
                        <Text className="text-white font-bold text-sm">
                          {b.driver_id?.full_name || 'Driver'}
                        </Text>
                        <Text className="text-gray-400 text-xs">
                          {b.spot_id?.street_address || 'Your Driveway'}
                        </Text>
                      </View>
                      <View
                        className={`px-2.5 py-1 rounded-full ${
                          isParked ? 'bg-sky-500/15' : 'bg-emerald-500/15'
                        }`}
                      >
                        <Text
                          className={`text-[10px] font-bold uppercase ${
                            isParked ? 'text-sky-400' : 'text-emerald-400'
                          }`}
                        >
                          {isParked ? 'Parked Now' : 'Confirmed'}
                        </Text>
                      </View>
                    </View>
                    <View className="flex-row items-center justify-between mt-1">
                      <Text className="text-gray-400 text-xs">
                        Phone: {b.driver_id?.phone_number || 'N/A'} • Est. Rs.{' '}
                        {b.total_fee}
                      </Text>
                      {!!b.driver_id?.phone_number && (
                        <TouchableOpacity
                          onPress={() =>
                            handleCallPhone(b.driver_id?.phone_number)
                          }
                          className="bg-[#10B981]/15 px-2.5 py-1 rounded-lg border border-[#10B981]/40"
                        >
                          <Text className="text-[#10B981] text-[11px] font-bold">
                            📞 Call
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

        {/* 5. Recent Driver Reviews Section */}
        <View className="mb-10">
          <Text className="text-white text-base font-bold uppercase tracking-wider mb-3">
            Driver Reviews ({completedBookings.length})
          </Text>

          {completedBookings.length === 0 ? (
            <View className="bg-[#1A2235]/60 p-5 rounded-2xl border border-gray-800 items-center">
              <Text className="text-gray-400 text-xs">
                No completed sessions or reviews yet.
              </Text>
            </View>
          ) : (
            <View className="space-y-3">
              {completedBookings.slice(0, 5).map((b) => (
                <View
                  key={b._id}
                  className="bg-[#1A2235] p-4 rounded-2xl border border-gray-800"
                >
                  <View className="flex-row items-center justify-between mb-1">
                    <Text className="text-white font-bold text-sm">
                      {b.driver_id?.full_name || 'Driver'}
                    </Text>
                    <Text className="text-amber-400 text-xs font-bold">
                      ★ {b.rating || 5}.0
                    </Text>
                  </View>
                  <Text className="text-gray-400 text-xs">
                    {b.spot_id?.street_address || 'Your Driveway'} • Rs.{' '}
                    {b.total_fee}
                  </Text>
                  {!!b.review_comment && (
                    <Text className="text-gray-200 text-xs italic mt-2 bg-[#0B0F19] p-2.5 rounded-xl border border-gray-800">
                      "{b.review_comment}"
                    </Text>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* 6. "Add / Edit Space" Modal with Interactive Map Pin-Drop */}
      <Modal visible={showAddModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 justify-end bg-black/70"
        >
          <View className="bg-[#1A2235] p-6 rounded-t-3xl border-t border-gray-800 max-h-[90%]">
            <View className="flex-row justify-between items-center mb-4">
              <Text className="text-white text-xl font-bold">
                {editingSpotId ? 'Edit Parking Space' : 'List a Parking Space'}
              </Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}>
                <Text className="text-gray-400 text-lg font-bold">✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Interactive Mini-Map Pin Drop */}
              <Text className="text-gray-300 text-xs font-semibold mb-1.5">
                Tap Map or Drag Pin to Exact Driveway
              </Text>
              <View
                className="rounded-2xl overflow-hidden border border-gray-700 mb-3"
                style={{ height: 200 }}
              >
                <MapView
                  ref={miniMapRef}
                  style={{ width: '100%', height: '100%' }}
                  initialRegion={{
                    latitude: coords.lat,
                    longitude: coords.lng,
                    latitudeDelta: 0.02,
                    longitudeDelta: 0.02,
                  }}
                  onPress={(e) => {
                    const { latitude, longitude } = e.nativeEvent.coordinate;
                    setCoords({ lat: latitude, lng: longitude });
                  }}
                >
                  <UrlTile
                    urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                    maximumZ={19}
                    flipY={false}
                  />
                  <Marker
                    draggable
                    coordinate={{ latitude: coords.lat, longitude: coords.lng }}
                    onDragEnd={(e) => {
                      const { latitude, longitude } = e.nativeEvent.coordinate;
                      setCoords({ lat: latitude, lng: longitude });
                    }}
                  />
                </MapView>
              </View>

              {/* Coordinates Preview */}
              <View className="mb-4 bg-[#0B0F19] p-2.5 rounded-xl border border-gray-800 flex-row justify-between">
                <Text className="text-[#10B981] text-xs font-semibold">
                  Lat: {coords.lat.toFixed(5)}
                </Text>
                <Text className="text-[#10B981] text-xs font-semibold">
                  Lng: {coords.lng.toFixed(5)}
                </Text>
              </View>

              {/* Address Input */}
              <View className="mb-4">
                <Text className="text-gray-300 text-xs font-semibold mb-1">
                  Street Address / Landmark
                </Text>
                <TextInput
                  className="bg-[#0B0F19] text-white px-4 py-3 rounded-xl border border-gray-800"
                  placeholder="e.g. CC Block Commercial, Near McDonald's, Bahria Town"
                  placeholderTextColor="#6B7280"
                  value={newAddress}
                  onChangeText={setNewAddress}
                />

                <TouchableOpacity
                  onPress={handleAutoGeocode}
                  disabled={geocoding}
                  className="mt-2 bg-[#10B981]/15 py-2 px-3 rounded-lg border border-[#10B981]/40 self-start flex-row items-center gap-1.5"
                >
                  {geocoding ? (
                    <ActivityIndicator size="small" color="#10B981" />
                  ) : (
                    <Text className="text-[#10B981] text-xs font-bold">
                      📍 Jump Pin to Address (Nominatim)
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* Special Instructions / Guide */}
              <View className="mb-4">
                <Text className="text-gray-300 text-xs font-semibold mb-1">
                  Directions &amp; Access Guide (Optional)
                </Text>
                <TextInput
                  className="bg-[#0B0F19] text-white px-4 py-3 rounded-xl border border-gray-800"
                  placeholder="e.g. Opposite McDonald's, park behind the white gate..."
                  placeholderTextColor="#6B7280"
                  value={specialInstructions}
                  onChangeText={setSpecialInstructions}
                  multiline
                  numberOfLines={2}
                />
              </View>

              {/* Hourly Rate Input */}
              <View className="mb-5">
                <Text className="text-gray-300 text-xs font-semibold mb-1">
                  Hourly Rental Rate (PKR)
                </Text>
                <TextInput
                  className="bg-[#0B0F19] text-white px-4 py-3 rounded-xl border border-gray-800"
                  placeholder="150"
                  placeholderTextColor="#6B7280"
                  value={newRate}
                  onChangeText={setNewRate}
                  keyboardType="numeric"
                />
              </View>

              {/* Spot Photos (up to 3) */}
              <View className="mb-5">
                <View className="flex-row justify-between items-center mb-2">
                  <Text className="text-gray-300 text-xs font-semibold">
                    Spot Verification Photos ({spotPhotos.length}/3)
                  </Text>
                  <TouchableOpacity
                    onPress={handlePickSpotPhoto}
                    className="bg-[#10B981]/15 px-3 py-1 rounded-lg border border-[#10B981]/40"
                  >
                    <Text className="text-[#10B981] text-xs font-bold">
                      + Add Photo
                    </Text>
                  </TouchableOpacity>
                </View>

                {spotPhotos.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View className="flex-row gap-2">
                      {spotPhotos.map((p, idx) => (
                        <TouchableOpacity
                          key={`${p.uri}-${idx}`}
                          onPress={() =>
                            setSpotPhotos((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                          className="relative"
                        >
                          <Image
                            source={{ uri: p.uri }}
                            className="w-20 h-20 rounded-xl border border-gray-700"
                            resizeMode="cover"
                          />
                          <View className="absolute top-1 right-1 bg-black/70 rounded-full px-1.5">
                            <Text className="text-white text-[10px] font-bold">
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
                <Text className="text-gray-300 text-xs font-semibold mb-2">
                  Available Days
                </Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {ALL_DAYS.map((day) => {
                    const active = availableDays.includes(day);
                    return (
                      <TouchableOpacity
                        key={day}
                        onPress={() => toggleDay(day)}
                        className={`px-3 py-1.5 rounded-lg border ${
                          active
                            ? 'bg-[#10B981] border-[#10B981]'
                            : 'bg-[#0B0F19] border-gray-700'
                        }`}
                      >
                        <Text
                          className={`text-xs font-bold ${
                            active ? 'text-[#0B0F19]' : 'text-gray-400'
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
                <Text className="text-gray-300 text-xs font-semibold mb-2">
                  Operating Hours
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {TIME_WINDOWS.map((win) => {
                    const selected =
                      timeWindow.start_hour === win.start_hour &&
                      timeWindow.end_hour === win.end_hour;
                    return (
                      <TouchableOpacity
                        key={win.label}
                        onPress={() =>
                          setTimeWindow({
                            start_hour: win.start_hour,
                            end_hour: win.end_hour,
                          })
                        }
                        className={`px-3 py-2 rounded-xl border ${
                          selected
                            ? 'bg-[#10B981]/20 border-[#10B981]'
                            : 'bg-[#0B0F19] border-gray-700'
                        }`}
                      >
                        <Text
                          className={`text-xs font-bold ${
                            selected ? 'text-[#10B981]' : 'text-gray-400'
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
              <TouchableOpacity
                onPress={handleSaveSpot}
                disabled={creatingSpot}
                className="w-full bg-[#10B981] py-4 rounded-xl items-center active:opacity-90 mb-4"
              >
                {creatingSpot ? (
                  <ActivityIndicator color="#0B0F19" />
                ) : (
                  <Text className="text-[#0B0F19] font-bold text-base">
                    {editingSpotId ? 'Save Changes' : 'Submit Space Listing'}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
