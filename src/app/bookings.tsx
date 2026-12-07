import React, { useState, useEffect, useCallback } from 'react';
import { connectSocket } from '../services/socket';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  RefreshControl,
  Platform,
  Linking,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { storage } from '../services/storage';
import api from '../services/api';
import { exportBookingInvoicePdf } from '../utils/invoicePdf';

type TabType = 'active' | 'pending' | 'completed';
type PaymentGateway = 'JazzCash' | 'EasyPaisa';

interface Booking {
  _id: string;
  spot_id?: {
    _id: string;
    street_address: string;
    special_instructions?: string;
    hourly_rate: number;
    location?: {
      coordinates: [number, number];
    };
  };
  host_id?: {
    _id: string;
    full_name: string;
    phone_number: string;
  };
  driver_id?: any;
  scheduled_checkin: string;
  scheduled_checkout: string;
  actual_checkin?: string | null;
  actual_checkout?: string | null;
  total_fee: number;
  overstay_hours?: number;
  overstay_fee?: number;
  rating?: number;
  review_comment?: string;
  payment_gateway?: string;
  transaction_id?: string;
  booking_status:
    | 'Pending'
    | 'Awaiting_Payment'
    | 'Confirmed'
    | 'Active_Parking'
    | 'Completed'
    | 'Declined'
    | 'Cancelled'
    | 'Expired';
  createdAt: string;
}

export default function BookingsScreen() {
  const router = useRouter();

  const [tab, setTab] = useState<TabType>('active');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Timer State
  const [secondsElapsed, setSecondsElapsed] = useState<number>(0);
  const [activeSession, setActiveSession] = useState<Booking | null>(null);

  // Escrow Payment Authorization Modal State (FR-14 / FR-15)
  const [payModalBooking, setPayModalBooking] = useState<Booking | null>(null);
  const [payGateway, setPayGateway] = useState<PaymentGateway>('EasyPaisa');
  const [walletNumber, setWalletNumber] = useState<string>('');
  const [mpin, setMpin] = useState<string>('');
  const [authorizingEscrow, setAuthorizingEscrow] = useState<boolean>(false);

  // Checkout Modal State (FR-13 / FR-18)
  const [showCheckoutModal, setShowCheckoutModal] = useState<boolean>(false);
  const [checkoutBooking, setCheckoutBooking] = useState<Booking | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [processingPayment, setProcessingPayment] = useState<boolean>(false);

  // Invoice Receipt Modal State (FR-16)
  const [selectedInvoice, setSelectedInvoice] = useState<Booking | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  const handleDownloadInvoicePdf = async () => {
    if (!selectedInvoice) return;
    setExportingPdf(true);
    try {
      await exportBookingInvoicePdf(selectedInvoice);
    } catch (err: any) {
      Alert.alert(
        'Export Error',
        err?.message || 'Could not generate PDF invoice.',
      );
    } finally {
      setExportingPdf(false);
    }
  };
  // 1. Fetch Bookings for Current Driver
  const loadBookings = useCallback(async () => {
    try {
      const storedUserData = await storage.getItem('userData');
      const user = storedUserData ? JSON.parse(storedUserData) : null;
      const uid = user?._id || user?.id || '';

      const response = await api.get('/bookings');
      const allBookings: Booking[] = response.data?.bookings || [];

      const myBookings = allBookings.filter((b: any) => {
        const dId = b.driver_id?._id || b.driver_id;
        return uid ? dId === uid : true;
      });

      setBookings(myBookings);

      const currentActive = myBookings.find(
        (b) => b.booking_status === 'Active_Parking',
      );
      if (currentActive && currentActive.actual_checkin) {
        setActiveSession(currentActive);
        const startTime = new Date(currentActive.actual_checkin).getTime();
        setSecondsElapsed(
          Math.max(0, Math.floor((Date.now() - startTime) / 1000)),
        );
      } else {
        setActiveSession(null);
      }
    } catch (error: any) {
      console.warn('Failed to load bookings:', error.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  useEffect(() => {
    let activeSocket: any = null;

    (async () => {
      activeSocket = await connectSocket();
      if (!activeSocket) return;

      activeSocket.on('booking_status_updated', (data: any) => {
        if (data?.message) {
          Alert.alert('Booking Update', data.message);
        }
        loadBookings();
      });

      activeSocket.on('booking_expired', (data: any) => {
        Alert.alert(
          'Request Expired',
          data?.message ||
            'Host unavailable; please choose a different parking spot.',
        );
        loadBookings();
      });
    })();

    return () => {
      if (activeSocket) {
        activeSocket.off('booking_status_updated');
        activeSocket.off('booking_expired');
      }
    };
  }, [loadBookings]);

  // 2. Active Session Ticking Timer
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (activeSession) {
      interval = setInterval(() => {
        setSecondsElapsed((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [activeSession]);

  const formatTimer = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins
      .toString()
      .padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleGetDirections = (booking: Booking) => {
    const coords = booking.spot_id?.location?.coordinates;
    if (!coords || coords.length !== 2) {
      Alert.alert(
        'No Coordinates',
        'Coordinates are not available for this spot.',
      );
      return;
    }
    const [lng, lat] = coords;
    const url =
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?daddr=${lat},${lng}`
        : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    Linking.openURL(url);
  };

  const handleCallPhone = (phone?: string) => {
    if (!phone) return;
    Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`);
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadBookings();
  };

  // 3. Authorize M-Wallet Payment & Lock Escrow (FR-14 / FR-15)
  const handleAuthorizeEscrow = async () => {
    if (!payModalBooking) return;
    if (!walletNumber.trim() || !mpin.trim()) {
      Alert.alert(
        'Wallet Details Required',
        'Enter your JazzCash/EasyPaisa mobile number and 4-digit M-PIN.',
      );
      return;
    }

    setAuthorizingEscrow(true);
    try {
      const res = await api.post(`/bookings/${payModalBooking._id}/pay`, {
        payment_gateway: payGateway,
        wallet_number: walletNumber.trim(),
        mpin: mpin.trim(),
      });

      const txn = res.data?.payment?.transaction_id || '';
      setPayModalBooking(null);
      setWalletNumber('');
      setMpin('');
      setTab('active');
      await loadBookings();

      Alert.alert(
        'Escrow Locked!',
        `Rs. ${payModalBooking.total_fee} authorized via ${payGateway} (${txn}). Your booking is now Confirmed—you can navigate and Check-In on arrival.`,
      );
    } catch (error: any) {
      const msg =
        error.response?.data?.message || 'Payment authorization failed.';
      Alert.alert('Payment Error', msg);
    } finally {
      setAuthorizingEscrow(false);
    }
  };

  // 4. Driver Check-In Trigger
  const handleCheckIn = async (bookingId: string) => {
    try {
      setSecondsElapsed(0);
      const response = await api.patch(`/bookings/${bookingId}/checkin`);
      const updated = response.data?.booking;

      setActiveSession(updated);
      setBookings((prev) =>
        prev.map((b) =>
          b._id === bookingId
            ? {
                ...b,
                booking_status: 'Active_Parking',
                actual_checkin: new Date().toISOString(),
              }
            : b,
        ),
      );
    } catch (error: any) {
      const msg = error.response?.data?.message || 'Could not check in.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Check-In Notice', msg);
    }
  };

  // 5. Cancel Booking
  const handleCancelBooking = (bookingId: string) => {
    const performCancel = async () => {
      try {
        const res = await api.patch(`/bookings/${bookingId}/cancel`);
        await loadBookings();
        const msg = res.data?.message || 'Your booking has been cancelled.';
        if (Platform.OS === 'web') window.alert(msg);
        else Alert.alert('Cancelled', msg);
      } catch (error: any) {
        const msg =
          error.response?.data?.message || 'Could not cancel booking.';
        if (Platform.OS === 'web') window.alert(msg);
        else Alert.alert('Cancel Error', msg);
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm('Cancel this booking?')) performCancel();
    } else {
      Alert.alert(
        'Cancel Booking',
        'Are you sure you want to cancel this reservation? Any locked escrow will be refunded.',
        [
          { text: 'Keep Booking', style: 'cancel' },
          { text: 'Yes, Cancel', style: 'destructive', onPress: performCancel },
        ],
      );
    }
  };

  // 6. Open Checkout Modal with Real-Time Overstay Preview
  const handleCheckOut = (booking: Booking) => {
    const scheduledEnd = new Date(booking.scheduled_checkout).getTime();
    const now = Date.now();
    const GRACE_PERIOD_MS = 5 * 60 * 1000;
    const PENALTY_RATE = 100;

    let overstayHours = 0;
    let overstayFee = 0;

    if (now > scheduledEnd + GRACE_PERIOD_MS) {
      overstayHours = Math.ceil((now - scheduledEnd) / (1000 * 60 * 60));
      overstayFee = overstayHours * PENALTY_RATE;
    }

    setCheckoutBooking({
      ...booking,
      overstay_hours: overstayHours,
      overstay_fee: overstayFee,
      total_fee: (booking.total_fee || 0) + overstayFee,
    });
    setShowCheckoutModal(true);
  };

  // 7. Final Checkout, Escrow Settlement & Host Rating
  const handleConfirmCheckout = async () => {
    if (!checkoutBooking) return;

    setProcessingPayment(true);
    try {
      const res = await api.patch(`/bookings/${checkoutBooking._id}/checkout`, {
        rating,
        review_comment: reviewComment.trim(),
        payment_gateway: checkoutBooking.payment_gateway || 'EasyPaisa',
      });

      const serverFee =
        res.data?.booking?.total_fee ?? checkoutBooking.total_fee;
      const gateway =
        res.data?.booking?.payment_gateway ||
        checkoutBooking.payment_gateway ||
        'EasyPaisa';

      setShowCheckoutModal(false);
      setCheckoutBooking(null);
      setActiveSession(null);
      setRating(5);
      setReviewComment('');
      setTab('completed');

      await loadBookings();

      const successMessage = `Session Complete!\nEscrow settled for Rs. ${serverFee} via ${gateway}. Your ${rating}-star rating was saved!`;
      if (Platform.OS === 'web') window.alert(successMessage);
      else Alert.alert('Escrow Disbursed!', successMessage);
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Failed to complete checkout.';
      if (Platform.OS === 'web') window.alert('Checkout Error: ' + msg);
      else Alert.alert('Checkout Error', msg);
    } finally {
      setProcessingPayment(false);
    }
  };

  const activeList = bookings.filter((b) =>
    ['Awaiting_Payment', 'Confirmed', 'Active_Parking'].includes(
      b.booking_status,
    ),
  );
  const pendingList = bookings.filter((b) => b.booking_status === 'Pending');
  const completedList = bookings.filter((b) =>
    ['Completed', 'Declined', 'Cancelled', 'Expired'].includes(
      b.booking_status,
    ),
  );

  if (loading) {
    return (
      <View className="flex-1 justify-center items-center bg-[#0B0F19]">
        <ActivityIndicator size="large" color="#10B981" />
        <Text className="text-gray-400 mt-3 text-sm">
          Syncing reservations...
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#0B0F19]">
      <View className="flex-1 px-5 pt-12 pb-6">
        {/* Header */}
        <View className="flex-row items-center justify-between mb-6">
          <View>
            <Text className="text-xs uppercase tracking-wider text-[#10B981] font-semibold">
              Driver Portal
            </Text>
            <Text className="text-2xl font-extrabold text-white">
              My Bookings
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => router.replace('/explore' as any)}
            className="bg-[#1A2235] px-3.5 py-2 rounded-xl border border-gray-800"
          >
            <Text className="text-gray-300 text-xs font-semibold">
              🗺️ Live Map
            </Text>
          </TouchableOpacity>
        </View>

        {/* Tab Switcher */}
        <View className="flex-row bg-[#1A2235] p-1 rounded-2xl mb-6 border border-gray-800">
          {(['active', 'pending', 'completed'] as TabType[]).map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => setTab(t)}
              className={`flex-1 py-2.5 rounded-xl items-center ${
                tab === t ? 'bg-[#10B981]' : ''
              }`}
            >
              <Text
                className={`text-xs font-bold capitalize ${
                  tab === t ? 'text-[#0B0F19]' : 'text-gray-400'
                }`}
              >
                {t}
                {t === 'active' &&
                  activeList.length > 0 &&
                  ` (${activeList.length})`}
                {t === 'pending' &&
                  pendingList.length > 0 &&
                  ` (${pendingList.length})`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Content List */}
        <ScrollView
          className="flex-1"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#10B981"
            />
          }
        >
          {/* TAB 1: ACTIVE & AWAITING PAYMENT */}
          {tab === 'active' && (
            <View className="space-y-4">
              {activeList.length === 0 ? (
                <View className="bg-[#1A2235]/60 p-8 rounded-3xl border border-gray-800 items-center">
                  <Text className="text-gray-400 text-sm">
                    No active parking sessions right now.
                  </Text>
                  <TouchableOpacity
                    onPress={() => router.replace('/explore' as any)}
                    className="mt-4 bg-[#10B981] px-5 py-2.5 rounded-xl"
                  >
                    <Text className="text-[#0B0F19] font-bold text-xs">
                      Find Parking on Map
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                activeList.map((b) => {
                  const isAwaitingPayment =
                    b.booking_status === 'Awaiting_Payment';
                  const isParkingNow = b.booking_status === 'Active_Parking';

                  return (
                    <View
                      key={b._id}
                      className={`bg-[#1A2235] p-5 rounded-3xl border shadow-xl ${
                        isAwaitingPayment
                          ? 'border-amber-500/50'
                          : 'border-gray-800'
                      }`}
                    >
                      <View className="flex-row items-center justify-between mb-3">
                        <View className="flex-row items-center gap-2">
                          <View
                            className={`h-2.5 w-2.5 rounded-full ${
                              isAwaitingPayment
                                ? 'bg-amber-400'
                                : isParkingNow
                                  ? 'bg-sky-400'
                                  : 'bg-emerald-400'
                            }`}
                          />
                          <Text
                            className={`text-xs font-bold uppercase tracking-wider ${
                              isAwaitingPayment
                                ? 'text-amber-400'
                                : isParkingNow
                                  ? 'text-sky-400'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {isAwaitingPayment
                              ? 'Host Approved • Pay to Confirm'
                              : isParkingNow
                                ? 'Active Parking'
                                : 'Confirmed • Escrow Locked'}
                          </Text>
                        </View>

                        <Text className="text-white font-extrabold text-sm">
                          Rs. {b.total_fee}
                        </Text>
                      </View>

                      <Text className="text-white text-lg font-bold">
                        {b.spot_id?.street_address || 'Designated Parking Spot'}
                      </Text>

                      <View className="flex-row items-center justify-between mt-1">
                        <Text className="text-gray-400 text-xs flex-1 pr-2">
                          Host: {b.host_id?.full_name || 'Verified Host'} •{' '}
                          {b.host_id?.phone_number || 'N/A'}
                        </Text>
                        {!!b.host_id?.phone_number && (
                          <TouchableOpacity
                            onPress={() =>
                              handleCallPhone(b.host_id?.phone_number)
                            }
                            className="bg-[#10B981]/15 px-2.5 py-1 rounded-lg border border-[#10B981]/40"
                          >
                            <Text className="text-[#10B981] text-[11px] font-bold">
                              📞 Call
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {b.spot_id?.special_instructions ? (
                        <Text className="text-gray-300 text-xs mt-1.5 bg-[#0B0F19] p-2.5 rounded-xl border border-gray-800">
                          📝 {b.spot_id.special_instructions}
                        </Text>
                      ) : null}

                      {/* Live Ticking Timer Display */}
                      {isParkingNow && (
                        <View className="my-5 bg-[#0B0F19] py-5 px-4 rounded-2xl border border-gray-800 items-center">
                          <Text className="text-gray-400 text-xs uppercase tracking-widest font-semibold mb-1">
                            Elapsed Duration
                          </Text>
                          <Text className="text-3xl font-mono font-extrabold text-[#10B981]">
                            {formatTimer(secondsElapsed)}
                          </Text>
                        </View>
                      )}

                      {/* Action Triggers */}
                      <View className="mt-4 pt-4 border-t border-gray-800 flex-row gap-2">
                        {isAwaitingPayment ? (
                          <>
                            <TouchableOpacity
                              onPress={() => setPayModalBooking(b)}
                              className="flex-1 bg-amber-400 py-3.5 rounded-xl items-center"
                            >
                              <Text className="text-[#0B0F19] font-extrabold text-sm">
                                💳 Authorize Payment (Rs. {b.total_fee})
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleCancelBooking(b._id)}
                              className="bg-rose-500/15 px-3.5 py-3.5 rounded-xl items-center border border-rose-500/30"
                            >
                              <Text className="text-rose-400 font-bold text-sm">
                                Cancel
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : !isParkingNow ? (
                          <>
                            <TouchableOpacity
                              onPress={() => handleGetDirections(b)}
                              className="bg-[#0B0F19] px-3.5 py-3.5 rounded-xl items-center border border-[#10B981]/40"
                            >
                              <Text className="text-[#10B981] font-bold text-sm">
                                🧭 Directions
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleCheckIn(b._id)}
                              className="flex-1 bg-[#10B981] py-3.5 rounded-xl items-center"
                            >
                              <Text className="text-[#0B0F19] font-bold text-sm">
                                Check-In
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleCancelBooking(b._id)}
                              className="bg-rose-500/15 px-3.5 py-3.5 rounded-xl items-center border border-rose-500/30"
                            >
                              <Text className="text-rose-400 font-bold text-sm">
                                Cancel
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : (
                          <TouchableOpacity
                            onPress={() => handleCheckOut(b)}
                            className="flex-1 bg-rose-500 py-3.5 rounded-xl items-center"
                          >
                            <Text className="text-white font-bold text-sm">
                              Check-Out &amp; Settle Escrow
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          )}

          {/* TAB 2: PENDING BOOKINGS */}
          {tab === 'pending' && (
            <View className="space-y-4">
              {pendingList.length === 0 ? (
                <View className="bg-[#1A2235]/60 p-8 rounded-3xl border border-gray-800 items-center">
                  <Text className="text-gray-400 text-sm">
                    No pending requests awaiting approval.
                  </Text>
                </View>
              ) : (
                pendingList.map((b) => (
                  <View
                    key={b._id}
                    className="bg-[#1A2235] p-5 rounded-3xl border border-amber-500/30"
                  >
                    <View className="flex-row items-center justify-between mb-2">
                      <Text className="text-amber-400 text-xs font-bold uppercase tracking-wider">
                        ⏳ Awaiting Host Approval
                      </Text>
                      <Text className="text-white font-bold text-sm">
                        Rs. {b.total_fee}
                      </Text>
                    </View>

                    <Text className="text-white text-base font-bold">
                      {b.spot_id?.street_address || 'Requested Driveway'}
                    </Text>
                    <Text className="text-gray-400 text-xs mt-1">
                      Rate: Rs. {b.spot_id?.hourly_rate || '150'}/hr
                    </Text>

                    <View className="mt-4 bg-[#0B0F19] p-3 rounded-xl border border-gray-800 flex-row justify-between">
                      <Text className="text-gray-400 text-xs">
                        Requested At:
                      </Text>
                      <Text className="text-gray-200 text-xs font-semibold">
                        {new Date(b.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={() => handleCancelBooking(b._id)}
                      className="mt-3 bg-rose-500/15 py-2.5 rounded-xl items-center border border-rose-500/30"
                    >
                      <Text className="text-rose-400 font-bold text-xs">
                        Cancel Request
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
          )}

          {/* TAB 3: COMPLETED BOOKINGS */}
          {tab === 'completed' && (
            <View className="space-y-4">
              {completedList.length === 0 ? (
                <View className="bg-[#1A2235]/60 p-8 rounded-3xl border border-gray-800 items-center">
                  <Text className="text-gray-400 text-sm">
                    No completed bookings yet.
                  </Text>
                </View>
              ) : (
                completedList.map((b) => (
                  <TouchableOpacity
                    key={b._id}
                    onPress={() => {
                      if (b.booking_status === 'Completed')
                        setSelectedInvoice(b);
                    }}
                    activeOpacity={b.booking_status === 'Completed' ? 0.8 : 1}
                    className="bg-[#1A2235] p-5 rounded-2xl border border-gray-800 active:border-[#10B981]/50"
                  >
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-white font-bold text-sm">
                          {b.spot_id?.street_address || 'Parking Location'}
                        </Text>
                        <Text className="text-gray-400 text-xs mt-1">
                          {new Date(b.createdAt).toLocaleDateString()} •{' '}
                          {b.booking_status === 'Completed'
                            ? b.payment_gateway || 'EasyPaisa'
                            : b.booking_status}
                        </Text>
                        {b.booking_status === 'Completed' && (
                          <Text className="text-[#10B981] text-[11px] font-semibold mt-2">
                            🧾 View Digital Invoice
                          </Text>
                        )}
                        {!!b.review_comment && (
                          <Text
                            className="text-gray-300 text-xs italic mt-1.5"
                            numberOfLines={2}
                          >
                            "{b.review_comment}"
                          </Text>
                        )}
                      </View>
                      <View className="items-end">
                        <Text
                          className={`font-extrabold text-base ${
                            b.booking_status === 'Completed'
                              ? 'text-[#10B981]'
                              : 'text-gray-400'
                          }`}
                        >
                          Rs. {b.total_fee}
                        </Text>
                        {b.booking_status === 'Completed' ? (
                          <View className="flex-row items-center gap-1 mt-1">
                            <Text className="text-amber-400 text-xs font-bold">
                              ★ {b.rating || 5}.0
                            </Text>
                          </View>
                        ) : (
                          <Text className="text-rose-400 text-[11px] font-bold mt-1">
                            {b.booking_status}
                          </Text>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}
        </ScrollView>
      </View>

      {/* 6. M-Wallet Escrow Authorization Modal (FR-14 / FR-15) */}
      <Modal visible={!!payModalBooking} animationType="slide" transparent>
        <View className="flex-1 justify-end bg-black/75">
          <View className="bg-[#1A2235] p-6 rounded-t-3xl border-t border-gray-800">
            <View className="flex-row justify-between items-center mb-4">
              <View>
                <Text className="text-xs uppercase tracking-wider text-amber-400 font-bold">
                  Escrow Payment Gateway
                </Text>
                <Text className="text-white text-xl font-extrabold">
                  Authorize M-Wallet Hold
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPayModalBooking(null)}>
                <Text className="text-gray-400 text-lg font-bold">✕</Text>
              </TouchableOpacity>
            </View>

            <View className="bg-[#0B0F19] p-4 rounded-2xl border border-gray-800 mb-4 flex-row justify-between items-center">
              <View className="flex-1 pr-2">
                <Text className="text-gray-400 text-xs">Parking Spot</Text>
                <Text
                  className="text-white text-sm font-bold"
                  numberOfLines={1}
                >
                  {payModalBooking?.spot_id?.street_address}
                </Text>
              </View>
              <View className="items-end">
                <Text className="text-gray-400 text-xs">Escrow Amount</Text>
                <Text className="text-[#10B981] text-xl font-extrabold">
                  Rs. {payModalBooking?.total_fee}
                </Text>
              </View>
            </View>

            <Text className="text-gray-300 text-xs font-semibold uppercase mb-2">
              Select Mobile Wallet
            </Text>
            <View className="flex-row gap-3 mb-4">
              {(['JazzCash', 'EasyPaisa'] as PaymentGateway[]).map((gw) => (
                <TouchableOpacity
                  key={gw}
                  onPress={() => setPayGateway(gw)}
                  className={`flex-1 py-3 rounded-xl items-center border ${
                    payGateway === gw
                      ? 'border-[#10B981] bg-[#10B981]/15'
                      : 'border-gray-800 bg-[#0B0F19]'
                  }`}
                >
                  <Text
                    className={`font-bold text-sm ${
                      payGateway === gw ? 'text-[#10B981]' : 'text-gray-400'
                    }`}
                  >
                    {gw}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text className="text-gray-400 text-xs mb-1">
              {payGateway} Account Number
            </Text>
            <TextInput
              value={walletNumber}
              onChangeText={setWalletNumber}
              placeholder="03001234567"
              placeholderTextColor="#6B7280"
              keyboardType="phone-pad"
              className="bg-[#0B0F19] text-white px-4 py-3 rounded-xl border border-gray-800 mb-3"
            />

            <Text className="text-gray-400 text-xs mb-1">
              Account M-PIN (4–5 digits)
            </Text>
            <TextInput
              value={mpin}
              onChangeText={setMpin}
              placeholder="••••"
              placeholderTextColor="#6B7280"
              keyboardType="number-pad"
              secureTextEntry
              maxLength={5}
              className="bg-[#0B0F19] text-white px-4 py-3 rounded-xl border border-gray-800 mb-4"
            />

            <Text className="text-gray-500 text-[11px] mb-4">
              Funds are held securely in PeerPark Escrow and released to the
              host only after you Check-Out.
            </Text>

            <TouchableOpacity
              onPress={handleAuthorizeEscrow}
              disabled={authorizingEscrow}
              className="w-full bg-[#10B981] py-4 rounded-xl items-center"
            >
              {authorizingEscrow ? (
                <ActivityIndicator color="#0B0F19" />
              ) : (
                <Text className="text-[#0B0F19] font-extrabold text-base">
                  Authorize &amp; Lock Escrow (Rs. {payModalBooking?.total_fee})
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 7. Checkout & Rating Modal */}
      <Modal visible={showCheckoutModal} animationType="slide" transparent>
        <View className="flex-1 justify-end bg-black/75">
          <View className="bg-[#1A2235] p-6 rounded-t-3xl border-t border-gray-800">
            <View className="items-center mb-4">
              <View className="h-14 w-14 rounded-full bg-[#10B981]/20 items-center justify-center border border-[#10B981]/40 mb-2">
                <Text className="text-2xl">✓</Text>
              </View>
              <Text className="text-white text-2xl font-extrabold">
                Parking Complete
              </Text>
              <Text className="text-gray-400 text-xs mt-1">
                Review your final summary to release escrow payout.
              </Text>
            </View>

            <View className="bg-[#0B0F19] p-4 rounded-2xl border border-gray-800 mb-5">
              <Text className="text-gray-400 text-xs font-semibold uppercase mb-3">
                Escrow Settlement Summary
              </Text>

              <View className="flex-row justify-between mb-2">
                <Text className="text-gray-400 text-xs">Hourly Rate</Text>
                <Text className="text-gray-200 text-xs font-semibold">
                  Rs. {checkoutBooking?.spot_id?.hourly_rate || 150}/hr
                </Text>
              </View>

              {(checkoutBooking?.overstay_fee ?? 0) > 0 && (
                <View className="flex-row justify-between mb-2 bg-amber-500/10 p-2 rounded-lg border border-amber-500/30">
                  <Text className="text-amber-400 text-xs font-semibold">
                    ⚠️ Overstay ({checkoutBooking?.overstay_hours} hr @ Rs.
                    100/hr)
                  </Text>
                  <Text className="text-amber-400 text-xs font-bold">
                    + Rs. {checkoutBooking?.overstay_fee}
                  </Text>
                </View>
              )}

              <View className="flex-row justify-between pt-3 border-t border-gray-800 items-baseline">
                <Text className="text-white font-bold text-sm">
                  Final Settlement
                </Text>
                <Text className="text-[#10B981] font-extrabold text-2xl">
                  Rs. {checkoutBooking?.total_fee || 0}
                </Text>
              </View>
            </View>

            <View className="items-center mb-5">
              <Text className="text-gray-400 text-xs mb-2">
                Rate your Host ({rating} Stars)
              </Text>
              <View className="flex-row gap-3">
                {[1, 2, 3, 4, 5].map((star) => (
                  <TouchableOpacity key={star} onPress={() => setRating(star)}>
                    <Text
                      className={`text-2xl ${star <= rating ? 'text-amber-400' : 'text-gray-600'}`}
                    >
                      ★
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <TextInput
              value={reviewComment}
              onChangeText={setReviewComment}
              placeholder="Optional feedback about the spot or host..."
              placeholderTextColor="#6B7280"
              multiline
              maxLength={250}
              className="bg-[#0B0F19] text-white text-xs p-3 rounded-xl border border-gray-800 mb-5"
              style={{ minHeight: 64, textAlignVertical: 'top' }}
            />

            <TouchableOpacity
              onPress={handleConfirmCheckout}
              disabled={processingPayment}
              className="w-full bg-[#10B981] py-4 rounded-xl items-center active:opacity-90"
            >
              {processingPayment ? (
                <ActivityIndicator color="#0B0F19" />
              ) : (
                <Text className="text-[#0B0F19] font-extrabold text-base">
                  Complete Check-Out &amp; Release Escrow
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 8. Official Digital Invoice Modal (FR-16) */}
      <Modal visible={!!selectedInvoice} animationType="slide" transparent>
        <View className="flex-1 justify-end bg-black/80">
          <View className="bg-[#1A2235] p-6 rounded-t-3xl border-t border-gray-800 max-h-[90%]">
            <ScrollView showsVerticalScrollIndicator={false}>
              <View className="items-center pb-4 border-b border-gray-800 mb-4">
                <View className="flex-row items-center gap-2 mb-1">
                  <View className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                  <Text className="text-xs uppercase tracking-widest text-[#10B981] font-extrabold">
                    PeerPark Digital Invoice
                  </Text>
                </View>
                <Text className="text-white text-xl font-bold">
                  Official Session Receipt
                </Text>
                <Text className="text-gray-400 text-xs mt-1">
                  Txn ID:{' '}
                  {selectedInvoice?.transaction_id ||
                    `INV-${selectedInvoice?._id.slice(-6).toUpperCase()}`}
                </Text>

                <View className="mt-2 bg-[#10B981]/20 px-3 py-1 rounded-full border border-[#10B981]/40 flex-row items-center gap-1.5">
                  <Text className="text-[#10B981] text-[11px] font-extrabold">
                    ✓ PAID &amp; ESCROW DISBURSED
                  </Text>
                </View>
              </View>

              <View className="bg-[#0B0F19] p-4 rounded-2xl border border-gray-800 mb-4 space-y-2">
                <View className="flex-row justify-between">
                  <Text className="text-gray-400 text-xs">Parking Space</Text>
                  <Text
                    className="text-white text-xs font-bold flex-1 text-right ml-2"
                    numberOfLines={1}
                  >
                    {selectedInvoice?.spot_id?.street_address}
                  </Text>
                </View>

                <View className="flex-row justify-between">
                  <Text className="text-gray-400 text-xs">Host</Text>
                  <Text className="text-gray-200 text-xs font-semibold">
                    {selectedInvoice?.host_id?.full_name || 'Verified Resident'}
                  </Text>
                </View>

                <View className="flex-row justify-between">
                  <Text className="text-gray-400 text-xs">Date</Text>
                  <Text className="text-gray-200 text-xs font-semibold">
                    {selectedInvoice
                      ? new Date(selectedInvoice.createdAt).toLocaleDateString()
                      : ''}
                  </Text>
                </View>

                <View className="flex-row justify-between">
                  <Text className="text-gray-400 text-xs">Payment Method</Text>
                  <Text className="text-[#10B981] text-xs font-bold">
                    {selectedInvoice?.payment_gateway || 'EasyPaisa'} M-Wallet
                  </Text>
                </View>
              </View>

              <View className="bg-[#0B0F19] p-4 rounded-2xl border border-gray-800 mb-6">
                <Text className="text-gray-400 text-xs font-semibold uppercase mb-3">
                  Itemized Fee Breakdown
                </Text>

                <View className="flex-row justify-between mb-2">
                  <Text className="text-gray-400 text-xs">Hourly Rate</Text>
                  <Text className="text-gray-200 text-xs font-semibold">
                    Rs. {selectedInvoice?.spot_id?.hourly_rate || 150}/hr
                  </Text>
                </View>

                {(selectedInvoice?.overstay_fee ?? 0) > 0 ? (
                  <View className="flex-row justify-between mb-2">
                    <Text className="text-amber-400 text-xs">
                      Overstay Penalty ({selectedInvoice?.overstay_hours} hr @
                      Rs. 100/hr)
                    </Text>
                    <Text className="text-amber-400 text-xs font-bold">
                      + Rs. {selectedInvoice?.overstay_fee}
                    </Text>
                  </View>
                ) : (
                  <View className="flex-row justify-between mb-2">
                    <Text className="text-gray-400 text-xs">
                      Overstay Surcharge
                    </Text>
                    <Text className="text-emerald-400 text-xs font-semibold">
                      Rs. 0 (On Time)
                    </Text>
                  </View>
                )}

                <View className="flex-row justify-between pt-3 border-t border-gray-800 items-baseline">
                  <Text className="text-white font-bold text-sm">
                    Total Paid
                  </Text>
                  <Text className="text-[#10B981] font-extrabold text-2xl">
                    Rs. {selectedInvoice?.total_fee}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={handleDownloadInvoicePdf}
                disabled={exportingPdf}
                className="w-full bg-[#10B981] py-4 rounded-xl items-center active:opacity-90 mb-3"
              >
                {exportingPdf ? (
                  <ActivityIndicator color="#0B0F19" />
                ) : (
                  <Text className="text-[#0B0F19] font-extrabold text-base">
                    📄 Download / Share PDF Invoice
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setSelectedInvoice(null)}
                className="w-full bg-[#0B0F19] py-3.5 rounded-xl items-center border border-gray-700 mb-4"
              >
                <Text className="text-gray-300 font-bold text-sm">
                  Close Receipt
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
