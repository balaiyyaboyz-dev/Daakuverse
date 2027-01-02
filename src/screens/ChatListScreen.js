import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, Alert } from 'react-native';
import { Colors, Spacing, BorderRadius, Typography, Shadows } from '../theme/colors';
import { NeonText, Avatar, UnreadBadge, SearchBar, StoryRing, TabBar } from '../components';
import { chats } from '../data/mock';
import relayService from '../services/publicRelayService';
import { notifyIncomingCall } from '../services/callNotificationService';
import { verifyOwnerCode } from '../security/ownerCode';

const TABS = [
  { id: 'chats', label: 'Chats', icon: '💬' },
  { id: 'hubs', label: 'Hubs', icon: '◎' },
  { id: 'calls', label: 'Calls', icon: '☎' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

export default function ChatListScreen({ navigation, route, isOwner: isOwnerProp, ip: ipProp, expiresAt: expiresAtProp, onLogout: onLogoutProp, onBootstrapOwner }) {
  const isOwner = isOwnerProp ?? route?.params?.isOwner;
  const ip = ipProp ?? route?.params?.ip;
  const expiresAt = expiresAtProp ?? route?.params?.expiresAt;
  const onLogout = onLogoutProp ?? route?.params?.onLogout;
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [peers, setPeers] = useState([]);
  const [addPeerVisible, setAddPeerVisible] = useState(false);
  const [peerIdInput, setPeerIdInput] = useState('');
  const [relayHealth, setRelayHealth] = useState(() => relayService.getRelayHealth());
  const [isOffline, setIsOffline] = useState(() => relayService.isOffline());
  const [nearbyPeers, setNearbyPeers] = useState(() => relayService.getLanStatus().nearbyPeers);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const refresh = () => {
      setPeers(relayService.getPeers());
      setRelayHealth(relayService.getRelayHealth());
      const offline = relayService.isOffline();
      setIsOffline(offline);
      if (offline) {
        relayService.startLanDiscovery();
      }
      setNearbyPeers(relayService.getLanStatus().nearbyPeers);
    };
    const unsubscribe = relayService.subscribe((event) => {
      if (event?.type === 'incoming_call' && event.call) {
        // Show a high-priority Android notification while the app is running.
        // Background delivery requires a push-capable relay/backend and is configured separately.
        notifyIncomingCall(event.call);
        navigation.navigate('Call', {
          contactName: 'Peer #' + event.call.peerId,
          peerId: event.call.peerId,
          mode: event.call.mode || 'voice',
          incoming: event.call,
        });
      }
      if (event?.type === 'lan_peer_discovered' && event.peer?.id) {
        relayService.ensureDataChannel(event.peer.id);
      }
      refresh();
    });
    refresh();
    return () => { unsubscribe(); };
  }, [navigation]);

  const timeRemaining = expiresAt && now ? Math.max(0, expiresAt - now) : 0;
  const hoursRemaining = Math.floor(timeRemaining / (1000 * 60 * 60));
  const minsRemaining = Math.floor((timeRemaining % (1000 * 60 * 60)) / (1000 * 60));
  const ttlProgress = Math.max(0, Math.min(1, timeRemaining / (24 * 60 * 60 * 1000)));

  const handleAddPeer = () => {
    const pid = relayService.parsePeerIdFromPayload(peerIdInput);
    if (!pid) {
      Alert.alert('Invalid Peer ID', 'Peer IDs are 6 characters (A–Z, 2–9).');
      return;
    }
    relayService.addPeer(pid, { name: 'Peer ' + pid });
    setPeers(relayService.getPeers());
    setPeerIdInput('');
    setAddPeerVisible(false);

    // Open chat room with this peer immediately
    openPeerChat({ id: pid, name: 'Peer ' + pid, status: 'relay' });
  };

  const onlineRelays = relayHealth.filter((r) => r.status === 'online');
  const bestLatency = onlineRelays.reduce((min, r) => {
    if (r.latencyMs >= 0 && (min < 0 || r.latencyMs < min)) return r.latencyMs;
    return min;
  }, -1);

  const peerStatusColor = (status) => {
    switch (status) {
      case 'online': return Colors.online;
      case 'lan': return Colors.warning;
      case 'connecting': return Colors.away;
      case 'error': return Colors.danger;
      case 'relay': return Colors.primary;
      default: return Colors.textMuted;
    }
  };

  const handleSearchChange = (text) => {
    if (verifyOwnerCode(text)) {
      setSearch('');
      if (typeof onBootstrapOwner === 'function') onBootstrapOwner('owner', text.trim());
      else Alert.alert('Owner setup unavailable', 'Owner setup is not available right now.');
    } else {
      setSearch(text);
    }
  };

  const filtered = chats.filter((c) =>
    c.participantName.toLowerCase().includes(search.toLowerCase())
  );

  const openChat = (item) => {
    if (!item) return;
    navigation.navigate('ChatRoom', { chat: item });
  };

  const openPeerChat = (peer) => {
    if (!peer || !peer.id) return;
    const pid = String(peer.id).toUpperCase();
    openChat({
      id: 'chat_' + pid.toLowerCase(),
      peerId: pid,
      participantId: pid,
      participantName: peer.name || 'Peer ' + pid,
      participantHandle: '@' + pid.toLowerCase(),
      status: peer.status || 'relay',
      messages: [],
    });
  };
  const goTab = (id) => {
    if (id === 'hubs') navigation.navigate('AnonymousChat');
    else if (id === 'calls') navigation.navigate('Call', { contactName: filtered[0]?.participantName || 'Unknown' });
    else if (id === 'settings') navigation.navigate('Settings');
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTitle}>
          <NeonText style={styles.title}>DaakuVerse</NeonText>
          <Text style={styles.subtitle}>SECURE CHANNELS</Text>
        </View>
        <View style={styles.headerActions}>
          {isOwner && (
            <TouchableOpacity style={[styles.iconBtn, styles.ownerIconBtn]} onPress={() => navigation.navigate('OwnerApproval')} accessibilityLabel="Owner console">
              <Text style={styles.ownerIconText}>◈</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('AnonymousChat')} accessibilityLabel="Anonymous hubs">
            <Text style={styles.iconText}>◎</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('Call', { contactName: filtered[0]?.participantName || 'Unknown' })} accessibilityLabel="Call">
            <Text style={styles.iconText}>☎</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('Settings')} accessibilityLabel="Settings">
            <Text style={styles.iconText}>⚙</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => { if (typeof onLogout === 'function') onLogout(); }} accessibilityLabel="Logout">
            <Text style={styles.iconText}>↩</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={peers.filter((p) => p.status !== 'offline')}
        keyExtractor={(item) => 'story_' + item.id}
        contentContainerStyle={styles.storiesContent}
        renderItem={({ item }) => (
          <StoryRing
            name={item.name}
            label={item.id}
            size={52}
            online={item.status === 'online'}
            seen={false}
            onPress={() => openPeerChat(item)}
          />
        )}
      />

      {isOffline ? (
        <View style={styles.offlineBanner} accessibilityRole="alert">
          <View style={styles.offlineDot} />
          <View style={styles.offlineTextWrap}>
            <Text style={styles.offlineTitle}>Offline – Nearby Devices</Text>
            <Text style={styles.offlineSubtitle}>
              {nearbyPeers.length > 0
                ? nearbyPeers.length + ' nearby LAN/Hotspot peer' + (nearbyPeers.length === 1 ? '' : 's') + ' detected · auto-connecting'
                : 'Public relays unreachable · LAN/Hotspot discovery active'}
            </Text>
          </View>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.relayHealthBar}
          onPress={() => navigation.navigate('Settings')}
          accessibilityLabel="View relay health"
        >
          <View style={styles.relayOnlineDot} />
          <Text style={styles.relayHealthText}>
            {onlineRelays.length}/{relayHealth.length} relays online
            {bestLatency >= 0 ? ' · ' + bestLatency + ' ms' : ''}
          </Text>
          <Text style={styles.relayHealthLink}>DETAILS ›</Text>
        </TouchableOpacity>
      )}

      {!isOwner && expiresAt && now > 0 && timeRemaining > 0 && (
        <View style={styles.expiryBanner}>
          <View style={styles.expiryTop}>
            <Text style={styles.expiryText}>TEMP SESSION · {hoursRemaining}h {minsRemaining}m LEFT</Text>
            <Text style={styles.expiryIp}>{ip || 'unknown'}</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: Math.round(ttlProgress * 100) + '%' }]} />
          </View>
        </View>
      )}
      {!isOwner && expiresAt && now > 0 && timeRemaining === 0 && (
        <View style={[styles.expiryBanner, styles.expiryBannerExpired]}>
          <Text style={styles.expiryText}>ACCOUNT EXPIRED. Please request access again.</Text>
        </View>
      )}

      <View style={styles.searchBar}>
        <SearchBar value={search} onChangeText={handleSearchChange} placeholder="Search contacts or enter Owner Code..." />
      </View>

      <View style={styles.addPeerBar}>
        <TouchableOpacity style={styles.addPeerBtn} onPress={() => setAddPeerVisible(!addPeerVisible)} accessibilityLabel="Add peer by ID">
          <Text style={styles.addPeerBtnText}>＋ ADD PEER</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.addPeerBtn, styles.addPeerBtnGhost]} onPress={() => navigation.navigate('Settings')} accessibilityLabel="Show my QR code">
          <Text style={styles.addPeerBtnGhostText}>▣ MY QR</Text>
        </TouchableOpacity>
      </View>

      {addPeerVisible && (
        <View style={styles.addPeerInputRow}>
          <TextInput
            style={styles.addPeerInput}
            value={peerIdInput}
            onChangeText={(t) => setPeerIdInput(t.toUpperCase())}
            placeholder="Enter 6-char Peer ID (e.g. ABC234)"
            placeholderTextColor={Colors.textMuted}
            maxLength={6}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <TouchableOpacity style={styles.addPeerSubmit} onPress={handleAddPeer} accessibilityLabel="Confirm add peer">
            <Text style={styles.addPeerSubmitText}>ADD</Text>
          </TouchableOpacity>
        </View>
      )}

      {peers.length > 0 && (
        <View style={styles.peersSection}>
          <Text style={styles.peersTitle}>P2P PEERS ({peers.length})</Text>
          {peers.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={styles.peerRow}
              activeOpacity={0.7}
              onPress={() => openPeerChat(p)}
            >
              <View style={[styles.statusDot, { backgroundColor: peerStatusColor(p.status) }]} />
              <Text style={styles.peerName} numberOfLines={1}>{p.name || p.id}</Text>
              <Text style={styles.peerId}>#{p.id}</Text>
              <View style={[styles.peerBadge, { borderColor: peerStatusColor(p.status) }]}>
                <Text style={[styles.peerStatus, { color: peerStatusColor(p.status) }]}>{(p.status || 'unknown').toUpperCase()}</Text>
              </View>
              <Text style={styles.peerChatLink}>CHAT ›</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={<Text style={styles.emptyText}>No channels match “{search}”.</Text>}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.chatRow} activeOpacity={0.75} onPress={() => openChat(item)}>
            <Avatar name={item.participantName} size={52} online={item.status === 'online'} />
            <View style={styles.chatInfo}>
              <View style={styles.nameRow}>
                <Text style={[styles.chatName, !!item.unread && styles.chatNameUnread]} numberOfLines={1}>{item.participantName}</Text>
                <Text style={[styles.chatTime, !!item.unread && styles.chatTimeUnread]}>{item.lastMessageTime}</Text>
              </View>
              <View style={styles.nameRow}>
                <Text style={styles.chatPreview} numberOfLines={1}>
                  <Text style={styles.ticks}>✓✓ </Text>{item.lastMessage}
                </Text>
                <UnreadBadge count={item.unread} />
              </View>
              <Text style={styles.chatHandle}>{item.participantHandle}</Text>
            </View>
          </TouchableOpacity>
        )}
      />

      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('AnonymousChat')}
        accessibilityLabel="New anonymous post"
      >
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>
      <TabBar tabs={TABS} active="chats" onChange={goTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: Spacing.sm,
  },
  headerTitle: { flex: 1 },
  title: {
    ...Typography.h2, color: Colors.textPrimary,
    textShadowColor: Colors.primary, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 10,
  },
  subtitle: { ...Typography.caption, color: Colors.primary, fontWeight: '700', letterSpacing: 2, marginTop: 2 },
  headerActions: { flexDirection: 'row', gap: Spacing.xs },
  iconBtn: {
    width: 44, height: 44, borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.divider,
    alignItems: 'center', justifyContent: 'center',
  },
  iconText: { ...Typography.body, color: Colors.textPrimary, fontSize: 18 },
  ownerIconBtn: { borderColor: Colors.primary, backgroundColor: Colors.primaryGlow },
  ownerIconText: { fontSize: 18, color: Colors.primary, fontWeight: '800' },
  storiesContent: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: Spacing.sm },
  expiryBanner: {
    backgroundColor: Colors.warningBg, borderWidth: 1, borderColor: Colors.warning,
    borderRadius: BorderRadius.md, padding: Spacing.md,
    marginHorizontal: Spacing.lg, marginBottom: Spacing.md,
  },
  expiryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  expiryIp: { ...Typography.caption, color: Colors.textSecondary, fontFamily: 'monospace', fontSize: 11 },
  progressTrack: { height: 4, borderRadius: 999, backgroundColor: 'rgba(255, 255, 255, 0.12)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 999, backgroundColor: Colors.warning },
  expiryBannerExpired: { backgroundColor: Colors.dangerBg, borderColor: Colors.danger, alignItems: 'center' },
  expiryText: { ...Typography.caption, color: Colors.warning, fontWeight: '800', letterSpacing: 0.8 },
  searchBar: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  listContent: { paddingHorizontal: Spacing.md, paddingBottom: 96 },
  chatRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 72,
    paddingVertical: Spacing.md, paddingHorizontal: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.divider, gap: Spacing.md,
  },
  chatInfo: { flex: 1 },
  nameRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chatName: { ...Typography.body, fontWeight: '600', color: Colors.textPrimary, flex: 1 },
  chatNameUnread: { fontWeight: '800' },
  chatHandle: { ...Typography.caption, color: Colors.textMuted, marginTop: 1 },
  chatTime: { ...Typography.caption, color: Colors.textMuted, marginLeft: Spacing.sm },
  chatTimeUnread: { color: Colors.success, fontWeight: '700' },
  chatPreview: { ...Typography.bodySmall, color: Colors.textSecondary, flex: 1, marginRight: Spacing.sm },
  ticks: { color: Colors.tickBlue },
  emptyText: { ...Typography.bodySmall, color: Colors.textMuted, textAlign: 'center', paddingVertical: Spacing.xl },
  fab: {
    position: 'absolute', right: Spacing.lg, bottom: 84,
    width: 56, height: 56, borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center',
    ...Shadows.fab,
  },
  fabText: { fontSize: 28, color: Colors.onPrimary, fontWeight: '700', lineHeight: 30 },

  peersSection: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  peersTitle: {
    ...Typography.caption,
    color: Colors.textMuted,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: Spacing.xs,
  },
  peerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
    paddingVertical: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
    gap: Spacing.sm,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: BorderRadius.full,
  },
  peerName: { ...Typography.bodySmall, fontWeight: '700', color: Colors.textPrimary, flex: 1 },
  peerId: { color: Colors.textMuted, fontSize: 12, fontFamily: 'monospace', fontWeight: '600' },
  peerBadge: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  peerStatus: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  peerChatLink: { fontSize: 11, color: Colors.primary, fontWeight: '800', letterSpacing: 0.6 },
  addPeerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  addPeerBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
  },
  addPeerBtnGhost: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
  },
  offlineBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.warningBg, borderWidth: 1, borderColor: Colors.warning,
    borderRadius: BorderRadius.md, padding: Spacing.md,
    marginHorizontal: Spacing.lg, marginBottom: Spacing.sm,
  },
  offlineDot: { width: 10, height: 10, borderRadius: BorderRadius.full, backgroundColor: Colors.warning },
  offlineTextWrap: { flex: 1 },
  offlineTitle: { ...Typography.caption, color: Colors.warning, fontWeight: '800', letterSpacing: 0.8 },
  offlineSubtitle: { ...Typography.caption, color: Colors.textSecondary, marginTop: 1 },
  relayHealthBar: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.divider,
    borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, paddingVertical: 6,
    marginHorizontal: Spacing.lg, marginBottom: Spacing.sm,
  },
  relayOnlineDot: { width: 8, height: 8, borderRadius: BorderRadius.full, backgroundColor: Colors.online },
  relayHealthText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '600', flex: 1 },
  relayHealthLink: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.6 },
  addPeerBtnText: { ...Typography.caption, color: Colors.onPrimary, fontWeight: '800', letterSpacing: 0.8 },
  addPeerBtnGhostText: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.8 },
  addPeerInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.xs,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.searchBg,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: BorderRadius.full,
  },
  addPeerInput: { flex: 1, color: Colors.textPrimary, paddingVertical: Spacing.sm, fontSize: 15, fontFamily: 'monospace', letterSpacing: 1 },
  addPeerSubmit: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    minHeight: 38,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPeerSubmitText: { ...Typography.caption, color: Colors.onPrimary, fontWeight: '800', letterSpacing: 0.8 },
});
