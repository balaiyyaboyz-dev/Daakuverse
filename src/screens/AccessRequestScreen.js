import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, Platform, ScrollView } from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { NeonText } from '../components';
import relayService from '../services/publicRelayService';
import { verifyOwnerCode } from '../security/ownerCode';

export default function AccessRequestScreen({
  route,
  deviceApproved: deviceApprovedProp,
  deviceProfile: deviceProfileProp,
  onDeviceApproved: onDeviceApprovedProp,
  onCreateAccount: onCreateAccountProp,
  onBootstrapOwner,
  ip: ipProp,
}) {
  const deviceApproved = deviceApprovedProp ?? route?.params?.deviceApproved ?? false;
  const deviceProfile = deviceProfileProp ?? route?.params?.deviceProfile ?? null;
  const onDeviceApproved = onDeviceApprovedProp ?? route?.params?.onDeviceApproved;
  const onCreateAccount = onCreateAccountProp ?? route?.params?.onCreateAccount;
  const ip = ipProp ?? route?.params?.ip;
  const [name, setName] = useState(() => deviceProfile?.fullName || '');
  const [about, setAbout] = useState(() => deviceProfile?.about || '');
  const [handle, setHandle] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [pendingStatus, setPendingStatus] = useState('pending');
  const pendingRef = useRef(null);
  const [peerId, setPeerId] = useState(() => relayService.getPeerId());

  useEffect(() => {
    let mounted = true;
    relayService.init().then(() => {
      if (!mounted) return;
      const saved = relayService.getPendingAccessRequest();
      if (saved) {
        pendingRef.current = saved;
        setName(saved.name || '');
        setAbout(saved.about || '');
        setAwaitingApproval(true);
        setPendingStatus(saved.status || 'pending');
        setDeliveryNote(saved.status === 'declined'
          ? 'An Owner declined the previous request. Your request remains saved; you can send it again.'
          : saved.status === 'not_sent'
            ? 'Your request is saved on this device but has not reached the Owner. Reconnect and send it again.'
            : 'Your pseudonymous request was sent. It remains saved while you wait for an authenticated Owner decision.');
      }
      setPeerId(relayService.getPeerId());
    }).catch(() => {});
    const unsubscribe = relayService.subscribe((event) => {
      if (event?.type === 'identity_updated') setPeerId(relayService.getPeerId());
      if (event?.type === 'pending_access_request_updated') {
        const status = event.request?.status || 'pending';
        setPendingStatus(status);
        setDeliveryNote(status === 'not_sent'
          ? 'Your request is saved on this device but has not reached the Owner. Reconnect and send it again.'
          : status === 'declined'
            ? 'An Owner declined the previous request. Your request remains saved; you can send it again.'
            : 'Your pseudonymous request was sent. The Owner can see your device ID, but not your name or introduction.');
      }
      if (event?.type === 'access_decision') {
        const profile = pendingRef.current;
        if (!profile || event.requestId !== profile.id) return;
        if (event.targetPeerId && String(event.targetPeerId).toUpperCase() !== relayService.getPeerId()) return;
        if (event.approved) {
          setSubmitting(true);
          relayService.clearPendingAccessRequest(profile.id).then((cleared) => {
            if (!cleared) {
              setSubmitting(false);
              Alert.alert('Approval received', 'The device was approved, but the local request could not be cleared safely. Check device storage before continuing.');
              return;
            }
            pendingRef.current = null;
            setSubmitting(false);
            setAwaitingApproval(false);
            if (typeof onDeviceApproved === 'function') onDeviceApproved(profile.name, profile.about);
            Alert.alert('Device approved', 'This device is now approved. You can create accounts whenever you like.');
          });
        } else {
          setSubmitting(true);
          relayService.markPendingAccessRequestDeclined(profile.id).then((saved) => {
            setSubmitting(false);
            if (!saved) {
              Alert.alert('Request status not saved', 'The decline was authenticated, but the local status could not be saved. Your request remains stored.');
              return;
            }
            setPendingStatus('declined');
            setDeliveryNote('An Owner declined the previous request. Your request remains saved; you can send it again.');
            Alert.alert('Request declined', 'Your request is still saved on this device. You can send it again at any time.');
          });
        }
      }
      if (event?.type === 'pending_access_request_cleared') {
        pendingRef.current = null;
        setAwaitingApproval(false);
      }
    });
    return () => { mounted = false; unsubscribe(); };
  }, [onDeviceApproved]);

  const submitDeviceRequest = async () => {
    const fullName = name.trim();
    const details = about.trim();
    if (verifyOwnerCode(fullName)) {
      if (typeof onBootstrapOwner === 'function') onBootstrapOwner('Owner', fullName);
      else Alert.alert('Owner setup unavailable', 'Owner Mode cannot be started right now.');
      return;
    }
    if (!fullName || details.length < 10) {
      Alert.alert('More details needed', 'Enter your real name and at least a short introduction (10 characters or more).');
      return;
    }
    setSubmitting(true);
    try {
      const result = await relayService.sendAccessRequest({
        name: fullName,
        about: details,
        handle: '',
        ip: ip || 'unknown',
        device: Platform.OS,
      });
      const savedRequest = relayService.getPendingAccessRequest();
      pendingRef.current = savedRequest;
      setPendingStatus(savedRequest?.status || 'pending');
      setAwaitingApproval(true);
      setDeliveryNote(result?.sent
        ? 'Your pseudonymous request was sent. The Owner can see your device ID, but not your name or introduction.'
        : 'Your request is saved on this device but was not delivered. Reconnect and tap SEND REQUEST AGAIN.');
    } catch {
      setDeliveryNote('The request could not be saved. Check available device storage and try again.');
      setAwaitingApproval(!!relayService.getPendingAccessRequest());
    } finally {
      setSubmitting(false);
    }
  };

  const createUserAccount = () => {
    const cleanHandle = handle.trim().replace(/^@/, '');
    if (!name.trim() || !cleanHandle) {
      Alert.alert('Missing details', 'Enter your name and a username to create this account.');
      return;
    }
    if (typeof onCreateAccount === 'function') onCreateAccount(name.trim(), about.trim(), cleanHandle, false);
  };

  return (
    <View style={styles.container}>
      <View style={[StyleSheet.absoluteFill, styles.orbTop]} />
      <View style={[StyleSheet.absoluteFill, styles.orbBottom]} />
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.emblem}><Text style={styles.emblemIcon}>◈</Text></View>
          <Text style={styles.eyebrow}>DAAKUVERSE · DEVICE ACCESS</Text>
          <NeonText style={styles.title}>{deviceApproved ? 'CREATE ACCOUNT' : 'DEVICE APPROVAL'}</NeonText>
          <Text style={styles.subtitle}>
            {deviceApproved
              ? 'This device is approved. Create, delete and recreate accounts whenever you need.'
              : 'Enter your real details so an Owner can review this device. Accounts are created only after device approval.'}
          </Text>

          <Text style={styles.label}>{deviceApproved ? 'REAL NAME' : 'YOUR NAME OR OWNER CODE'}</Text>
          <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={deviceApproved ? 'Your full name' : 'Enter your real name, or Owner Code'} placeholderTextColor={Colors.textMuted} autoCapitalize="none" autoCorrect={false} />
          {(!deviceApproved && !verifyOwnerCode(name.trim())) && <>
            <Text style={styles.label}>ABOUT YOU</Text>
            <TextInput style={[styles.input, styles.aboutInput]} value={about} onChangeText={setAbout} placeholder="A short introduction (at least 10 characters)" placeholderTextColor={Colors.textMuted} multiline />
          </>}
          {deviceApproved && <>
            <Text style={styles.label}>ABOUT YOU</Text>
            <TextInput style={[styles.input, styles.aboutInput]} value={about} onChangeText={setAbout} placeholder="A short introduction" placeholderTextColor={Colors.textMuted} multiline />
          </>}
          {deviceApproved ? (
            <>
              <Text style={styles.label}>USERNAME</Text>
              <TextInput style={styles.input} value={handle} onChangeText={setHandle} placeholder="Choose a username" placeholderTextColor={Colors.textMuted} autoCapitalize="none" autoCorrect={false} />
              <TouchableOpacity style={styles.button} onPress={createUserAccount}>
                <Text style={styles.buttonText}>CREATE ACCOUNT</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              {awaitingApproval ? (
                <>
                  <View style={styles.ipWarning}><Text style={styles.ipWarningText}>{deliveryNote || 'Waiting for an Owner to review this device.'}</Text></View>
                  <TouchableOpacity style={[styles.cancelBtn, submitting && styles.buttonDisabled]} onPress={submitDeviceRequest} disabled={submitting}>
                    <Text style={styles.cancelBtnText}>SEND REQUEST AGAIN</Text>
                  </TouchableOpacity>
                  <Text style={styles.footer}>Request status: {pendingStatus === 'declined' ? 'DECLINED · STILL SAVED' : pendingStatus === 'not_sent' ? 'SAVED LOCALLY · NOT SENT' : 'SENT · WAITING FOR OWNER'}</Text>
                </>
              ) : (
                <TouchableOpacity style={[styles.button, submitting && styles.buttonDisabled]} onPress={submitDeviceRequest} disabled={submitting}>
                  <Text style={styles.buttonText}>{submitting ? 'SENDING...' : 'REQUEST DEVICE APPROVAL'}</Text>
                </TouchableOpacity>
              )}
              <Text style={styles.footer}>Device approval is permanent on this installation unless revoked or app data is cleared. User accounts remain separate and can be deleted at any time.</Text>
              <Text style={styles.footer}>Privacy: the public relay receives only your device ID and request token. Your name and introduction stay on this device; the Owner cannot see them in this version.</Text>
            </>
          )}
          <Text style={styles.ipText}>Device identity: {peerId} · {ip || 'network details unavailable'}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    overflow: 'hidden',
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  orbTop: {
    backgroundColor: Colors.primary,
    opacity: 0.06,
    borderRadius: 400,
    transform: [{ translateY: -360 }, { translateX: -120 }],
  },
  orbBottom: {
    backgroundColor: Colors.secondary,
    opacity: 0.07,
    borderRadius: 400,
    transform: [{ translateY: 380 }, { translateX: 140 }],
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: Colors.glass,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    padding: Spacing.xl,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 10,
  },
  emblem: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primaryGlow,
    borderWidth: 1,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  emblemIcon: { fontSize: 26, color: Colors.primary },
  eyebrow: {
    ...Typography.caption,
    color: Colors.primary,
    fontWeight: '800',
    letterSpacing: 2,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  title: {
    ...Typography.h1,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
    textShadowColor: Colors.primary,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 12,
  },
  subtitle: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.xl,
  },
  label: {
    ...Typography.caption,
    color: Colors.textMuted,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: Spacing.xs,
    marginLeft: Spacing.xs,
  },
  aboutInput: { minHeight: 84, textAlignVertical: 'top', paddingTop: 12 },
  input: {
    backgroundColor: Colors.surfaceLow,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.md,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    fontSize: 16,
    marginBottom: Spacing.lg,
  },
  ipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surfaceLow,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    marginBottom: Spacing.md,
  },
  ipDot: { width: 8, height: 8, borderRadius: BorderRadius.full },
  ipDotOk: { backgroundColor: Colors.online },
  ipDotWait: { backgroundColor: Colors.warning },
  ipText: {
    ...Typography.bodySmall,
    color: Colors.textPrimary,
    fontFamily: 'monospace',
    flex: 1,
  },
  ipState: { ...Typography.caption, fontWeight: '800', letterSpacing: 0.8 },
  ipStateOk: { color: Colors.online },
  ipStateWait: { color: Colors.warning },
  button: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 6,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  cancelBtn: {
    marginTop: Spacing.sm,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.divider,
  },
  cancelBtnText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    fontWeight: '700',
    letterSpacing: 1,
  },
  ipWarning: {
    backgroundColor: Colors.warningBg,
    borderWidth: 1,
    borderColor: Colors.warning,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  ipWarningText: {
    ...Typography.caption,
    color: Colors.warning,
    textAlign: 'center',
    fontWeight: '700',
  },
  buttonText: {
    ...Typography.bodySmall,
    fontWeight: '800',
    color: Colors.onPrimary,
    letterSpacing: 1.2,
  },
  footer: {
    ...Typography.caption,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: Spacing.lg,
    lineHeight: 18,
  },
});
