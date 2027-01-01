import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, Platform, ScrollView } from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { NeonText } from '../components';
import relayService from '../services/publicRelayService';

function trimmedDetailsValid(name, handle) { return !!(String(name || '').trim() && String(handle || '').trim()); }

export default function AccessRequestScreen({ route, onApproved: onApprovedProp, ip: ipProp, ipApproved: ipApprovedProp, deviceApproved: deviceApprovedProp, canBootstrapOwner: canBootstrapOwnerProp, onBootstrapOwner: onBootstrapOwnerProp }) {
  const onApproved = onApprovedProp ?? route?.params?.onApproved;
  const ip = ipProp ?? route?.params?.ip;
  const ipApproved = ipApprovedProp ?? route?.params?.ipApproved;
  const deviceApproved = deviceApprovedProp ?? route?.params?.deviceApproved ?? false;
  const canBootstrapOwner = canBootstrapOwnerProp ?? route?.params?.canBootstrapOwner ?? false;
  const onBootstrapOwner = onBootstrapOwnerProp ?? route?.params?.onBootstrapOwner;
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [ownerCode, setOwnerCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [awaitingOwner, setAwaitingOwner] = useState(false);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [onlineRelays, setOnlineRelays] = useState(() => relayService.getOnlineRelayCount());
  const [myPeerId, setMyPeerId] = useState(() => relayService.getPeerId());
  const timerRef = useRef(null);
  const pendingRef = useRef(null);

  useEffect(() => {
    const unsubscribe = relayService.subscribe((event) => {
      if (!event) return;
      if (event.type === 'identity_updated' || event.type === 'relay_health') {
        setMyPeerId(relayService.getPeerId());
        setOnlineRelays(relayService.getOnlineRelayCount());
      }
      if (event.type === 'access_decision' && pendingRef.current) {
        const { name: n, handle: h } = pendingRef.current;
        pendingRef.current = null;
        setAwaitingOwner(false);
        setSubmitting(false);
        setDeliveryNote('');
        if (event.approved) {
          if (typeof onApproved === 'function') onApproved(n, h, true, !!event.permanent);
        } else {
          Alert.alert('Access Denied', 'The System Owner rejected your access request.');
        }
      }
    });
    return () => {
      unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [onApproved]);

  const submitRequest = () => {
    const trimmedName = name.trim();
    const trimmedHandle = handle.trim();
    if (!trimmedName || !trimmedHandle) {
      Alert.alert('Missing details', 'Enter both a code name and a handle.');
      return;
    }

    // If this device's IP is already approved, grant immediately
    if (ipApproved || deviceApproved) {
      setSubmitting(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setSubmitting(false);
        if (typeof onApproved === 'function') onApproved(trimmedName, trimmedHandle, false, deviceApproved);
      }, 600);
      return;
    }

    // Otherwise fan out a real live request over all connected Nostr relays
    setSubmitting(true);
    setAwaitingOwner(true);
    pendingRef.current = { name: trimmedName, handle: trimmedHandle };
    const result = relayService.sendAccessRequest({
      name: trimmedName,
      handle: trimmedHandle,
      ip: ip || 'unknown',
      device: Platform.OS,
    });
    if (result?.sent) {
      setDeliveryNote('Request sent via ' + result.onlineCount + ' relay' + (result.onlineCount === 1 ? '' : 's') + ' · awaiting Owner approval.');
    } else {
      setDeliveryNote('Queued offline — will auto-send as soon as a relay connects.');
    }
  };

  const cancelRequest = () => {
    pendingRef.current = null;
    setAwaitingOwner(false);
    setSubmitting(false);
    setDeliveryNote('');
  };

  return (
    <View style={styles.container}>
      <View style={[StyleSheet.absoluteFill, styles.orbTop]} />
      <View style={[StyleSheet.absoluteFill, styles.orbBottom]} />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
        <View style={styles.emblem}>
          <Text style={styles.emblemIcon}>◈</Text>
        </View>
        <Text style={styles.eyebrow}>DAAKUVERSE · ZERO-TRUST GATE</Text>
        <NeonText style={styles.title}>ACCESS REQUEST</NeonText>
        <Text style={styles.subtitle}>New identities require owner approval.</Text>

        <Text style={styles.label}>CODE NAME</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="e.g. Kael Vex"
          placeholderTextColor={Colors.textMuted}
        />
        <Text style={styles.label}>HANDLE</Text>
        <TextInput
          style={styles.input}
          value={handle}
          onChangeText={setHandle}
          placeholder="e.g. @kael_vex"
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={styles.label}>DEVICE IP</Text>
        <View style={styles.ipPill}>
          <View style={[styles.ipDot, ipApproved ? styles.ipDotOk : styles.ipDotWait]} />
          <Text style={styles.ipText}>{ip || 'resolving...'}</Text>
          <Text style={[styles.ipState, ipApproved ? styles.ipStateOk : styles.ipStateWait]}>
            {ipApproved ? 'AUTHORIZED' : 'PENDING'}
          </Text>
        </View>

        {!(ipApproved || deviceApproved) && (
          <View style={styles.ipWarning}>
            <Text style={styles.ipWarningText}>
              {deliveryNote ||
                ('Peer #' + myPeerId + ' · ' + (onlineRelays > 0 ? onlineRelays + '/4 relays online' : 'connecting to relays…'))}
            </Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.button, submitting && (ipApproved || deviceApproved) && styles.buttonDisabled]}
          onPress={submitRequest}
          disabled={submitting && (ipApproved || deviceApproved)}
        >
          <Text style={styles.buttonText}>
            {awaitingOwner
              ? 'RESEND REQUEST TO OWNER'
              : submitting
                ? 'SUBMITTING...'
                : !(ipApproved || deviceApproved)
                  ? 'SEND REQUEST TO OWNER'
                  : 'REQUEST ACCESS'}
          </Text>
        </TouchableOpacity>
        {canBootstrapOwner && (
          <>
          <Text style={[styles.label, { marginTop: Spacing.md }]}>PRIVATE OWNER CODE</Text>
          <TextInput
            style={styles.input}
            value={ownerCode}
            onChangeText={setOwnerCode}
            placeholder="Enter your private ownership code"
            placeholderTextColor={Colors.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            secureTextEntry
          />
          <TouchableOpacity
            style={[styles.button, { marginTop: Spacing.md, backgroundColor: Colors.online }]}
            onPress={() => {
              if (!trimmedDetailsValid(name, handle)) {
                Alert.alert('Missing details', 'Enter your code name and handle first.');
                return;
              }
              Alert.alert('Initialize first Owner?', 'This claims Owner Mode on this installation. Only use this on your intended first Owner device.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Initialize Owner', onPress: () => onBootstrapOwner?.(handle.trim().replace(/^@/, ''), ownerCode.trim().toUpperCase().replace(/[-\s]/g, '')) },
              ]);
            }}
          >
            <Text style={styles.buttonText}>CLAIM OWNER MODE WITH CODE</Text>
          </TouchableOpacity>
          </>
        )}
        {awaitingOwner && (
          <TouchableOpacity style={styles.cancelBtn} onPress={cancelRequest}>
            <Text style={styles.cancelBtnText}>CANCEL / EDIT REQUEST</Text>
          </TouchableOpacity>
        )}

        <Text style={styles.footer}>
          Pending approval from System Owner. Unapproved access is temporary (24 hours). Owner-approved devices remain approved even when usernames are deleted.
        </Text>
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
