import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, SafeAreaView, Alert, PermissionsAndroid, Platform } from 'react-native';
import { RTCView } from '@stream-io/react-native-webrtc';
import InCallManager from 'react-native-incall-manager';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { NeonText, Avatar, EncryptedBadge } from '../components';
import relayService from '../services/publicRelayService';

async function requestBluetoothAudioPermission() {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31 ||
      !PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT) return true;
  try {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      {
        title: 'Bluetooth audio permission',
        message: 'Daakuverse uses Bluetooth to route call audio to your connected headset.',
        buttonPositive: 'Allow',
        buttonNegative: 'Not now',
      }
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

function formatDuration(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

export default function CallScreen({ route, navigation, onEnd: onEndProp }) {
  const contactName = route?.params?.contactName || 'Unknown';
  const peerId = route?.params?.peerId || null;
  const modeParam = route?.params?.mode;
  const incomingParam = route?.params?.incoming || null;
  const onEnd = onEndProp ?? route?.params?.onEnd;

  const initialIncoming = incomingParam || relayService.getIncomingCall();
  const [incomingCall, setIncomingCall] = useState(initialIncoming);
  const [isRingingIncoming, setIsRingingIncoming] = useState(!!initialIncoming);
  const [isCalling, setIsCalling] = useState(!initialIncoming);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState((initialIncoming?.mode || modeParam) === 'video');
  const [isVideo, setIsVideo] = useState((initialIncoming?.mode || modeParam) === 'video');
  const [transport, setTransport] = useState(() =>
    peerId ? relayService.getPeerTransport(peerId) : 'relay'
  );
  const [mediaReady, setMediaReady] = useState(false);
  const [localStreamUrl, setLocalStreamUrl] = useState(null);
  const [remoteStreamUrl, setRemoteStreamUrl] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [pulse] = useState(() => new Animated.Value(1));
  const activeCallRef = useRef(initialIncoming || null);
  const streamRef = useRef(null);
  const closingRef = useRef(false);

  const safeExit = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    relayService.stopMediaStream(streamRef.current);
    streamRef.current = null;
    try { InCallManager.stop(); } catch { /* native audio session may not be active */ }
    if (typeof onEnd === 'function') onEnd();
    else navigation.goBack();
  };

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.18, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  // Request media only for outgoing calls here. Incoming calls must not
  // activate the microphone/camera until the user explicitly accepts.
  useEffect(() => {
    let mounted = true;
    const setupCall = async () => {
      if (initialIncoming) return;
      if (!peerId) {
        Alert.alert('Cannot start call', 'This chat does not have a verified peer ID.');
        safeExit();
        return;
      }
      // Refresh expiring TURN credentials before allocating the microphone
      // and opening the native in-call audio session.
      await relayService.ensureTurnIceServersFresh();
      const stream = await relayService.getLocalMediaStream({
        audio: true,
        video: isVideo,
      });
      if (!mounted) {
        relayService.stopMediaStream(stream);
        return;
      }
      if (!stream) {
        Alert.alert('Media unavailable', 'Daakuverse could not access your microphone' + (isVideo ? ' and camera' : '') + '. Check app permissions and try again.');
        safeExit();
        return;
      }
      streamRef.current = stream;
      await requestBluetoothAudioPermission();
      try {
        InCallManager.start({ media: isVideo ? 'video' : 'audio' });
        InCallManager.setForceSpeakerphoneOn(isVideo);
        setIsSpeakerOn(isVideo);
      } catch (error) {
        Alert.alert('Audio setup warning', 'The call audio route could not be initialized on this device.');
      }
      setMediaReady(true);
      setLocalStreamUrl(stream?.toURL?.() || null);

      if (!activeCallRef.current) {
        const call = await relayService.startCallWithFreshIce(peerId, isVideo ? 'video' : 'voice');
        activeCallRef.current = call;
        setTransport(call.transport || 'relay');
      }
    };
    setupCall();

    const unsubscribe = relayService.subscribe((event) => {
      if (!event) return;
      if (event.type === 'transport' && (!peerId || event.peerId === peerId)) {
        setTransport(event.transport || 'relay');
      } else if (event.type === 'incoming_call' && event.call) {
        setIncomingCall(event.call);
        activeCallRef.current = event.call;
        setIsRingingIncoming(true);
        setIsCalling(false);
        setIsVideo(event.call.mode === 'video');
        setTransport(event.call.transport || 'relay');
      } else if (event.type === 'remote_stream' && (!peerId || event.peerId === peerId)) {
        setRemoteStreamUrl(event.stream?.toURL?.() || null);
      } else if (event.type === 'call_signal' && event.signal) {
        const sig = event.signal;
        if (sig.action === 'accept') {
          setIsCalling(false);
          setIsRingingIncoming(false);
          if (sig.transport) setTransport(sig.transport);
        } else if (sig.action === 'decline' || sig.action === 'end') {
          if (sig.callId && activeCallRef.current?.id === sig.callId) {
            safeExit();
          }
        }
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
      relayService.stopMediaStream(streamRef.current);
      streamRef.current = null;
      try { InCallManager.stop(); } catch { /* native audio session may not be active */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep outgoing calls in the connecting state until the remote peer accepts,
  // declines, or ends the call. A timer must never pretend that a call connected.
  useEffect(() => {
    if (isCalling || isRingingIncoming) return undefined;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isCalling, isRingingIncoming]);

  const toggleSpeaker = () => {
    const next = !isSpeakerOn;
    try {
      InCallManager.setForceSpeakerphoneOn(next);
      setIsSpeakerOn(next);
    } catch {
      Alert.alert('Audio route unavailable', 'Daakuverse could not change the speaker route on this device.');
    }
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    relayService.toggleMediaTrack(streamRef.current, 'audio', !next);
  };

  const toggleVideo = async () => {
    const next = !isVideo;
    if (!next) {
      relayService.toggleMediaTrack(streamRef.current, 'video', false);
      setIsVideo(false);
      return;
    }

    const existingVideo = relayService.toggleMediaTrack(streamRef.current, 'video', true);
    if (existingVideo) {
      setIsVideo(true);
      return;
    }

    const stream = await relayService.getLocalMediaStream({ audio: true, video: true });
    if (!stream) {
      Alert.alert('Camera unavailable', 'Daakuverse could not access your camera. Check app permissions and try again.');
      return;
    }
    relayService.stopMediaStream(streamRef.current);
    streamRef.current = stream;
    if (isMuted) relayService.toggleMediaTrack(stream, 'audio', false);
    setMediaReady(true);
    setIsVideo(true);
    try {
      InCallManager.start({ media: 'video' });
      InCallManager.setForceSpeakerphoneOn(true);
      setIsSpeakerOn(true);
    } catch { /* keep current native audio route */ }
    setLocalStreamUrl(stream?.toURL?.() || null);
    relayService.attachLocalStreamToPeer(peerId || activeCallRef.current?.peerId, stream);
  };

  const acceptIncoming = async () => {
    const call = incomingCall || activeCallRef.current;
    if (call) {
      const stream = await relayService.getLocalMediaStream({
        audio: true,
        video: call.mode === 'video' || isVideo,
      });
      if (!stream) {
        Alert.alert('Media unavailable', 'Daakuverse could not access your microphone' + ((call.mode === 'video' || isVideo) ? ' and camera' : '') + '. Check app permissions before accepting.');
        return;
      }
      streamRef.current = stream;
      await requestBluetoothAudioPermission();
      try {
        InCallManager.start({ media: (call.mode === 'video' || isVideo) ? 'video' : 'audio' });
        InCallManager.setForceSpeakerphoneOn((call.mode === 'video' || isVideo));
        setIsSpeakerOn((call.mode === 'video' || isVideo));
      } catch {
        Alert.alert('Audio setup warning', 'The call audio route could not be initialized on this device.');
      }
      setMediaReady(true);
      setLocalStreamUrl(stream?.toURL?.() || null);
      relayService.attachLocalStreamToPeer(call.peerId || peerId, stream);
      const accepted = relayService.acceptCall(call.id, call.peerId || peerId, call.mode || (isVideo ? 'video' : 'voice'));
      activeCallRef.current = accepted;
      setTransport(accepted.transport || 'relay');
    }
    setIncomingCall(null);
    setIsRingingIncoming(false);
    setIsCalling(false);
    setSeconds(0);
  };

  const declineIncoming = () => {
    const call = incomingCall || activeCallRef.current;
    setIncomingCall(null);
    setIsRingingIncoming(false);
    safeExit();
    relayService.declineCall(call?.id, call?.peerId || peerId);
  };

  const endCall = () => {
    const call = activeCallRef.current;
    safeExit();
    relayService.endCall(call?.id, call?.peerId || peerId || contactName);
  };

  const displayCaller = isRingingIncoming && incomingCall?.peerId
    ? 'Peer #' + incomingCall.peerId
    : contactName;

  return (
    <SafeAreaView style={styles.container}>
      <View style={[StyleSheet.absoluteFill, styles.bgBlobA]} />
      <View style={[StyleSheet.absoluteFill, styles.bgBlobB]} />

      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={endCall} accessibilityLabel="Back">
          <Text style={styles.backText}>◀</Text>
        </TouchableOpacity>
        <NeonText style={styles.title}>
          {isRingingIncoming ? 'INCOMING CALL' : isCalling ? 'CONNECTING…' : isVideo ? 'VIDEO CALL' : 'SECURE CALL'}
        </NeonText>
        <View style={styles.spacer} />
      </View>

      <View style={styles.center}>
        <Animated.View style={[styles.pulseRing, { transform: [{ scale: pulse }] }]}>
          <Avatar name={displayCaller} size={124} ring online={!isCalling && !isRingingIncoming} />
        </Animated.View>
        {isVideo && (remoteStreamUrl || localStreamUrl) ? (
          <View style={styles.videoStage}>
            {remoteStreamUrl ? (
              <RTCView streamURL={remoteStreamUrl} style={styles.remoteVideo} objectFit="cover" />
            ) : (
              <View style={[styles.remoteVideo, styles.videoPlaceholder]}><Text style={styles.videoPlaceholderText}>WAITING FOR VIDEO…</Text></View>
            )}
            {localStreamUrl ? <RTCView streamURL={localStreamUrl} style={styles.localVideo} objectFit="cover" mirror /> : null}
          </View>
        ) : null}
        <Text style={styles.contactName}>{displayCaller}</Text>
        <Text style={styles.contactStatus}>
          {isRingingIncoming
            ? 'RINGING…'
            : isCalling
              ? 'AWAITING RESPONSE'
              : 'CONNECTED · ' + formatDuration(seconds)}
        </Text>
        <View style={styles.badgeRow}>
          <EncryptedBadge status="encrypted" />
          <Text style={styles.modeText}>{isVideo ? '▣ VIDEO' : '☎ VOICE'}</Text>
        </View>
        <View style={[styles.transportPill, transport === 'webrtc' && styles.transportPillDirect]}>
          <Text style={[styles.transportText, transport === 'webrtc' && styles.transportTextDirect]}>
            {transport === 'webrtc' ? '⚡ WEBRTC DIRECT P2P' : '◎ RELAY SIGNALING FALLBACK'}
            {mediaReady ? ' · MEDIA ON' : ''}
          </Text>
        </View>
        {(isCalling || isRingingIncoming) && (
          <NeonText style={styles.ringingText}>
            {isRingingIncoming ? 'INCOMING ENCRYPTED CALL' : 'INCOMING SECURE LINE'}
          </NeonText>
        )}
      </View>

      {isRingingIncoming ? (
        <View style={styles.controls}>
          <View style={styles.controlItem}>
            <TouchableOpacity style={styles.declineBtn} onPress={declineIncoming} accessibilityLabel="Decline call">
              <Text style={styles.endIcon}>☎</Text>
            </TouchableOpacity>
            <Text style={styles.endLabel}>DECLINE</Text>
          </View>
          <View style={styles.controlItem}>
            <TouchableOpacity style={styles.acceptBtn} onPress={acceptIncoming} accessibilityLabel="Accept call">
              <Text style={styles.acceptIcon}>☎</Text>
            </TouchableOpacity>
            <Text style={styles.acceptLabel}>ACCEPT</Text>
          </View>
        </View>
      ) : (
        <View style={styles.controls}>
          <View style={styles.controlItem}>
            <TouchableOpacity
              style={[styles.controlBtn, isMuted && styles.controlBtnActive]}
              onPress={toggleMute}
              accessibilityLabel={isMuted ? 'Unmute' : 'Mute'}
            >
              <Text style={styles.controlIcon}>{isMuted ? '🔇' : '🎙'}</Text>
            </TouchableOpacity>
            <Text style={[styles.controlLabel, isMuted && styles.controlLabelActive]}>{isMuted ? 'UNMUTE' : 'MUTE'}</Text>
          </View>
          <View style={styles.controlItem}>
            <TouchableOpacity
              style={[styles.controlBtn, isSpeakerOn && styles.controlBtnActive]}
              onPress={toggleSpeaker}
              accessibilityLabel={isSpeakerOn ? 'Use earpiece' : 'Use speaker'}
            >
              <Text style={styles.controlIcon}>{isSpeakerOn ? '🔊' : '📞'}</Text>
            </TouchableOpacity>
            <Text style={[styles.controlLabel, isSpeakerOn && styles.controlLabelActive]}>{isSpeakerOn ? 'SPEAKER' : 'EARPIECE'}</Text>
          </View>
          <View style={styles.controlItem}>
            <TouchableOpacity
              style={[styles.controlBtn, isVideo && styles.controlBtnActive]}
              onPress={toggleVideo}
              accessibilityLabel={isVideo ? 'Turn video off' : 'Turn video on'}
            >
              <Text style={styles.controlIcon}>{isVideo ? '▣' : '▢'}</Text>
            </TouchableOpacity>
            <Text style={[styles.controlLabel, isVideo && styles.controlLabelActive]}>{isVideo ? 'VIDEO ON' : 'VIDEO'}</Text>
          </View>
          <View style={styles.controlItem}>
            <TouchableOpacity style={styles.endBtn} onPress={endCall} accessibilityLabel="End call">
              <Text style={styles.endIcon}>☎</Text>
            </TouchableOpacity>
            <Text style={styles.endLabel}>END</Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.callGradient[2] },
  bgBlobA: { backgroundColor: Colors.callGradient[1], opacity: 0.55, borderRadius: 400, transform: [{ translateY: -180 }, { translateX: -80 }] },
  bgBlobB: { backgroundColor: Colors.callGradient[0], opacity: 0.08, borderRadius: 400, transform: [{ translateY: 420 }, { translateX: 120 }] },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 18, color: Colors.textSecondary },
  title: {
    ...Typography.h3, color: Colors.primary,
    textShadowColor: Colors.primary, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 10,
  },
  spacer: { width: 44 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xl },
  videoStage: { width: '100%', height: 250, marginBottom: Spacing.lg, position: 'relative', borderRadius: 18, overflow: 'hidden', backgroundColor: '#050509' },
  remoteVideo: { width: '100%', height: '100%' },
  localVideo: { position: 'absolute', right: 10, top: 10, width: 88, height: 124, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: Colors.primary },
  videoPlaceholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surfaceElevated },
  videoPlaceholderText: { ...Typography.caption, color: Colors.textMuted, fontWeight: '700', letterSpacing: 1 },
  pulseRing: { alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.xl },
  contactName: { ...Typography.h1, color: Colors.textPrimary, textAlign: 'center', marginBottom: Spacing.xs },
  contactStatus: { ...Typography.body, color: Colors.textSecondary, fontWeight: '700', letterSpacing: 1, textAlign: 'center' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.lg },
  modeText: { ...Typography.caption, color: Colors.primary, fontWeight: '700', letterSpacing: 1 },
  ringingText: {
    ...Typography.body, color: Colors.accent, fontWeight: '700', marginTop: Spacing.lg,
    textShadowColor: Colors.accent, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 8,
  },
  controls: {
    flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-start',
    paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.xl,
    backgroundColor: Colors.surface, borderTopWidth: 1, borderTopColor: Colors.divider,
    borderTopLeftRadius: BorderRadius.xl, borderTopRightRadius: BorderRadius.xl,
  },
  controlItem: { alignItems: 'center', width: 76 },
  controlBtn: {
    width: 60, height: 60, borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.divider,
    alignItems: 'center', justifyContent: 'center',
  },
  controlBtnActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  controlIcon: { fontSize: 24, color: Colors.textPrimary },
  controlLabel: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700', letterSpacing: 1, marginTop: Spacing.sm },
  controlLabelActive: { color: Colors.primary },
  endBtn: {
    width: 60, height: 60, borderRadius: BorderRadius.full,
    backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center',
    transform: [{ rotate: '135deg' }],
  },
  endIcon: { fontSize: 24, color: Colors.onAccent },
  endLabel: { ...Typography.caption, color: Colors.accent, fontWeight: '800', letterSpacing: 1, marginTop: Spacing.sm },
  transportPill: {
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.divider,
    backgroundColor: Colors.surfaceElevated,
  },
  transportPillDirect: {
    borderColor: Colors.online,
    backgroundColor: 'rgba(0, 255, 136, 0.12)',
  },
  transportText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700', letterSpacing: 0.6 },
  transportTextDirect: { color: Colors.online },
  declineBtn: {
    width: 64, height: 64, borderRadius: BorderRadius.full,
    backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center',
    transform: [{ rotate: '135deg' }],
  },
  acceptBtn: {
    width: 64, height: 64, borderRadius: BorderRadius.full,
    backgroundColor: Colors.online, alignItems: 'center', justifyContent: 'center',
  },
  acceptIcon: { fontSize: 24, color: '#04120a' },
  acceptLabel: { ...Typography.caption, color: Colors.online, fontWeight: '800', letterSpacing: 1, marginTop: Spacing.sm },
});
