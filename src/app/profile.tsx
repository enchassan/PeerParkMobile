import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { disconnectSocket } from '../services/socket';
import { storage } from '../services/storage';
import api from '../services/api';

import { Field, LoadingPage, Page, PageHeader, ParkingButton, ParkingIcon } from '../components/parking-ui';
import { useParkingFilters } from '../components/parking-filters';
import { RoleDock } from '../components/role-dock';
import { radius, size, space, type } from '../constants/parking';
import { useParkingTheme } from '../hooks/use-parking-theme';

export default function ProfileScreen() {
  const router = useRouter();
  const colors = useParkingTheme();
  const { reset: resetFilters } = useParkingFilters();
  const [storedRole, setStoredRole] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState<any>(null);

  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    (async () => {
      try {
        setStoredRole(await storage.getItem('userRole'));
        const res = await api.get('/auth/me');
        const profile = res.data?.user;
        if (profile) {
          setUser(profile);
          setFullName(profile.full_name || '');
          setPhoneNumber(profile.phone_number || '');
          await storage.setItem('userData', JSON.stringify(profile));
        }
      } catch {
        const cached = await storage.getItem('userData');
        if (cached) {
          const parsed = JSON.parse(cached);
          setUser(parsed);
          setFullName(parsed.full_name || '');
          setPhoneNumber(parsed.phone_number || '');
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSaveProfile = async () => {
    if (!fullName.trim() || !phoneNumber.trim()) {
      Alert.alert('Required Fields', 'Name and phone number cannot be empty.');
      return;
    }

    setSaving(true);
    try {
      const payload: any = {
        full_name: fullName.trim(),
        phone_number: phoneNumber.trim(),
      };

      if (newPassword.trim()) {
        payload.current_password = currentPassword;
        payload.new_password = newPassword.trim();
      }

      const res = await api.patch('/auth/profile', payload);
      if (res.data?.user) {
        setUser(res.data.user);
        await storage.setItem('userData', JSON.stringify(res.data.user));
      }
      setCurrentPassword('');
      setNewPassword('');
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (error: any) {
      Alert.alert(
        'Update Failed',
        error.response?.data?.message || 'Could not update profile.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    disconnectSocket();
    await storage.deleteItem('userToken');
    await storage.deleteItem('userRole');
    await storage.deleteItem('userData');
    resetFilters();
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
  };

  if (loading) return <LoadingPage label="Loading your profile" />;

  const host = (user?.role ?? storedRole) === 'Host';
  return (
    <Page dock>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
          <View style={styles.content}>
            <PageHeader title={host ? 'Host profile' : 'Driver profile'} />
            <View style={[styles.identity, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <View style={[styles.avatar, { backgroundColor: colors.recessed }]}>
                <ParkingIcon name="profile" />
              </View>
              <View style={styles.identityCopy}>
                <Text style={[styles.name, { color: colors.ink }]}>{user?.full_name || 'Your account'}</Text>
                {user?.email && <Text style={[type.label, { color: colors.muted }]}>{user.email}</Text>}
                {host && user && (
                  <Text style={[styles.caption, { color: user.is_profile_verified ? colors.success : colors.warning }]}>
                    {user.is_profile_verified ? 'CNIC verified' : 'CNIC verification pending'}
                  </Text>
                )}
              </View>
            </View>
            {!!user?.cnic_matrix?.cnic_number && (
              <Text style={[type.caption, { color: colors.muted }]}>CNIC {user.cnic_matrix.cnic_number}</Text>
            )}
            <View style={styles.group}>
              <Text accessibilityRole="header" style={[styles.name, { color: colors.ink }]}>Contact details</Text>
              <Field label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" />
              <Field label="Phone number" value={phoneNumber} onChangeText={setPhoneNumber}
                autoComplete="tel" keyboardType="phone-pad" />
            </View>
            <View style={[styles.group, styles.password, { borderColor: colors.line }]}>
              <Text accessibilityRole="header" style={[styles.name, { color: colors.ink }]}>Change password</Text>
              <Text style={[type.caption, { color: colors.muted }]}>Optional. Use at least six characters for your new password.</Text>
              <Field label="Current password" value={currentPassword} onChangeText={setCurrentPassword}
                autoComplete="current-password" secureTextEntry />
              <Field label="New password" value={newPassword} onChangeText={setNewPassword}
                autoComplete="new-password" secureTextEntry />
            </View>
            <ParkingButton label="Save changes" onPress={handleSaveProfile} busy={saving} />
            <ParkingButton label="Sign out" onPress={handleLogout} destructive icon="logout" />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <RoleDock role={host ? 'Host' : 'Driver'} current="profile" />
    </Page>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { paddingHorizontal: space.page, paddingVertical: space.lg },
  content: { alignSelf: 'center', width: '100%', maxWidth: 560, gap: space.lg },
  identity: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg,
    borderWidth: 1, borderRadius: radius.panel,
  },
  avatar: { width: size.touch, height: size.touch, borderRadius: radius.round, alignItems: 'center', justifyContent: 'center' },
  identityCopy: { flex: 1, gap: space.xxs },
  name: { ...type.body, fontWeight: '700' },
  caption: { ...type.caption, fontWeight: '600' },
  group: { gap: space.md },
  password: { borderTopWidth: size.line, paddingTop: space.lg },
});
