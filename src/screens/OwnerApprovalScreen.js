import React, { useState, useEffect, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView,
  TextInput, Alert, Linking, SafeAreaView,
} from 'react-native';
import { Colors, Spacing, BorderRadius, Typography, Shadows } from '../theme/colors';
import { GlassCard, NeonText, Avatar } from '../components';
import relayService from '../services/publicRelayService';
import { storeOwnerSigningSeed, isOwnerSigningKeyConfigured } from '../security/ownerApprovalAuth';
import { OWNER_PUBLIC_KEY_HEX } from '../security/ownerPublicKey';

const OWNER_PUBLIC_KEY_READY = /^[0-9a-f]{64}$/i.test(OWNER_PUBLIC_KEY_HEX || '');

const TABS = [
  { id: 'requests', label: 'Devices', icon: '◈' },
  { id: 'accounts', label: 'Accounts', icon: '◎' },
  { id: 'locations', label: 'Locations', icon: '◎' },
  { id: 'logs', label: 'Chat Logs', icon: '▤' },
  { id: 'reports', label: 'Reports', icon: '⚑' },
  { id: 'relays', label: 'Relays', icon: '⚡' },
];

function formatRelative(ts) {
  if (!ts) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + 'm ago';
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + 'h ago';
  return Math.floor(hrs / 24) + 'd ago';
}

function relayStatusColor(status) {
  switch (status) {
    case 'online': return Colors.online;
    case 'connecting': return Colors.warning;
    case 'error': return Colors.danger;
    case 'offline': return Colors.accent;
    default: return Colors.textMuted;
  }
}

export default function OwnerApprovalScreen({
  route,
  navigation,
  onKillerSwitch: onKillerSwitchProp,
  ip: ipProp,
  ipApproved: ipApprovedProp,
  approvedIps: approvedIpsProp,
  approveIp: approveIpProp,
  revokeIp: revokeIpProp,
  refreshTelemetry: refreshTelemetryProp,
  ipRecords: ipRecordsProp,
  deviceAccounts: deviceAccountsProp,
  deviceProfile: deviceProfileProp,
}) {
  const onKillerSwitch = onKillerSwitchProp ?? route?.params?.onKillerSwitch;
  const ip = ipProp ?? route?.params?.ip;
  const ipApproved = ipApprovedProp ?? route?.params?.ipApproved;
  const approvedIps = useMemo(
    () => approvedIpsProp ?? route?.params?.approvedIps ?? [],
    [approvedIpsProp, route?.params?.approvedIps]
  );
  const approveIp = approveIpProp ?? route?.params?.approveIp;
  const revokeIp = revokeIpProp ?? route?.params?.revokeIp;
  const refreshTelemetry = refreshTelemetryProp ?? route?.params?.refreshTelemetry;
  const ipRecords = useMemo(
    () => ipRecordsProp ?? route?.params?.ipRecords ?? [],
    [ipRecordsProp, route?.params?.ipRecords]
  );

  const deviceAccounts = useMemo(() => deviceAccountsProp ?? route?.params?.deviceAccounts ?? [], [deviceAccountsProp, route?.params?.deviceAccounts]);
  const deviceProfile = deviceProfileProp ?? route?.params?.deviceProfile ?? null;
  const [activeTab, setActiveTab] = useState('requests');
  const [requests, setRequests] = useState(() => {
    const live = relayService.getAccessRequests();
    return live;
  });
  const [approvedCount, setApprovedCount] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);
  const [lastAction, setLastAction] = useState('');
  const [ipQuery, setIpQuery] = useState('');
  const [ownerChats, setOwnerChats] = useState(() => relayService.getOwnerArchiveChats());
  const [safetyReports, setSafetyReports] = useState(() => relayService.getSafetyReports());
  const [selectedChatId, setSelectedChatId] = useState(() => relayService.getOwnerArchiveChats()[0]?.id || null);
  const [selectedIp, setSelectedIp] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [relayHealth, setRelayHealth] = useState(() => relayService.getRelayHealth());
  const [ownerKeySeed, setOwnerKeySeed] = useState('');
  const [ownerKeyConfigured, setOwnerKeyConfigured] = useState(false);

  useEffect(() => {
    isOwnerSigningKeyConfigured().then(setOwnerKeyConfigured);
    const refresh = () => {
      setRelayHealth(relayService.getRelayHealth());
      const archivedChats = relayService.getOwnerArchiveChats();
      setOwnerChats(archivedChats);
      setSafetyReports(relayService.getSafetyReports());
      setSelectedChatId((current) => current || archivedChats[0]?.id || null);
    };
    const unsubscribe = relayService.subscribe((event) => {
      if (!event) return;
      if (event.type === 'owner_archive_updated' || event.type === 'message_removed' || event.type === 'message_expired' || event.type === 'relay_health' || event.type === 'lan_discovery' || event.type === 'safety_report_saved') {
        refresh();
      } else if (event.type === 'access_request' && event.request) {
        const req = event.request;
        setRequests((prev) => [
          req,
          ...prev.filter((r) => !(r.live && r.peerId === req.peerId)),
        ]);
        setLastAction('New pseudonymous device request · #' + req.peerId);
      }
    });
    const timer = setInterval(refresh, 4000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);

  const isIpAuthorized = (addr) => {
    if (!addr) return false;
    return approvedIps.includes(addr) || (addr === ip && ipApproved);
  };

  const handleImportOwnerKey = async () => {
    try {
      await storeOwnerSigningSeed(ownerKeySeed);
      setOwnerKeySeed('');
      setOwnerKeyConfigured(true);
      Alert.alert('Owner key secured', 'This device can now sign approval decisions using Android secure storage.');
    } catch (error) {
      Alert.alert('Owner key not imported', error?.message || 'Check the private seed and registered public key.');
    }
  };

  const approve = async (item, permanent = true) => {
    try {
      if (!item?.live || !item?.peerId || !item?.id) {
        throw new Error('This is not a live, verifiable device request. No device was approved.');
      }
      await relayService.sendAccessDecision(item.peerId, true, item.id, permanent);
      relayService.addPeer(item.peerId, { name: item.name || 'Device ' + item.peerId, status: 'relay' });
      setRequests((prev) => prev.filter((r) => r.id !== item.id));
      setApprovedCount((count) => count + 1);
      setLastAction('Signed approval sent for device #' + item.peerId);
    } catch (error) {
      Alert.alert('Approval not sent', error?.message || 'The Owner signature could not be created.');
    }
  };

  const reject = async (item) => {
    try {
      if (!item?.live || !item?.peerId || !item?.id) {
        throw new Error('This is not a live, verifiable device request. No rejection was sent.');
      }
      await relayService.sendAccessDecision(item.peerId, false, item.id);
      setRequests((prev) => prev.filter((r) => r.id !== item.id));
      setRejectedCount((count) => count + 1);
      setLastAction('Signed rejection sent for device #' + item.peerId);
    } catch (error) {
      Alert.alert('Rejection not sent', error?.message || 'The Owner signature could not be created.');
    }
  };

  const handleRefreshTelemetry = async () => {
    if (typeof refreshTelemetry !== 'function') return;
    setRefreshing(true);
    await refreshTelemetry();
    setRelayHealth(relayService.getRelayHealth());
    setRefreshing(false);
    setLastAction('Telemetry & location refreshed');
  };

  const handleKillerSwitch = () => {
    Alert.alert(
      'Activate Killer Switch?',
      'This will immediately revoke your owner privileges and revert to standard user access.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: 'destructive',
          onPress: () => {
            if (typeof onKillerSwitch === 'function') onKillerSwitch();
          },
        },
      ]
    );
  };

  const openInMaps = (geo) => {
    if (!geo || geo.lat == null || geo.lon == null) return;
    const url = 'https://maps.google.com/?q=' + encodeURIComponent(geo.lat + ',' + geo.lon);
    Linking.openURL(url).catch(() => {
      Alert.alert('Maps unavailable', 'Could not open map coordinates on this device.');
    });
  };

  const filteredIps = useMemo(() => {
    const q = ipQuery.trim().toLowerCase();
    if (!q) return ipRecords;
    return ipRecords.filter((rec) => {
      const hay = [
        rec.ip,
        rec.geo?.city,
        rec.geo?.region,
        rec.geo?.country,
        rec.geo?.isp,
        rec.device?.brand,
        rec.device?.modelName,
        rec.device?.platform,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [ipRecords, ipQuery]);

  const onlineRelays = relayHealth.filter((r) => r.status === 'online').length;
  const locatedCount = ipRecords.filter((r) => !!r.geo).length;
  const selectedChat = ownerChats.find((c) => c.id === selectedChatId);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          {navigation?.canGoBack?.() && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
              <Text style={styles.backText}>◀</Text>
            </TouchableOpacity>
          )}
          <View style={styles.titleBlock}>
            <Text style={styles.eyebrow}>SYSTEM AUTHORITY · LIVE</Text>
            <NeonText style={styles.title}>OWNER COMMAND</NeonText>
          </View>
          <TouchableOpacity
            style={styles.chatShortcutBtn}
            onPress={() => navigation.navigate('ChatList')}
            accessibilityLabel="Open chats"
          >
            <Text style={styles.chatShortcutText}>CHATS ›</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{requests.length}</Text>
            <Text style={styles.kpiLabel}>PENDING</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: Colors.online }]}>{approvedIps.length}</Text>
            <Text style={styles.kpiLabel}>AUTH IPS</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: Colors.primary }]}>{locatedCount}/{ipRecords.length}</Text>
            <Text style={styles.kpiLabel}>GEO HIT</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: onlineRelays > 0 ? Colors.online : Colors.warning }]}>
              {onlineRelays}/{relayHealth.length}
            </Text>
            <Text style={styles.kpiLabel}>RELAYS</Text>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickActions}>
          <TouchableOpacity style={styles.actionChip} onPress={handleRefreshTelemetry} disabled={refreshing}>
            <Text style={styles.actionChipText}>{refreshing ? 'SYNCING…' : '↻ REFRESH TELEMETRY'}</Text>
          </TouchableOpacity>
          {!ipApproved && ip && (
            <TouchableOpacity style={styles.approveIpChip} onPress={() => approveIp(ip)}>
              <Text style={styles.approveIpText}>✓ APPROVE {ip}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.killerChip} onPress={handleKillerSwitch}>
            <Text style={styles.killerText}>⚠ KILLER SWITCH</Text>
          </TouchableOpacity>
        </ScrollView>

        <View style={styles.tabRow}>
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => {
                  setActiveTab(t.id);
                  if (t.id !== 'locations') setSelectedIp(null);
                }}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {t.icon} {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {!!lastAction && (
        <View style={styles.toastBar}>
          <Text style={styles.toastText}>{lastAction}</Text>
          <TouchableOpacity onPress={() => setLastAction('')}>
            <Text style={styles.toastClose}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {activeTab === 'requests' && (
        <FlatList
          data={requests}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listPad}
          ListHeaderComponent={
            <View style={styles.sessionSummary}>
              <Text style={styles.summaryText}>
                Session decisions · <Text style={{ color: Colors.online }}>{approvedCount} approved</Text> · <Text style={{ color: Colors.danger }}>{rejectedCount} rejected</Text>
              </Text>
              <Text style={[styles.summaryText, { color: ownerKeyConfigured ? Colors.online : Colors.warning, marginTop: 8 }]}>
                {ownerKeyConfigured ? 'OWNER SIGNING KEY READY · APPROVALS AUTHENTICATED' : OWNER_PUBLIC_KEY_READY ? 'OWNER SIGNING KEY REQUIRED · IMPORT YOUR PRIVATE SEED' : 'OWNER PUBLIC KEY NOT SET · RUN THE SETUP SCRIPT'}
              </Text>
              {!OWNER_PUBLIC_KEY_READY && (
                <Text style={styles.emptySub}>On your trusted PC, run node setup-owner-keypair.mjs, then commit only src/security/ownerPublicKey.js. Keep owner-private-key.json secret.</Text>
              )}
              {OWNER_PUBLIC_KEY_READY && !ownerKeyConfigured && (
                <>
                  <TextInput
                    style={[styles.searchInput, { marginTop: 10 }]}
                    value={ownerKeySeed}
                    onChangeText={setOwnerKeySeed}
                    placeholder="Paste 64-character Owner private seed"
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                  />
                  <TouchableOpacity style={styles.approveBtn} onPress={handleImportOwnerKey}>
                    <Text style={styles.approveText}>SECURELY IMPORT OWNER KEY</Text>
                  </TouchableOpacity>
                  <Text style={styles.emptySub}>The seed is checked against the app's registered Owner public key and stored in Android secure storage. Never send it to anyone.</Text>
                </>
              )}
            </View>
          }
          renderItem={({ item }) => (
            <GlassCard style={styles.requestCard}>
              <View style={styles.requestTop}>
                <Avatar name={item.name} size={46} ring />
                <View style={styles.requestInfo}>
                  <Text style={styles.requestName}>
                    {item.name} {item.live ? '· LIVE' : ''}
                  </Text>
                  <Text style={styles.requestHandle}>
                    {item.handle}{item.peerId ? ' · #' + item.peerId : ''}
                  </Text>
                  <Text style={styles.requestMeta}>
                    Pseudonymous device request · {formatRelative(item.joinedAt)}
                  </Text>
                  <Text style={styles.requestMeta}>Only the device ID and request token are visible. Personal details are not transmitted.</Text>
                </View>
              </View>
              <View style={styles.requestActions}>
                <TouchableOpacity style={styles.rejectBtn} onPress={() => reject(item)}>
                  <Text style={styles.rejectText}>✕ REJECT</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.approveBtn} onPress={() => approve(item)}>
                  <Text style={styles.approveText}>✓ APPROVE DEVICE</Text>
                </TouchableOpacity>
              </View>
            </GlassCard>
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyIcon}>◈</Text>
              <NeonText style={styles.emptyText}>NO PENDING REQUESTS</NeonText>
              <Text style={styles.emptySub}>No device requests are currently visible. A requester can resend while this device is online.</Text>
            </View>
          }
        />
      )}

      {activeTab === 'accounts' && (
        <FlatList
          data={deviceAccounts}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listPad}
          ListHeaderComponent={
            <View style={styles.sessionSummary}>
              <Text style={styles.summaryText}>Account history recorded on this same installation. Deleted accounts remain listed and usernames can be reused. Accounts on other devices are not synced to this list yet.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <GlassCard style={styles.requestCard}>
              <View style={styles.requestTop}>
                <Avatar name={item.name || item.handle} size={42} />
                <View style={styles.requestInfo}>
                  <Text style={styles.requestName}>{item.name || 'Unnamed user'} {item.deletedAt ? '· DELETED' : '· ACCOUNT'}</Text>
                  <Text style={styles.requestHandle}>{item.handle || '@' + item.id}</Text>
                  <Text style={styles.requestMeta}>Created {formatRelative(item.createdAt)}{item.deletedAt ? ' · Deleted ' + formatRelative(item.deletedAt) : ''}</Text>
                  {!!item.about && <Text style={styles.requestMeta}>{item.about}</Text>}
                </View>
              </View>
            </GlassCard>
          )}
          ListEmptyComponent={<View style={styles.empty}><NeonText style={styles.emptyText}>NO ACCOUNTS YET</NeonText><Text style={styles.emptySub}>Accounts created on this installation will appear here.</Text></View>}
        />
      )}

      {activeTab === 'locations' && (
        selectedIp ? (
          <ScrollView contentContainerStyle={styles.listPad}>
            <TouchableOpacity style={styles.backRow} onPress={() => setSelectedIp(null)}>
              <Text style={styles.backLink}>◀ BACK TO LOCATIONS</Text>
            </TouchableOpacity>
            <View style={styles.detailCard}>
              <View style={styles.detailHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailLabel}>TRACKED IP ADDRESS</Text>
                  <Text style={styles.detailIp}>{selectedIp.ip}</Text>
                </View>
                <View style={[styles.authPill, isIpAuthorized(selectedIp.ip) ? styles.authPillOk : styles.authPillNo]}>
                  <Text style={[styles.authPillText, isIpAuthorized(selectedIp.ip) ? styles.authTextOk : styles.authTextNo]}>
                    {isIpAuthorized(selectedIp.ip) ? 'AUTHORIZED' : 'UNAPPROVED'}
                  </Text>
                </View>
              </View>

              <View style={styles.detailGrid}>
                <View style={styles.detailCell}>
                  <Text style={styles.detailLabel}>FIRST SEEN</Text>
                  <Text style={styles.detailValue}>{new Date(selectedIp.firstSeen).toLocaleString()}</Text>
                </View>
                <View style={styles.detailCell}>
                  <Text style={styles.detailLabel}>LAST SEEN</Text>
                  <Text style={styles.detailValue}>{formatRelative(selectedIp.lastSeen)}</Text>
                </View>
                <View style={styles.detailCell}>
                  <Text style={styles.detailLabel}>SIGHTINGS</Text>
                  <Text style={styles.detailValue}>{selectedIp.hitCount || 1}×</Text>
                </View>
                <View style={styles.detailCell}>
                  <Text style={styles.detailLabel}>NETWORK</Text>
                  <Text style={styles.detailValue}>{(selectedIp.networkType || 'unknown').toUpperCase()}</Text>
                </View>
              </View>

              {selectedIp.geo ? (
                <View style={styles.detailSection}>
                  <Text style={styles.sectionHeader}>GEO & LOCATION TELEMETRY</Text>
                  <Text style={styles.detailValue}>
                    {selectedIp.geo.city}, {selectedIp.geo.region}, {selectedIp.geo.country}
                  </Text>
                  <Text style={styles.detailSub}>ISP: {selectedIp.geo.isp || 'unknown'}</Text>
                  <Text style={styles.detailSub}>ORG: {selectedIp.geo.org || 'unknown'}</Text>
                  <Text style={styles.detailSub}>TIMEZONE: {selectedIp.geo.timezone || 'unknown'}</Text>
                  <Text style={styles.detailMono}>
                    COORDS: {selectedIp.geo.lat}, {selectedIp.geo.lon}
                  </Text>
                  <TouchableOpacity style={styles.mapBtn} onPress={() => openInMaps(selectedIp.geo)}>
                    <Text style={styles.mapBtnText}>◎ OPEN COORDINATES IN MAPS</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.detailSection}>
                  <Text style={styles.sectionHeader}>GEO & LOCATION TELEMETRY</Text>
                  <Text style={styles.detailSub}>Private/LAN IP address — no public geolocation data available.</Text>
                </View>
              )}

              {selectedIp.device && (
                <View style={styles.detailSection}>
                  <Text style={styles.sectionHeader}>DEVICE FINGERPRINT</Text>
                  <View style={styles.detailGrid}>
                    <View style={styles.detailCell}>
                      <Text style={styles.detailLabel}>BRAND / MODEL</Text>
                      <Text style={styles.detailValue}>
                        {selectedIp.device.brand || 'unknown'} {selectedIp.device.modelName || selectedIp.device.model || ''}
                      </Text>
                    </View>
                    <View style={styles.detailCell}>
                      <Text style={styles.detailLabel}>OS</Text>
                      <Text style={styles.detailValue}>
                        {selectedIp.device.osName || 'unknown'} {selectedIp.device.osVersion || ''}
                      </Text>
                    </View>
                    <View style={styles.detailCell}>
                      <Text style={styles.detailLabel}>TYPE</Text>
                      <Text style={styles.detailValue}>
                        {selectedIp.device.isTablet ? 'TABLET' : selectedIp.device.deviceType === 1 ? 'PHONE' : (selectedIp.device.platform || 'UNKNOWN').toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.detailCell}>
                      <Text style={styles.detailLabel}>DEVICE ID</Text>
                      <Text style={styles.detailMono}>{selectedIp.device.deviceId || 'unknown'}</Text>
                    </View>
                  </View>
                </View>
              )}

              <View style={styles.detailActions}>
                {isIpAuthorized(selectedIp.ip) ? (
                  <TouchableOpacity style={styles.rejectBtn} onPress={() => revokeIp(selectedIp.ip)}>
                    <Text style={styles.rejectText}>✕ REVOKE IP ACCESS</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity style={styles.approveBtn} onPress={() => approveIp(selectedIp.ip)}>
                    <Text style={styles.approveText}>✓ AUTHORIZE THIS IP</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </ScrollView>
        ) : (
          <FlatList
            data={filteredIps}
            keyExtractor={(item) => item.ip}
            contentContainerStyle={styles.listPad}
            ListHeaderComponent={
              <TextInput
                style={styles.searchInput}
                value={ipQuery}
                onChangeText={setIpQuery}
                placeholder="Filter by IP, city, country, ISP, device..."
                placeholderTextColor={Colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
              />
            }
            renderItem={({ item }) => {
              const auth = isIpAuthorized(item.ip);
              return (
                <TouchableOpacity style={styles.ipCard} onPress={() => setSelectedIp(item)} activeOpacity={0.8}>
                  <View style={styles.ipTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ipAddr}>{item.ip}</Text>
                      <Text style={styles.ipMeta}>
                        {item.geo ? item.geo.city + ', ' + item.geo.country : 'Private / LAN address'}
                      </Text>
                    </View>
                    <View style={[styles.authPill, auth ? styles.authPillOk : styles.authPillNo]}>
                      <Text style={[styles.authPillText, auth ? styles.authTextOk : styles.authTextNo]}>
                        {auth ? 'AUTHORIZED' : 'PENDING'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.ipBottom}>
                    <Text style={styles.ipSub}>
                      {item.device ? (item.device.brand || '') + ' ' + (item.device.modelName || item.device.platform || 'device') : 'unknown device'}
                      {' · '}{item.hitCount || 1}× · {formatRelative(item.lastSeen)}
                    </Text>
                    <TouchableOpacity
                      style={[styles.miniAction, auth ? styles.miniRevoke : styles.miniApprove]}
                      onPress={() => (auth ? revokeIp(item.ip) : approveIp(item.ip))}
                    >
                      <Text style={[styles.miniActionText, auth ? styles.authTextNo : styles.authTextOk]}>
                        {auth ? 'REVOKE' : 'APPROVE'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.emptyIcon}>◎</Text>
                <NeonText style={styles.emptyText}>NO IP RECORDS</NeonText>
                <Text style={styles.emptySub}>Tap Refresh Telemetry to capture device location.</Text>
              </View>
            }
          />
        )
      )}

      {activeTab === 'logs' && (
        <ScrollView contentContainerStyle={styles.listPad}>
          <Text style={styles.sectionHeader}>RETAINED OWNER ARCHIVE · THIS DEVICE</Text>
          <Text style={styles.emptySub}>Messages archived on this device remain here after self-destruct. This archive is local and does not automatically collect messages from other devices.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.channelChips}>
            {ownerChats.map((c) => {
              const active = selectedChatId === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.channelChip, active && styles.channelChipActive]}
                  onPress={() => setSelectedChatId(c.id)}
                >
                  <Text style={[styles.channelChipText, active && styles.channelChipTextActive]}>
                    {c.participantName}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {ownerChats.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyIcon}>▤</Text>
              <NeonText style={styles.emptyText}>NO ARCHIVED MESSAGES</NeonText>
              <Text style={styles.emptySub}>Messages sent or received on this device will appear here.</Text>
            </View>
          )}
          {selectedChat && (
            <View style={styles.logCard}>
              <Text style={styles.logHeader}>{selectedChat.participantName} · {selectedChat.participantHandle}</Text>
              {(selectedChat.messages || []).map((m) => (
                <View key={m.id} style={styles.logMsg}>
                  <View style={styles.logMsgTop}>
                    <Text style={[styles.logSender, m.isOwn && styles.logSenderOwn]}>
                      {m.isOwn ? 'SENT FROM THIS DEVICE' : ('FROM ' + (m.from || 'PEER'))}
                    </Text>
                    <Text style={styles.logTime}>{m.time}</Text>
                  </View>
                  <Text style={styles.logText}>{m.text}</Text>
                  {!!m.selfDestruct && <Text style={styles.logTime}>SELF-DESTRUCT MESSAGE · RETAINED IN OWNER ARCHIVE</Text>}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      {activeTab === 'reports' && (
        <ScrollView contentContainerStyle={styles.listPad}>
          <Text style={styles.sectionHeader}>SAFETY REPORTS · THIS DEVICE ONLY</Text>
          <Text style={styles.emptySub}>These reports are saved locally on this installation. They are not delivered to Owners on other devices until an authenticated reporting destination is configured.</Text>
          {safetyReports.map((report) => (
            <GlassCard key={report.id} style={styles.requestCard}>
              <Text style={styles.requestName}>REPORT · {formatRelative(report.createdAt)}</Text>
              <Text style={styles.requestMeta}>{report.details}</Text>
              <Text style={styles.requestMeta}>Status: saved locally · not remotely delivered</Text>
            </GlassCard>
          ))}
          {safetyReports.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyIcon}>⚑</Text>
              <NeonText style={styles.emptyText}>NO SAFETY REPORTS</NeonText>
              <Text style={styles.emptySub}>Reports saved on this installation will appear here.</Text>
            </View>
          )}
        </ScrollView>
      )}

      {activeTab === 'relays' && (
        <ScrollView contentContainerStyle={styles.listPad}>
          <Text style={styles.sectionHeader}>RELAY POOL HEALTH ({onlineRelays}/{relayHealth.length} ONLINE)</Text>
          <View style={styles.relayGroup}>
            {relayHealth.map((r, idx) => (
              <View key={r.url}>
                <View style={styles.relayRow}>
                  <View style={[styles.relayDot, { backgroundColor: relayStatusColor(r.status) }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.relayName}>{r.label}</Text>
                    <Text style={styles.relayUrl} numberOfLines={1}>{r.url}</Text>
                  </View>
                  <View style={styles.relayRight}>
                    <Text style={[styles.relayStatus, { color: relayStatusColor(r.status) }]}>
                      {(r.status || 'unknown').toUpperCase()}
                    </Text>
                    <Text style={styles.relayLatency}>
                      {r.latencyMs >= 0 ? r.latencyMs + ' ms' : '—'}
                    </Text>
                  </View>
                </View>
                {idx < relayHealth.length - 1 && <View style={styles.relayDivider} />}
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    paddingTop: Spacing.md,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { fontSize: 16, color: Colors.textSecondary },
  titleBlock: { flex: 1 },
  eyebrow: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 1.8, fontSize: 10 },
  title: {
    ...Typography.h2,
    color: Colors.textPrimary,
    textShadowColor: Colors.primary,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 10,
  },
  chatShortcutBtn: {
    backgroundColor: Colors.primaryGlow,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatShortcutText: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.8 },
  kpiGrid: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  kpiValue: { ...Typography.body, color: Colors.textPrimary, fontWeight: '800', fontSize: 17 },
  kpiLabel: { fontSize: 9, color: Colors.textMuted, fontWeight: '800', letterSpacing: 1, marginTop: 2 },
  quickActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  actionChip: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionChipText: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.6 },
  approveIpChip: {
    backgroundColor: Colors.successBg,
    borderWidth: 1,
    borderColor: Colors.success,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveIpText: { ...Typography.caption, color: Colors.success, fontWeight: '800', letterSpacing: 0.6 },
  killerChip: {
    backgroundColor: Colors.dangerBg,
    borderWidth: 1,
    borderColor: Colors.danger,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  killerText: { ...Typography.caption, color: Colors.danger, fontWeight: '800', letterSpacing: 0.6 },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  tabPill: {
    flex: 1,
    minHeight: 36,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabPillActive: {
    backgroundColor: Colors.primaryGlow,
    borderColor: Colors.primary,
  },
  tabText: { fontSize: 11, color: Colors.textMuted, fontWeight: '700' },
  tabTextActive: { color: Colors.primary, fontWeight: '800' },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.successBg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.success,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  toastText: { ...Typography.caption, color: Colors.success, fontWeight: '700', flex: 1 },
  toastClose: { ...Typography.caption, color: Colors.success, fontWeight: '800', paddingLeft: Spacing.md },
  listPad: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  sessionSummary: { marginBottom: Spacing.md },
  summaryText: { ...Typography.caption, color: Colors.textMuted, fontWeight: '700', letterSpacing: 0.5 },
  requestCard: {
    padding: Spacing.lg,
    marginBottom: Spacing.md,
    backgroundColor: Colors.glass,
    borderColor: Colors.glassBorder,
    ...Shadows.card,
  },
  requestTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.md },
  requestInfo: { flex: 1 },
  requestName: { ...Typography.body, fontWeight: '800', color: Colors.textPrimary },
  requestHandle: { ...Typography.caption, color: Colors.primary, fontWeight: '600', marginTop: 1 },
  requestMeta: { ...Typography.caption, color: Colors.textMuted, fontFamily: 'monospace', marginTop: 2 },
  requestActions: { flexDirection: 'row', gap: Spacing.sm },
  approveBtn: {
    flex: 1,
    backgroundColor: Colors.successBg,
    borderWidth: 1,
    borderColor: Colors.success,
    borderRadius: BorderRadius.full,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveText: { ...Typography.caption, color: Colors.success, fontWeight: '800', letterSpacing: 0.8 },
  rejectBtn: {
    flex: 1,
    backgroundColor: Colors.dangerBg,
    borderWidth: 1,
    borderColor: Colors.danger,
    borderRadius: BorderRadius.full,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectText: { ...Typography.caption, color: Colors.danger, fontWeight: '800', letterSpacing: 0.8 },
  searchInput: {
    backgroundColor: Colors.searchBg,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.full,
    color: Colors.textPrimary,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    fontSize: 15,
    marginBottom: Spacing.md,
  },
  ipCard: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  ipTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  ipAddr: { ...Typography.body, color: Colors.textPrimary, fontWeight: '800', fontFamily: 'monospace' },
  ipMeta: { ...Typography.caption, color: Colors.textSecondary, marginTop: 2 },
  ipBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    gap: Spacing.sm,
  },
  ipSub: { ...Typography.caption, color: Colors.textMuted, flex: 1 },
  authPill: { borderRadius: BorderRadius.full, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
  authPillOk: { backgroundColor: Colors.successBg, borderColor: Colors.success },
  authPillNo: { backgroundColor: Colors.warningBg, borderColor: Colors.warning },
  authPillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  authTextOk: { color: Colors.success },
  authTextNo: { color: Colors.warning },
  miniAction: { borderRadius: BorderRadius.full, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 5 },
  miniApprove: { borderColor: Colors.success, backgroundColor: Colors.successBg },
  miniRevoke: { borderColor: Colors.warning, backgroundColor: Colors.warningBg },
  miniActionText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  backRow: { marginBottom: Spacing.md },
  backLink: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.8 },
  detailCard: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
  },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.md },
  detailIp: { ...Typography.h2, color: Colors.primary, fontFamily: 'monospace', marginTop: 2 },
  detailLabel: { fontSize: 10, color: Colors.textMuted, fontWeight: '800', letterSpacing: 1 },
  detailValue: { ...Typography.bodySmall, color: Colors.textPrimary, fontWeight: '700', marginTop: 2 },
  detailSub: { ...Typography.caption, color: Colors.textSecondary, marginTop: 3 },
  detailMono: { ...Typography.caption, color: Colors.primary, fontFamily: 'monospace', marginTop: 4 },
  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs },
  detailCell: { width: '48%', marginBottom: Spacing.sm },
  detailSection: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  sectionHeader: {
    ...Typography.caption,
    color: Colors.textMuted,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: Spacing.sm,
  },
  mapBtn: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primaryGlow,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.full,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapBtnText: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.8 },
  detailActions: { marginTop: Spacing.lg, flexDirection: 'row' },
  channelChips: { gap: Spacing.sm, paddingBottom: Spacing.md },
  channelChip: {
    paddingHorizontal: Spacing.md,
    minHeight: 36,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.divider,
    backgroundColor: Colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelChipActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryGlow },
  channelChipText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700' },
  channelChipTextActive: { color: Colors.primary },
  logCard: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
  },
  logHeader: { ...Typography.body, color: Colors.textPrimary, fontWeight: '800', marginBottom: Spacing.md },
  logMsg: { paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.divider },
  logMsgTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  logSender: { ...Typography.caption, color: Colors.primary, fontWeight: '800' },
  logSenderOwn: { color: Colors.secondary },
  logTime: { ...Typography.caption, color: Colors.textMuted },
  logText: { ...Typography.bodySmall, color: Colors.textSecondary, lineHeight: 20 },
  relayGroup: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  relayRow: { flexDirection: 'row', alignItems: 'center', padding: Spacing.md, gap: Spacing.md },
  relayDot: { width: 10, height: 10, borderRadius: BorderRadius.full },
  relayName: { ...Typography.bodySmall, color: Colors.textPrimary, fontWeight: '700' },
  relayUrl: { ...Typography.caption, color: Colors.textMuted },
  relayRight: { alignItems: 'flex-end' },
  relayStatus: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  relayLatency: { ...Typography.caption, color: Colors.textSecondary, marginTop: 1 },
  relayDivider: { height: 1, backgroundColor: Colors.divider, marginLeft: 42 },
  empty: { alignItems: 'center', paddingVertical: Spacing.xxl },
  emptyIcon: { fontSize: 32, color: Colors.primary, opacity: 0.6, marginBottom: Spacing.sm },
  emptyText: { ...Typography.h3, color: Colors.textPrimary },
  emptySub: { ...Typography.caption, color: Colors.textMuted, marginTop: Spacing.xs },
});
