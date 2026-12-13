import { useState, type ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { radius, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';
import { ParkingIcon } from './parking-ui';

export type ParkingSpotSummaryData = {
  street_address: string;
  hourly_rate: number;
  spot_status: string;
  host_rating?: number | null;
  host_review_count?: number;
  host_id?: { full_name: string };
  spot_images?: string[];
};

export function ParkingSpotSummary({ spot, compact = false, action }: {
  spot: ParkingSpotSummaryData;
  compact?: boolean;
  action?: ReactNode;
}) {
  const colors = useParkingTheme();
  const rating = spot.host_rating;
  const reviews = spot.host_review_count;
  return (
    <View style={styles.summary}>
      <View style={styles.identityRow}>
        <View style={styles.identity}>
          <Text accessibilityRole={compact ? undefined : 'header'} numberOfLines={compact ? 2 : undefined}
            style={[styles.address, { color: colors.ink }]}>
            {spot.street_address}
          </Text>
          {!compact && (
            <View style={styles.rating}>
              {rating != null && <ParkingIcon name="rating" small color={colors.warning} />}
              <Text style={[type.caption, { color: rating != null ? colors.ink : colors.muted }]}>
                {rating != null
                  ? `${rating} / 5${reviews != null ? ` · ${reviews} ${reviews === 1 ? 'host review' : 'host reviews'}` : ''}`
                  : 'No host reviews yet'}
              </Text>
            </View>
          )}
        </View>
        {action}
      </View>
      <View style={styles.locationRow}>
        <View style={styles.location}>
          <View style={[styles.pin, { backgroundColor: colors.recessed }]}>
            <ParkingIcon name="pin" small color={colors.ink} />
          </View>
          <View style={styles.locationCopy}>
            {spot.host_id?.full_name ? (
              <Text style={[type.caption, { color: colors.ink }]}>Hosted by {spot.host_id.full_name}</Text>
            ) : (
              <Text style={[type.caption, { color: colors.muted }]}>Parking location</Text>
            )}
            {spot.spot_status === 'Approved' && (
              <Text style={[type.caption, { color: colors.success }]}>Approved listing</Text>
            )}
          </View>
        </View>
        <View style={[styles.rate, { backgroundColor: colors.recessed }]}>
          <Text style={[styles.label, { color: colors.ink }]}>Rs. {spot.hourly_rate}</Text>
          <Text style={[type.caption, { color: colors.muted }]}>/ hr</Text>
        </View>
      </View>
    </View>
  );
}

export function ParkingSpotPhotos({ images, height }: { images?: string[]; height: number }) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const colors = useParkingTheme();
  const photos = images?.filter(Boolean);
  if (!photos?.length) return null;

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.media, { height, backgroundColor: colors.recessed }]}
    >
      {width > 0 && (
        <ScrollView horizontal pagingEnabled={photos.length > 1} scrollEnabled={photos.length > 1}
          showsHorizontalScrollIndicator={false} nestedScrollEnabled
          onMomentumScrollEnd={({ nativeEvent }) => {
            setPage(Math.max(0, Math.min(photos.length - 1, Math.round(nativeEvent.contentOffset.x / width))));
          }}>
          {photos.map((url, index) => (
            <Image key={`${url}-${index}`} source={{ uri: url }} style={{ width, height }} resizeMode="cover"
              accessible accessibilityLabel={`Parking space photo ${index + 1} of ${photos.length}`} />
          ))}
        </ScrollView>
      )}
      {photos.length > 1 && (
        <View pointerEvents="none" style={[styles.photoCount, { backgroundColor: colors.surface }]}>
          <Text style={[type.caption, { color: colors.ink }]}>{page + 1} / {photos.length}</Text>
        </View>
      )}
    </View>
  );
}

export function BookingDuration({ hours, onChange }: { hours: number; onChange: (hours: number) => void }) {
  const colors = useParkingTheme();
  return (
    <View style={styles.duration}>
      <Text style={[styles.label, { color: colors.ink }]}>Duration</Text>
      <View style={styles.counter}>
        <DurationStep next={hours - 1} label="Decrease duration" symbol="−" onChange={onChange} />
        <Text style={[styles.label, styles.durationValue, { color: colors.ink }]}>{hours} hr</Text>
        <DurationStep next={hours + 1} label="Increase duration" symbol="+" onChange={onChange} />
      </View>
    </View>
  );
}

function DurationStep({ next, label, symbol, onChange }: {
  next: number; label: string; symbol: string; onChange: (hours: number) => void;
}) {
  const colors = useParkingTheme();
  const disabled = next < 1 || next > 12;
  return (
    <TouchableOpacity activeOpacity={0.72} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled }} disabled={disabled} onPress={() => onChange(next)}
      style={[styles.step, { backgroundColor: colors.recessed, opacity: disabled ? 0.48 : 1 }]}>
      <Text style={[type.body, { color: colors.ink }]}>{symbol}</Text>
    </TouchableOpacity>
  );
}

export function BookingEstimate({ total, window }: { total: number; window?: string }) {
  const colors = useParkingTheme();
  return (
    <View style={[styles.estimate, { backgroundColor: colors.recessed }]}>
      <View style={styles.estimateCopy}>
        <Text style={[styles.label, { color: colors.ink }]}>Estimated total</Text>
        {window && <Text style={[type.caption, { color: colors.muted }]}>{window}</Text>}
      </View>
      <Text style={[styles.amount, { color: colors.ink }]}>Rs. {total}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { gap: space.sm },
  identityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  identity: { flex: 1, gap: space.xxs },
  address: { ...type.body, fontSize: 20, lineHeight: 25, fontWeight: '700', letterSpacing: -0.35 },
  label: { ...type.label, fontWeight: '700' },
  rating: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  locationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' },
  location: { flex: 1, flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  locationCopy: { flex: 1 },
  pin: { width: space.section, height: space.section, borderRadius: radius.round, alignItems: 'center', justifyContent: 'center' },
  rate: {
    flexDirection: 'row', alignItems: 'baseline', gap: space.xs, flexShrink: 0, borderRadius: radius.control,
    paddingHorizontal: space.md, paddingVertical: space.xs,
  },
  photoCount: {
    position: 'absolute', bottom: space.sm, right: space.sm, borderRadius: radius.small,
    paddingHorizontal: space.sm, paddingVertical: space.xxs,
  },
  media: { overflow: 'hidden', borderRadius: radius.panel },
  duration: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  durationValue: { minWidth: space.section, textAlign: 'center' },
  step: { width: size.touch, height: size.touch, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  estimate: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center',
    gap: space.sm, borderRadius: radius.control, paddingHorizontal: space.md, paddingVertical: space.sm,
  },
  estimateCopy: { gap: space.xxs },
  amount: { ...type.body, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
