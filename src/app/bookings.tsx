import React, { useState, useEffect, useCallback } from 'react';
import { connectSocket } from '../services/socket';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  RefreshControl,
  Platform,
  Linking,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { storage } from '../services/storage';
import api from '../services/api';
import { Field, LoadingPage, Page, PageHeader, Sheet, StatusLabel } from '../components/parking-ui';
import { RoleDock } from '../components/role-dock';
import { onBrand, space } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';

import { exportBookingInvoicePdf } from '../utils/invoicePdf';

type TabType = 'pending' | 'confirmed' | 'active' | 'completed';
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
  const colors = useParkingTheme();

  const { tab: requestedTab } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<TabType>(requestedTab === 'pending' ? 'pending' : 'confirmed');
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
    void Promise.resolve().then(loadBookings);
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
      setTab('confirmed');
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
      setTab('active');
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

  const activeList = bookings.filter((booking) => booking.booking_status === 'Active_Parking');
  const confirmedList = bookings.filter((booking) =>
    ['Awaiting_Payment', 'Confirmed'].includes(booking.booking_status),
  );
  const currentList = tab === 'confirmed' ? confirmedList : activeList;
  const pendingList = bookings.filter((b) => b.booking_status === 'Pending');
  const completedList = bookings.filter((b) =>
    ['Completed', 'Declined', 'Cancelled', 'Expired'].includes(
      b.booking_status,
    ),
  );

  if (loading) return <LoadingPage label="Loading your bookings" />;

  return (
    <Page dock>
      <View className="flex-1 px-5 pt-4">
        <PageHeader title="My bookings" />

        {/* Tab Switcher */}
        <View accessibilityRole="tablist" className="flex-row bg-recessed dark:bg-recessed-night p-1 rounded-panel mb-4">
          {(['pending', 'confirmed', 'active', 'completed'] as const).map((t) => (
            <TouchableOpacity accessibilityRole="tab" accessibilityState={{ selected: tab === t }}
              key={t}
              onPress={() => setTab(t)}
              className={`flex-1 min-h-12 px-1 py-2 rounded-control items-center justify-center ${
                tab === t ? 'bg-surface dark:bg-surface-night' : ''
              }`}
            >
              <Text
                className={`text-caption font-bold capitalize text-center ${
                  tab === t ? 'text-ink dark:text-ink-night' : 'text-muted dark:text-muted-night'
                }`}
              >
                {t}

              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Content List */}
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: space.lg }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.ink}
            />
          }
        >
          {/* TAB 1: ACTIVE & AWAITING PAYMENT */}
          {(tab === 'active' || tab === 'confirmed') && (
            <View className="gap-4">
              {currentList.length === 0 ? (
                <View className="bg-surface dark:bg-surface-night p-8 rounded-panel border border-line dark:border-line-night items-center">
                  <Text className="text-muted dark:text-muted-night text-label">
                    {tab === 'confirmed' ? 'No bookings awaiting payment or check-in.' : 'You have no active parking sessions.'}
                  </Text>
                  <TouchableOpacity accessibilityRole="button"
                    onPress={() => router.dismissTo('/explore')}
                    className="mt-4 bg-brand px-5 py-2.5 rounded-control"
                  >
                    <Text className="text-onbrand font-bold text-caption">
                      Find Parking on Map
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                currentList.map((b) => {
                  const isAwaitingPayment =
                    b.booking_status === 'Awaiting_Payment';
                  const isParkingNow = b.booking_status === 'Active_Parking';

                  return (
                    <View
                      key={b._id}
                      className="bg-surface dark:bg-surface-night p-5 rounded-panel border border-line dark:border-line-night"
                    >
                      <View className="flex-row flex-wrap items-center justify-between gap-2 mb-3">
                        <StatusLabel
                          state={isAwaitingPayment ? 'pending' : isParkingNow ? 'active' : 'confirmed'}
                          label={isAwaitingPayment ? 'Payment due' : isParkingNow ? 'Parking active' : 'Confirmed · Escrow held'}
                        />

                        <Text className="text-ink dark:text-ink-night font-extrabold text-label">
                          Rs. {b.total_fee}
                        </Text>
                      </View>

                      <Text className="text-ink dark:text-ink-night text-lg font-bold">
                        {b.spot_id?.street_address || 'Designated Parking Spot'}
                      </Text>

                      <View className="flex-row items-center justify-between mt-1">
                        <Text className="text-muted dark:text-muted-night text-caption flex-1 pr-2">
                          Host: {b.host_id?.full_name || 'Verified Host'} •{' '}
                          {b.host_id?.phone_number || 'N/A'}
                        </Text>
                        {!!b.host_id?.phone_number && (
                          <TouchableOpacity accessibilityRole="button"
                            onPress={() =>
                              handleCallPhone(b.host_id?.phone_number)
                            }
                            className="bg-recessed dark:bg-recessed-night px-3 min-h-12 justify-center rounded-control border border-outline dark:border-outline-night"
                          >
                            <Text className="text-ink dark:text-ink-night text-caption font-bold">
                              Call
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {b.spot_id?.special_instructions ? (
                        <Text className="text-muted dark:text-muted-night text-caption mt-1.5 bg-ground dark:bg-ground-night p-2.5 rounded-control border border-line dark:border-line-night">
                          {b.spot_id.special_instructions}
                        </Text>
                      ) : null}

                      {/* Live Ticking Timer Display */}
                      {isParkingNow && (
                        <View className="my-5 bg-ground dark:bg-ground-night py-5 px-4 rounded-panel border border-line dark:border-line-night items-center">
                          <Text className="text-muted dark:text-muted-night text-caption font-semibold mb-1">
                            Time parked
                          </Text>
                          <Text className="text-3xl font-bold text-ink dark:text-ink-night" style={{ fontVariant: ['tabular-nums'] }}>
                            {formatTimer(secondsElapsed)}
                          </Text>
                        </View>
                      )}

                      {/* Action Triggers */}
                      <View className="mt-4 pt-4 border-t border-line dark:border-line-night flex-row flex-wrap gap-2">
                        {isAwaitingPayment ? (
                          <>
                            <TouchableOpacity accessibilityRole="button"
                              onPress={() => setPayModalBooking(b)}
                              className="flex-1 bg-brand py-3.5 rounded-control items-center"
                            >
                              <Text className="text-onbrand font-extrabold text-label">
                                Authorize payment
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button"
                              onPress={() => handleCancelBooking(b._id)}
                              className="bg-dangerSurface dark:bg-dangerSurface-night px-3.5 py-3.5 rounded-control items-center border border-line dark:border-line-night"
                            >
                              <Text className="text-danger dark:text-danger-night font-bold text-label">
                                Cancel
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : !isParkingNow ? (
                          <>
                            <TouchableOpacity accessibilityRole="button"
                              onPress={() => handleGetDirections(b)}
                              className="bg-ground dark:bg-ground-night px-3.5 py-3.5 rounded-control items-center border border-outline dark:border-outline-night"
                            >
                              <Text className="text-ink dark:text-ink-night font-bold text-label">
                                Directions
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button"
                              onPress={() => handleCheckIn(b._id)}
                              className="flex-1 bg-brand py-3.5 rounded-control items-center"
                            >
                              <Text className="text-onbrand font-bold text-label">
                                Check-In
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button"
                              onPress={() => handleCancelBooking(b._id)}
                              className="bg-dangerSurface dark:bg-dangerSurface-night px-3.5 py-3.5 rounded-control items-center border border-line dark:border-line-night"
                            >
                              <Text className="text-danger dark:text-danger-night font-bold text-label">
                                Cancel
                              </Text>
                            </TouchableOpacity>
                          </>
                        ) : (
                          <TouchableOpacity accessibilityRole="button"
                            onPress={() => handleCheckOut(b)}
                            className="flex-1 bg-dangerSurface dark:bg-dangerSurface-night py-3.5 rounded-control items-center"
                          >
                            <Text className="text-danger dark:text-danger-night font-bold text-label">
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
            <View className="gap-4">
              {pendingList.length === 0 ? (
                <View className="bg-surface dark:bg-surface-night p-8 rounded-panel border border-line dark:border-line-night items-center">
                  <Text className="text-muted dark:text-muted-night text-label">
                    No pending requests awaiting approval.
                  </Text>
                </View>
              ) : (
                pendingList.map((b) => (
                  <View
                    key={b._id}
                    className="bg-surface dark:bg-surface-night p-5 rounded-panel border border-line dark:border-line-night"
                  >
                    <View className="flex-row items-center justify-between mb-2">
                      <Text className="text-warning dark:text-warning-night text-caption font-bold tracking-wider">
                        Awaiting Host Approval
                      </Text>
                      <Text className="text-ink dark:text-ink-night font-bold text-label">
                        Rs. {b.total_fee}
                      </Text>
                    </View>

                    <Text className="text-ink dark:text-ink-night text-base font-bold">
                      {b.spot_id?.street_address || 'Requested Driveway'}
                    </Text>
                    <Text className="text-muted dark:text-muted-night text-caption mt-1">
                      Rate: Rs. {b.spot_id?.hourly_rate || '150'}/hr
                    </Text>

                    <View className="mt-4 bg-ground dark:bg-ground-night p-3 rounded-control border border-line dark:border-line-night flex-row justify-between">
                      <Text className="text-muted dark:text-muted-night text-caption">
                        Requested At:
                      </Text>
                      <Text className="text-muted dark:text-muted-night text-caption font-semibold">
                        {new Date(b.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>

                    <TouchableOpacity accessibilityRole="button"
                      onPress={() => handleCancelBooking(b._id)}
                      className="mt-3 bg-dangerSurface dark:bg-dangerSurface-night py-2.5 rounded-control items-center border border-line dark:border-line-night"
                    >
                      <Text className="text-danger dark:text-danger-night font-bold text-caption">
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
            <View className="gap-4">
              {completedList.length === 0 ? (
                <View className="bg-surface dark:bg-surface-night p-8 rounded-panel border border-line dark:border-line-night items-center">
                  <Text className="text-muted dark:text-muted-night text-label">
                    No completed bookings yet.
                  </Text>
                </View>
              ) : (
                completedList.map((b) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={b._id}
                    onPress={() => {
                      if (b.booking_status === 'Completed')
                        setSelectedInvoice(b);
                    }}
                    accessibilityLabel={b.booking_status === 'Completed' ? 'View parking receipt' : undefined}
                    disabled={b.booking_status !== 'Completed'}
                    activeOpacity={0.8}
                    className="bg-surface dark:bg-surface-night p-5 rounded-panel border border-line dark:border-line-night active:border-outline dark:active:border-outline-night"
                  >
                    <View className="flex-row items-start justify-between">
                      <View className="flex-1 pr-3">
                        <Text className="text-ink dark:text-ink-night font-bold text-label">
                          {b.spot_id?.street_address || 'Parking Location'}
                        </Text>
                        <Text className="text-muted dark:text-muted-night text-caption mt-1">
                          {new Date(b.createdAt).toLocaleDateString()} •{' '}
                          {b.booking_status === 'Completed'
                            ? b.payment_gateway || 'Completed'
                            : b.booking_status}
                        </Text>
                        {b.booking_status === 'Completed' && (
                          <Text className="text-ink dark:text-ink-night text-caption font-semibold mt-2">
                            View receipt and invoice
                          </Text>
                        )}
                        {!!b.review_comment && (
                          <Text
                            className="text-muted dark:text-muted-night text-caption italic mt-1.5"
                            numberOfLines={2}
                          >
                            {b.review_comment}
                          </Text>
                        )}
                      </View>
                      <View className="items-end">
                        <Text
                          className={`font-extrabold text-base ${
                            b.booking_status === 'Completed'
                              ? 'text-ink dark:text-ink-night'
                              : 'text-muted dark:text-muted-night'
                          }`}
                        >
                          Rs. {b.total_fee}
                        </Text>
                        {b.booking_status === 'Completed' && !!b.rating && (
                          <View className="flex-row items-center gap-1 mt-1">
                            <Text className="text-warning dark:text-warning-night text-caption font-bold">
                              {b.rating} / 5
                            </Text>
                          </View>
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

      <RoleDock role="Driver" current="bookings" />

      {/* 6. M-Wallet Escrow Authorization Modal (FR-14 / FR-15) */}
      <Sheet visible={!!payModalBooking} title="Authorize wallet payment" dismissible={!authorizingEscrow} onClose={() => setPayModalBooking(null)}>
        <View className="bg-ground dark:bg-ground-night p-4 rounded-panel border border-line dark:border-line-night mb-4 flex-row justify-between items-center">
          <View className="flex-1 pr-2">
            <Text className="text-muted dark:text-muted-night text-caption">Parking Spot</Text>
            <Text
              className="text-ink dark:text-ink-night text-label font-bold"
              numberOfLines={1}
            >
              {payModalBooking?.spot_id?.street_address}
            </Text>
          </View>
          <View className="items-end">
            <Text className="text-muted dark:text-muted-night text-caption">Escrow Amount</Text>
            <Text className="text-ink dark:text-ink-night text-xl font-extrabold">
              Rs. {payModalBooking?.total_fee}
            </Text>
          </View>
        </View>

        <Text className="text-muted dark:text-muted-night text-caption font-semibold mb-2">
          Select Mobile Wallet
        </Text>
        <View className="flex-row gap-3 mb-4">
          {(['JazzCash', 'EasyPaisa'] as PaymentGateway[]).map((gw) => (
            <TouchableOpacity accessibilityRole="button"
              key={gw}
              onPress={() => setPayGateway(gw)}
                  accessibilityState={{ selected: payGateway === gw }}
              className={`flex-1 py-3 rounded-control items-center border ${
                payGateway === gw
                  ? 'border-outline dark:border-outline-night bg-recessed dark:bg-recessed-night'
                  : 'border-line dark:border-line-night bg-ground dark:bg-ground-night'
              }`}
            >
              <Text
                className={`font-bold text-label ${
                  payGateway === gw ? 'text-ink dark:text-ink-night' : 'text-muted dark:text-muted-night'
                }`}
              >
                {gw}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View className="gap-3 mb-4">
          <Field
            label={`${payGateway} account number`}
            value={walletNumber}
            onChangeText={setWalletNumber}
            placeholder="03XXXXXXXXX"
            keyboardType="phone-pad"
          />
          <Field
            label="Account M-PIN (4 to 5 digits)"
            value={mpin}
            onChangeText={setMpin}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={5}
          />
        </View>

        <Text className="text-muted dark:text-muted-night text-caption mb-4">
          Funds are held securely in PeerPark Escrow and released to the
          host only after you Check-Out.
        </Text>

        <TouchableOpacity accessibilityRole="button"
          onPress={handleAuthorizeEscrow}
          disabled={authorizingEscrow}
          className="w-full bg-brand py-4 rounded-control items-center disabled:opacity-50"
        >
          {authorizingEscrow ? (
            <ActivityIndicator color={onBrand} />
          ) : (
            <Text className="text-onbrand font-extrabold text-base">
              Authorize &amp; Lock Escrow (Rs. {payModalBooking?.total_fee})
            </Text>
          )}
        </TouchableOpacity>
      </Sheet>

      {/* 7. Checkout & Rating Modal */}
      <Sheet visible={showCheckoutModal} title="Review checkout" dismissible={!processingPayment} onClose={() => setShowCheckoutModal(false)}>
        <View className="bg-ground dark:bg-ground-night p-4 rounded-panel border border-line dark:border-line-night mb-5">
          <Text className="text-ink dark:text-ink-night text-label font-semibold mb-3">
            Escrow Settlement Summary
          </Text>

          <View className="flex-row justify-between mb-2">
            <Text className="text-muted dark:text-muted-night text-caption">Hourly Rate</Text>
            <Text className="text-muted dark:text-muted-night text-caption font-semibold">
              Rs. {checkoutBooking?.spot_id?.hourly_rate || 150}/hr
            </Text>
          </View>

          {(checkoutBooking?.overstay_fee ?? 0) > 0 && (
            <View className="flex-row justify-between mb-2 bg-warningSurface dark:bg-warningSurface-night p-2 rounded-lg border border-line dark:border-line-night">
              <Text className="text-warning dark:text-warning-night text-caption font-semibold">
                Overstay ({checkoutBooking?.overstay_hours} hr @ Rs.
                100/hr)
              </Text>
              <Text className="text-warning dark:text-warning-night text-caption font-bold">
                + Rs. {checkoutBooking?.overstay_fee}
              </Text>
            </View>
          )}

          <View className="flex-row justify-between pt-3 border-t border-line dark:border-line-night items-baseline">
            <Text className="text-ink dark:text-ink-night font-bold text-label">
              Final Settlement
            </Text>
            <Text className="text-ink dark:text-ink-night font-extrabold text-2xl">
              Rs. {checkoutBooking?.total_fee || 0}
            </Text>
          </View>
        </View>

        <View className="items-center mb-5">
          <Text className="text-muted dark:text-muted-night text-caption mb-2">
            Rate your Host ({rating} Stars)
          </Text>
          <View className="flex-row gap-3">
            {[1, 2, 3, 4, 5].map((star) => (
              <TouchableOpacity accessibilityRole="button" key={star} accessibilityLabel={`Rate ${star} out of 5`} accessibilityState={{ selected: star === rating }} className="min-w-12 min-h-12 items-center justify-center" onPress={() => setRating(star)}>
                <Text
                  className={`text-2xl ${star <= rating ? 'text-warning dark:text-warning-night' : 'text-muted dark:text-muted-night'}`}
                >
                  ★
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View className="mb-5">
          <Field
            label="Parking feedback (optional)"
            value={reviewComment}
            onChangeText={setReviewComment}
            multiline
            maxLength={250}
            style={{ minHeight: 64, textAlignVertical: 'top' }}
          />
        </View>

        <TouchableOpacity accessibilityRole="button"
          onPress={handleConfirmCheckout}
          disabled={processingPayment}
          className="w-full bg-brand py-4 rounded-control items-center active:opacity-90 disabled:opacity-50"
        >
          {processingPayment ? (
            <ActivityIndicator color={onBrand} />
          ) : (
            <Text className="text-onbrand font-extrabold text-base">
              Complete Check-Out &amp; Release Escrow
            </Text>
          )}
        </TouchableOpacity>
      </Sheet>

      {/* 8. Official Digital Invoice Modal (FR-16) */}
      <Sheet visible={!!selectedInvoice} title="Parking receipt" dismissible={!exportingPdf} onClose={() => setSelectedInvoice(null)}>
          <View className="items-center pb-4 border-b border-line dark:border-line-night mb-4">
            <Text className="text-muted dark:text-muted-night text-caption mt-1">
              Txn ID:{' '}
              {selectedInvoice?.transaction_id ||
                `INV-${selectedInvoice?._id.slice(-6).toUpperCase()}`}
            </Text>

            <View className="mt-2">
              <StatusLabel label="Paid · Escrow disbursed" state="completed" />
            </View>
          </View>

          <View className="bg-ground dark:bg-ground-night p-4 rounded-panel border border-line dark:border-line-night mb-4 gap-2">
            <View className="flex-row justify-between">
              <Text className="text-muted dark:text-muted-night text-caption">Parking Space</Text>
              <Text
                className="text-ink dark:text-ink-night text-caption font-bold flex-1 text-right ml-2"
                numberOfLines={1}
              >
                {selectedInvoice?.spot_id?.street_address}
              </Text>
            </View>

            <View className="flex-row justify-between">
              <Text className="text-muted dark:text-muted-night text-caption">Host</Text>
              <Text className="text-muted dark:text-muted-night text-caption font-semibold">
                {selectedInvoice?.host_id?.full_name || 'Verified Resident'}
              </Text>
            </View>

            <View className="flex-row justify-between">
              <Text className="text-muted dark:text-muted-night text-caption">Date</Text>
              <Text className="text-muted dark:text-muted-night text-caption font-semibold">
                {selectedInvoice
                  ? new Date(selectedInvoice.createdAt).toLocaleDateString()
                  : ''}
              </Text>
            </View>

            <View className="flex-row justify-between">
              <Text className="text-muted dark:text-muted-night text-caption">Payment Method</Text>
              <Text className="text-ink dark:text-ink-night text-caption font-bold">
                {selectedInvoice?.payment_gateway ? `${selectedInvoice.payment_gateway} M-Wallet` : 'Wallet'}
              </Text>
            </View>
          </View>

          <View className="bg-ground dark:bg-ground-night p-4 rounded-panel border border-line dark:border-line-night mb-6">
            <Text className="text-muted dark:text-muted-night text-caption font-semibold mb-3">
              Itemized Fee Breakdown
            </Text>

            <View className="flex-row justify-between mb-2">
              <Text className="text-muted dark:text-muted-night text-caption">Hourly Rate</Text>
              <Text className="text-muted dark:text-muted-night text-caption font-semibold">
                Rs. {selectedInvoice?.spot_id?.hourly_rate || 150}/hr
              </Text>
            </View>

            {(selectedInvoice?.overstay_fee ?? 0) > 0 ? (
              <View className="flex-row justify-between mb-2">
                <Text className="text-warning dark:text-warning-night text-caption">
                  Overstay Penalty ({selectedInvoice?.overstay_hours} hr @
                  Rs. 100/hr)
                </Text>
                <Text className="text-warning dark:text-warning-night text-caption font-bold">
                  + Rs. {selectedInvoice?.overstay_fee}
                </Text>
              </View>
            ) : (
              <View className="flex-row justify-between mb-2">
                <Text className="text-muted dark:text-muted-night text-caption">
                  Overstay Surcharge
                </Text>
                <Text className="text-success dark:text-success-night text-caption font-semibold">
                  Rs. 0 (On Time)
                </Text>
              </View>
            )}

            <View className="flex-row justify-between pt-3 border-t border-line dark:border-line-night items-baseline">
              <Text className="text-ink dark:text-ink-night font-bold text-label">
                Total Paid
              </Text>
              <Text className="text-ink dark:text-ink-night font-extrabold text-2xl">
                Rs. {selectedInvoice?.total_fee}
              </Text>
            </View>
          </View>

          <TouchableOpacity accessibilityRole="button"
            onPress={handleDownloadInvoicePdf}
            disabled={exportingPdf}
            className="w-full bg-brand py-4 rounded-control items-center active:opacity-90 mb-3 disabled:opacity-50"
          >
            {exportingPdf ? (
              <ActivityIndicator color={onBrand} />
            ) : (
              <Text className="text-onbrand font-extrabold text-base">
                Download / Share PDF Invoice
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity accessibilityRole="button"
            onPress={() => setSelectedInvoice(null)}
            className="w-full bg-ground dark:bg-ground-night py-3.5 rounded-control items-center border border-line dark:border-line-night mb-4"
          >
            <Text className="text-muted dark:text-muted-night font-bold text-label">
              Close Receipt
            </Text>
          </TouchableOpacity>
      </Sheet>
    </Page>
  );
}
