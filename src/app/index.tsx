import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { storage } from '../services/storage';
import api from '../services/api';

import { Field, LoadingPage, Page, PageHeader, ParkingButton } from '../components/parking-ui';
import { brand, onBrand, radius, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';

type AuthMode = 'login' | 'register';
type UserRole = 'Driver' | 'Host';

export default function AuthScreen() {
  const router = useRouter();
  const colors = useParkingTheme();

  // Mode and Role state
  const [mode, setMode] = useState<AuthMode>('login');
  const [role, setRole] = useState<UserRole>('Driver');
  const [loading, setLoading] = useState<boolean>(false);
  const [checkingSession, setCheckingSession] = useState<boolean>(true);

  // Form Fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [cnicNumber, setCnicNumber] = useState('');
  const [cnicFront, setCnicFront] = useState<{
    uri: string;
    base64: string;
  } | null>(null);
  const [cnicBack, setCnicBack] = useState<{
    uri: string;
    base64: string;
  } | null>(null);

  // 1. Auto-login check on mount
  useEffect(() => {
    const checkExistingSession = async () => {
      try {
        const token = await storage.getItem('userToken');
        const savedRole = await storage.getItem('userRole');

        if (token && savedRole) {
          if (savedRole === 'Host') {
            router.replace('/host' as any);
          } else {
            router.replace('/explore' as any);
          }
          return;
        }
      } catch (err) {
        console.warn('Session check skipped:', err);
      } finally {
        setCheckingSession(false);
      }
    };

    checkExistingSession();
  }, [router]);

  // Pick or capture CNIC front/back image
  const pickCnicImage = (side: 'front' | 'back') => {
    const launch = async (source: 'camera' | 'library') => {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!perm.granted) {
        Alert.alert(
          'Permission Required',
          `Please allow ${source === 'camera' ? 'camera' : 'photo library'} access to upload your CNIC.`,
        );
        return;
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              quality: 0.6,
              base64: true,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.6,
              base64: true,
            });

      if (!result.canceled && result.assets?.[0]?.base64) {
        const asset = result.assets[0];
        const mime = asset.mimeType || 'image/jpeg';
        const dataUri = `data:${mime};base64,${asset.base64}`;
        const picked = { uri: asset.uri, base64: dataUri };

        if (side === 'front') setCnicFront(picked);
        else setCnicBack(picked);
      }
    };

    if (Platform.OS === 'web') {
      launch('library');
      return;
    }

    Alert.alert(
      `Upload CNIC ${side === 'front' ? 'Front' : 'Back'}`,
      'Choose how to capture your CNIC image:',
      [
        { text: 'Take Photo', onPress: () => launch('camera') },
        { text: 'Choose from Gallery', onPress: () => launch('library') },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  // 2. Handle Login
  const handleLogin = async () => {
    if (!email.trim() || !password) {
      Alert.alert('Required Fields', 'Please enter your email and password.');
      return;
    }

    setLoading(true);
    try {
      const response = await api.post('/auth/login', {
        email: email.trim().toLowerCase(),
        password,
      });

      const { token, user } = response.data;
      if (token && user) {
        await storage.setItem('userToken', token);
        await storage.setItem('userRole', user.role);
        await storage.setItem('userData', JSON.stringify(user));

        if (user.role === 'Host') {
          router.replace('/host' as any);
        } else {
          router.replace('/explore' as any);
        }
      }
    } catch (error: any) {
      Alert.alert(
        'Sign In Failed',
        error.response?.data?.message ||
          'Unable to connect to the server. Please check your credentials and network.',
      );
    } finally {
      setLoading(false);
    }
  };

  // 3. Handle Registration
  const handleRegister = async () => {
    if (!fullName.trim() || !email.trim() || !phone.trim() || !password) {
      Alert.alert(
        'Missing Fields',
        'Please fill in all required registration fields.',
      );
      return;
    }

    if (role === 'Host') {
      if (!cnicNumber.trim()) {
        Alert.alert(
          'CNIC Required',
          'Hosts must provide a valid CNIC for verification.',
        );
        return;
      }
      if (!cnicFront || !cnicBack) {
        Alert.alert(
          'CNIC Photos Required',
          'Please upload both the front and back photos of your CNIC.',
        );
        return;
      }
    }

    setLoading(true);
    try {
      const payload: any = {
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        phone_number: phone.trim(),
        role,
      };

      if (role === 'Host' && cnicFront && cnicBack) {
        const [frontRes, backRes] = await Promise.all([
          api.post('/upload/image', {
            image: cnicFront.base64,
            folder: 'peerpark/cnic',
          }),
          api.post('/upload/image', {
            image: cnicBack.base64,
            folder: 'peerpark/cnic',
          }),
        ]);

        payload.cnic_matrix = {
          cnic_number: cnicNumber.trim(),
          cnic_front_url: frontRes.data.url,
          cnic_back_url: backRes.data.url,
        };
      }

      const response = await api.post('/auth/register', payload);
      const { token, user } = response.data;

      if (token && user) {
        await storage.setItem('userToken', token);
        await storage.setItem('userRole', user.role || role);
        await storage.setItem('userData', JSON.stringify(user));

        Alert.alert(
          'Account Created',
          role === 'Host'
            ? 'Host account registered! Your CNIC has been submitted for admin verification.'
            : 'Driver account registered! Welcome to PeerPark.',
          [
            {
              text: 'Continue',
              onPress: () => {
                if (role === 'Host') {
                  router.replace('/host' as any);
                } else {
                  router.replace('/explore' as any);
                }
              },
            },
          ],
        );
      }
    } catch (error: any) {
      Alert.alert(
        'Registration Failed',
        error.response?.data?.message ||
          'Unable to create account. Please check your details and try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  if (checkingSession) return <LoadingPage label="Opening PeerPark" />;

  const registering = mode === 'register';
  return (
    <Page>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <View style={styles.brandLockup}>
              <View style={styles.parkingMark}>
                <Text style={styles.parkingLetter}>P</Text>
              </View>
              <Text style={[styles.wordmark, { color: colors.ink }]}>PeerPark</Text>
            </View>
            <PageHeader
              title={registering ? 'Create your account' : 'Welcome to PeerPark'}
              detail={registering
                ? 'Find a place to park or list your own space.'
                : 'Find and book parking across Lahore.'}
            />

            <View accessibilityRole="tablist" style={[styles.modeBar, { backgroundColor: colors.recessed }]}>
              {(['login', 'register'] as const).map((option) => {
                const selected = mode === option;
                return (
                  <TouchableOpacity activeOpacity={0.72}
                    key={option}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => setMode(option)}
                    style={[
                      styles.modeTab,
                      { backgroundColor: selected ? colors.surface : 'transparent' },
                    ]}
                  >
                    <Text style={[styles.label, { color: selected ? colors.ink : colors.muted }]}>
                      {option === 'login' ? 'Sign in' : 'Register'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.form}>
              {registering && (
                <>
                  <View style={styles.roleGroup}>
                    <Text style={[styles.label, { color: colors.ink }]}>How will you use PeerPark?</Text>
                    <View accessibilityRole="radiogroup" style={styles.columns}>
                      {(['Driver', 'Host'] as const).map((option) => {
                        const selected = role === option;
                        return (
                          <TouchableOpacity activeOpacity={0.72}
                            key={option}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: selected }}
                            accessibilityLabel={option}
                            onPress={() => setRole(option)}
                            style={[styles.role, {
                              backgroundColor: selected ? brand : colors.surface,
                              borderColor: selected ? onBrand : colors.outline,
                            }]}
                          >
                            <Text style={[styles.label, { color: selected ? onBrand : colors.ink }]}>{option}</Text>
                            <Text style={[type.caption, { color: selected ? onBrand : colors.muted }]}>
                              {option === 'Driver' ? 'Book parking' : 'List your space'}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  <Field label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" />
                </>
              )}
              <Field
                label="Email address"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
              />
              {registering && (
                <Field label="Phone number" value={phone} onChangeText={setPhone}
                  keyboardType="phone-pad" autoComplete="tel" placeholder="+92" />
              )}
              {registering && role === 'Host' && (
                <>
                  <Field label="CNIC number" value={cnicNumber} onChangeText={setCnicNumber}
                    keyboardType="numbers-and-punctuation" placeholder="XXXXX-XXXXXXX-X" />
                  <View style={styles.roleGroup}>
                    <Text style={[styles.label, { color: colors.ink }]}>CNIC photos</Text>
                    <Text style={[type.caption, { color: colors.muted }]}>Upload both sides for host verification.</Text>
                    <View style={styles.columns}>
                      {(['front', 'back'] as const).map((side) => {
                        const photo = side === 'front' ? cnicFront : cnicBack;
                        return (
                          <TouchableOpacity activeOpacity={0.72}
                            key={side}
                            accessibilityRole="button"
                            accessibilityLabel={`${photo ? 'Replace' : 'Upload'} CNIC ${side}`}
                            onPress={() => pickCnicImage(side)}
                            style={[styles.upload, {
                              borderColor: colors.outline, backgroundColor: colors.surface,
                            }]}
                          >
                            {photo
                              ? <Image source={{ uri: photo.uri }} style={styles.uploadImage} resizeMode="cover" />
                              : <Text style={[styles.label, { color: colors.ink }]}>Add {side}</Text>}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                </>
              )}
              <Field label="Password" value={password} onChangeText={setPassword}
                autoCapitalize="none" autoComplete={registering ? 'new-password' : 'current-password'} secureTextEntry />
              <ParkingButton
                label={registering ? `Create ${role.toLowerCase()} account` : 'Sign in'}
                onPress={registering ? handleRegister : handleLogin}
                busy={loading}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: space.page, paddingVertical: space.xl },
  content: { width: '100%', maxWidth: 460, alignSelf: 'center' },
  brandLockup: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.section },
  parkingMark: {
    width: 36, height: 36, borderRadius: radius.small, alignItems: 'center',
    justifyContent: 'center', backgroundColor: brand,
  },
  parkingLetter: { ...type.body, color: onBrand, fontWeight: '800' },
  wordmark: { ...type.body, fontWeight: '800' },
  modeBar: { flexDirection: 'row', gap: space.xs, padding: space.xs, borderRadius: radius.panel, marginBottom: space.xl },
  modeTab: { flex: 1, minHeight: size.touch, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  label: { ...type.label, fontWeight: '700' },
  columns: { flexDirection: 'row', gap: space.sm },
  roleGroup: { gap: space.sm },
  role: { flex: 1, gap: space.xs, borderWidth: 1, borderRadius: radius.panel, padding: space.md },
  upload: {
    flex: 1, height: 76, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.control,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  uploadImage: { width: '100%', height: '100%' },
  form: { gap: space.lg },
});
