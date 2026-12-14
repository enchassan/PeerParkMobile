import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import {
  activeDiscShadow,
  brand,
  motion,
  onBrand,
  radius,
  scrim,
  size,
  space,
  type,
} from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';

import {
  ArrowUpRight,
  CalendarRange,
  House,
  LogOut,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  UserRound,
} from 'lucide-react-native';

const lucideIcons = {
  home: House,
  bookings: CalendarRange,
  filters: SlidersHorizontal,
  profile: UserRound,
  add: Plus,
  search: Search,
  pin: MapPin,
  rating: Star,
  directions: ArrowUpRight,
  logout: LogOut,
} as const;

const nativeIcons = {
  close: { ios: 'xmark', android: 'close', web: 'close' },
  location: { ios: 'location', android: 'my_location', web: 'my_location' },
  route: {
    ios: 'arrow.triangle.turn.up.right.diamond',
    android: 'directions',
    web: 'directions',
  },
} satisfies Record<string, SymbolViewProps['name']>;

type ParkingIconName = keyof typeof lucideIcons | keyof typeof nativeIcons;

export function ParkingIcon({
  name,
  color,
  small = false,
}: {
  name: ParkingIconName;
  color?: string;
  small?: boolean;
}) {
  const colors = useParkingTheme();
  const dimension = small ? size.smallIcon : size.icon;
  const tint = color ?? colors.ink;
  if (name in lucideIcons) {
    const Icon = lucideIcons[name as keyof typeof lucideIcons];
    return (
      <Icon
        size={dimension}
        color={tint}
        strokeWidth={1.75}
        accessible={false}
        aria-hidden
      />
    );
  }

  return (
    <SymbolView
      name={nativeIcons[name as keyof typeof nativeIcons]}
      tintColor={tint}
      size={dimension}
      style={{ width: dimension, height: dimension }}
      accessible={false}
    />
  );
}

export function Page({
  children,
  dock = false,
}: {
  children: ReactNode;
  dock?: boolean;
}) {
  const colors = useParkingTheme();
  return (
    <SafeAreaView
      edges={
        dock ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']
      }
      style={[styles.page, { backgroundColor: colors.ground }]}
    >
      {children}
    </SafeAreaView>
  );
}

export function PageHeader({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  const colors = useParkingTheme();
  return (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.ink }]}
        >
          {title}
        </Text>
        {detail && (
          <Text style={[type.label, { color: colors.muted }]}>{detail}</Text>
        )}
      </View>
      {action}
    </View>
  );
}

export function LoadingPage({ label }: { label: string }) {
  const colors = useParkingTheme();
  return (
    <Page>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        style={styles.loading}
      >
        <ActivityIndicator color={colors.ink} />
        <Text style={[type.label, { color: colors.muted }]}>{label}</Text>
      </View>
    </Page>
  );
}

const statusTones = {
  success: 'success',
  warning: 'warning',
  error: 'danger',
  information: 'info',
  pending: 'warning',
  confirmed: 'success',
  active: 'info',
  completed: 'success',
  disabled: 'muted',
} as const;

export function StatusLabel({
  label,
  state,
}: {
  label: string;
  state: keyof typeof statusTones;
}) {
  const colors = useParkingTheme();
  const tone = statusTones[state];
  const background =
    tone === 'muted' ? colors.recessed : colors[`${tone}Surface`];
  return (
    <View style={[styles.status, { backgroundColor: background }]}>
      <Text style={[styles.statusText, { color: colors[tone] }]}>{label}</Text>
    </View>
  );
}

export function Field({
  label,
  style,
  ...props
}: TextInputProps & { label: string }) {
  const colors = useParkingTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.ink }]}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        onFocus={(event) => {
          setFocused(true);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          props.onBlur?.(event);
        }}
        placeholderTextColor={colors.muted}
        style={[
          styles.input,
          {
            color: colors.ink,
            backgroundColor: colors.surface,
            borderColor: focused ? colors.ink : colors.outline,
          },
          style,
        ]}
      />
    </View>
  );
}

function useReduceMotion() {
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduceMotion,
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return reduceMotion;
}

export function ParkingButton({
  label,
  onPress,
  secondary,
  busy,
  destructive,
  icon,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  busy?: boolean;
  destructive?: boolean;
  icon?: ParkingIconName;
}) {
  const colors = useParkingTheme();
  const fill = destructive
    ? colors.dangerSurface
    : secondary
      ? colors.recessed
      : brand;
  const ink = destructive ? colors.danger : secondary ? colors.ink : onBrand;
  const reduceMotion = useReduceMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const animatePress = (toValue: number) => {
    if (reduceMotion) return;
    Animated.timing(scale, {
      toValue,
      duration: motion.press,
      easing: motion.easeOut,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };
  return (
    <TouchableOpacity
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      onPressIn={() => animatePress(0.97)}
      onPressOut={() => animatePress(1)}
      style={[
        styles.button,
        {
          backgroundColor: fill,
          opacity: busy ? 0.55 : 1,
        },
      ]}
    >
      <Animated.View
        style={{ transform: [{ scale: reduceMotion ? 1 : scale }] }}
      >
        {busy ? (
          <ActivityIndicator color={ink} />
        ) : (
          <View style={styles.buttonContent}>
            {icon && <ParkingIcon name={icon} small color={ink} />}
            <Text style={[styles.buttonText, { color: ink }]}>{label}</Text>
          </View>
        )}
      </Animated.View>
    </TouchableOpacity>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  disabled,
  accent,
  busy,
}: {
  icon: ParkingIconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accent?: boolean;
  busy?: boolean;
}) {
  const colors = useParkingTheme();
  return (
    <TouchableOpacity
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={[
        styles.iconButton,
        accent && activeDiscShadow,
        {
          backgroundColor: accent ? brand : colors.recessed,
          opacity: disabled ? 0.48 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={accent ? onBrand : colors.ink} />
      ) : (
        <ParkingIcon
          name={icon}
          small={!accent}
          color={accent ? onBrand : colors.ink}
        />
      )}
    </TouchableOpacity>
  );
}

export function Sheet({
  title,
  visible,
  onClose,
  dismissible = true,
  children,
}: {
  title: string;
  visible: boolean;
  onClose: () => void;
  dismissible?: boolean;
  children: ReactNode;
}) {
  const colors = useParkingTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const close = () => {
    if (dismissible) onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          disabled={!dismissible}
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              paddingBottom: Math.max(insets.bottom, space.lg),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.outline }]} />
          <PageHeader
            title={title}
            action={
              <IconButton
                icon="close"
                label="Close sheet"
                disabled={!dismissible}
                onPress={close}
              />
            }
          />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetContent}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginBottom: space.lg,
  },
  headerCopy: { flex: 1, gap: space.xs },
  heading: { ...type.title, fontWeight: '700' },
  status: {
    alignSelf: 'flex-start',
    borderRadius: radius.small,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  statusText: { ...type.caption, fontWeight: '700' },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
  },
  field: { gap: space.xs },
  fieldLabel: { ...type.label, fontWeight: '600' },
  input: {
    ...type.body,
    minHeight: size.touch,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.control,
    borderWidth: 1,
  },
  button: {
    minHeight: size.touch,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.control,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonText: {
    flexShrink: 1,
    ...type.label,
    fontWeight: '700',
    textAlign: 'center',
  },
  iconButton: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: scrim },
  sheet: {
    maxHeight: '92%',
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingTop: space.sm,
    paddingHorizontal: space.page,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  handle: {
    height: 3,
    width: 32,
    borderRadius: radius.round,
    alignSelf: 'center',
    marginBottom: space.md,
  },
  sheetContent: { paddingBottom: space.sm },
});
