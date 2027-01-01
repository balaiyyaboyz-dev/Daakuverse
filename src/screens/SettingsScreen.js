import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, TextInput } from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { NeonText, Avatar, SectionListRow } from '../components';
import QrCode from '../components/QrCode';
import { approvedUsers, blockedContacts, chats } from '../data/mock';
import relayService from '../services/publicRelayService';

function relayStatusColor(status) {
  switch (status) {
    case 'online': return Colors.online;
    case 'connecting': return Colors.warning;
    case 'error': return Colors.danger;
    case 'offline': return Colors.accent;
    default: return Colors.textMuted;
  }
}

export default function SettingsScreen({ route, navigation, userId: userIdProp, userName: userNameProp, onBlock: onBlockProp, onReport: onReportProp, onDeleteAccount: onDeleteAccountProp }) {
  const userId = userIdProp ?? route?.params?.userId;
  const userName = userNameProp ?? route?.params?.userName;
  const onBlock = onBlockProp ?? route?.params?.onBlock;
  const onReport = onReportProp ?? route?.params?.onReport;
  const onDeleteAccount = onDeleteAccountProp ?? route?.params?.onDeleteAccount;
  const [blocked, setBlocked] = useState(userId ? blockedContacts[userId] || [] : []);
  const [reportText, setReportText] = useState('');
  const [peerId, setPeerId] = useState(() => relayService.getPeerId());
  const [qrPayload, setQrPayload] = useState(() => relayService.getShareablePayload());
  const [relayHealth, setRelayHealth] = useState(() => relayService.getRelayHealth());
  const [dataStats, setDataStats] = useState(() => relayService.getDataStats());
  const [exportedKey, setExportedKey] = useState('');
  const [importVisible, setImportVisible] = useState(false);
  const [importInput, setImportInput] = useState('');

  useEffect(() => {
    const refresh = () => {
      setPeerId(relayService.getPeerId());
      setQrPayload(relayService.getShareablePayload());
      setRelayHealth(relayService.getRelayHealth());
      setDataStats(relayService.getDataStats());
    };
    refresh();
    const unsubscribe = relayService.subscribe((event) => {
      if (!event || event.type === 'relay_health' || event.type === 'identity_updated' || event.type === 'lan_discovery') {
        refresh();
      }
    });
    const timer = setInterval(refresh, 4000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);

  const displayName = userName || 'Temporary User';
  const handle = userId ? '@' + String(userId).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16) : '@temporary';
  const onlineCount = relayHealth.filter((r) => r.status === 'online').length;

  const handleExportKey = () => {
    const raw = relayService.exportAccountKey();
    setExportedKey(raw);
    Alert.alert(
      'Account Key Exported',
      'Copy and save the JSON key shown below. It restores your Peer ID #' + relayService.getPeerId() + ' on any device.'
    );
  };

  const handleImportKey = async () => {
    const raw = importInput.trim();
    if (!raw) {
      Alert.alert('Import Key', 'Paste your exported account key JSON first.');
      return;
    }
    const ok = await relayService.importAccountKey(raw);
    if (ok) {
      setPeerId(relayService.getPeerId());
      setQrPayload(relayService.getShareablePayload());
      setImportInput('');
      setImportVisible(false);
      Alert.alert('Identity Restored', 'Your Peer ID is now #' + relayService.getPeerId() + '.');
    } else {
      Alert.alert('Invalid Key', 'The backup JSON could not be parsed. Please check and try again.');
    }
  };

  const handleBlock = (contactId) => {
    if (typeof onBlock === 'function') onBlock(contactId);
    setBlocked((prev) => (prev.includes(contactId) ? prev : [...prev, contactId]));
    Alert.alert('Contact blocked');
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete Account',
      'Your account will appear deleted to you. The owner can restore it later.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: typeof onDeleteAccount === 'function' ? onDeleteAccount : undefined },
      ]
    );
  };

  const submitReport = () => {
    if (!reportText.trim()) {
      Alert.alert('Report', 'Describe the message before submitting.');
      return;
    }
    if (typeof onReport === 'function') onReport(reportText.trim());
    setReportText('');
  };

  const firstContact = approvedUsers[0];

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Text style={styles.backText}>◀</Text>
        </TouchableOpacity>
        <NeonText style={styles.title}>SETTINGS</NeonText>
        <View style={styles.spacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.profileCard}>
          <Avatar name={displayName} size={72} ring />
          <Text style={styles.profileName}>{displayName}</Text>
          <Text style={styles.profileHandle}>{handle}</Text>
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{chats.length}</Text>
              <Text style={styles.statLabel}>Chats</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statValue}>{blocked.length}</Text>
              <Text style={styles.statLabel}>Blocked</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statValue}>24h</Text>
              <Text style={styles.statLabel}>Temp account</Text>
            </View>
          </View>
        </View>

        <Text style={styles.sectionTitle}>MY PEER IDENTITY & QR</Text>
        <View style={styles.identityCard}>
          <Text style={styles.peerIdLabel}>6-CHARACTER PEER ID</Text>
          <NeonText style={styles.peerIdValue}>{peerId}</NeonText>
          <View style={styles.qrFrame}>
            <QrCode value={qrPayload || peerId} size={172} />
          </View>
          <Text style={styles.qrHint}>
            Scan this QR code or share #{peerId} to connect directly without a server.
          </Text>
          <View style={styles.keyBtnRow}>
            <TouchableOpacity style={styles.keyBtn} onPress={handleExportKey} accessibilityLabel="Export account key">
              <Text style={styles.keyBtnText}>EXPORT ACCOUNT KEY</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.keyBtn, styles.keyBtnSecondary]}
              onPress={() => setImportVisible(!importVisible)}
              accessibilityLabel="Import account key"
            >
              <Text style={styles.keyBtnSecondaryText}>IMPORT ACCOUNT KEY</Text>
            </TouchableOpacity>
          </View>
          {!!exportedKey && (
            <View style={styles.keyBox}>
              <Text style={styles.keyBoxLabel}>BACKUP KEY (SELECT & COPY)</Text>
              <TextInput
                style={styles.keyInput}
                value={exportedKey}
                editable={false}
                selectTextOnFocus
                multiline
              />
            </View>
          )}
          {importVisible && (
            <View style={styles.keyBox}>
              <Text style={styles.keyBoxLabel}>PASTE ACCOUNT KEY JSON</Text>
              <TextInput
                style={styles.keyInput}
                value={importInput}
                onChangeText={setImportInput}
                placeholder='{"peerId":"ABC234","keypair":{...}}'
                placeholderTextColor={Colors.textMuted}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity style={styles.restoreBtn} onPress={handleImportKey} accessibilityLabel="Confirm import key">
                <Text style={styles.restoreBtnText}>RESTORE IDENTITY</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <Text style={styles.sectionTitle}>RELAY HEALTH ({onlineCount}/{relayHealth.length} ONLINE)</Text>
        <View style={styles.group}>
          <View style={styles.efficiencyBar}>
            <Text style={styles.efficiencyTitle}>
              SMART ROUTING · {dataStats.primaryRelay ? 'PRIMARY: ' + dataStats.primaryRelay.toUpperCase() : 'OFFLINE QUEUE'}
            </Text>
            <Text style={styles.efficiencyMeta}>
              Sent: {(dataStats.bytesSent / 1024).toFixed(1)} KB · Saved: {(dataStats.bytesSavedBySmartRouting / 1024).toFixed(1)} KB · Failovers: {dataStats.failovers}
              {dataStats.pendingOutbox > 0 ? ' · Outbox: ' + dataStats.pendingOutbox : ''}
            </Text>
          </View>
          {relayHealth.map((relay, idx) => (
            <View key={relay.url}>
              <View style={styles.relayRow}>
                <View style={[styles.relayDot, { backgroundColor: relayStatusColor(relay.status) }]} />
                <View style={styles.relayInfo}>
                  <Text style={styles.relayLabel}>{relay.label}</Text>
                  <Text style={styles.relayUrl} numberOfLines={1}>{relay.url}</Text>
                </View>
                <View style={styles.relayMetrics}>
                  <Text style={[styles.relayStatus, { color: relayStatusColor(relay.status) }]}>
                    {(relay.status || 'unknown').toUpperCase()}
                  </Text>
                  <Text style={styles.relayLatency}>
                    {relay.latencyMs >= 0 ? relay.latencyMs + ' ms' : '—'}
                  </Text>
                </View>
              </View>
              {idx < relayHealth.length - 1 && <View style={styles.relayDivider} />}
            </View>
          ))}
        </View>

        <Text style={styles.sectionTitle}>PRIVACY</Text>
        <View style={styles.group}>
          <SectionListRow
            icon="⛔"
            title="Block Contact"
            subtitle={firstContact ? 'Prevent ' + firstContact.name + ' from messaging you' : 'Prevent a contact from messaging you'}
            onPress={() => handleBlock(firstContact ? firstContact.id : 'user_1')}
          />
          <View style={styles.rowDivider} />
          <SectionListRow
            icon="⚑"
            title="Report Message"
            subtitle="Flag a message for owner review"
            onPress={() => Alert.alert('Report', 'Use the report box below to describe the message.')}
          />
        </View>

        <Text style={styles.sectionTitle}>BLOCKED CONTACTS</Text>
        <View style={styles.group}>
          {blocked.length === 0 ? (
            <Text style={styles.emptyText}>No blocked contacts</Text>
          ) : blocked.map((item) => {
            const contact = approvedUsers.find((u) => u.id === item);
            return (
              <SectionListRow
                key={item}
                icon="⛔"
                title={contact ? contact.name : item}
                subtitle={contact ? contact.handle : 'Blocked contact'}
                showChevron={false}
              />
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>REPORT A MESSAGE</Text>
        <View style={styles.groupPad}>
          <TextInput
            style={styles.reportInput}
            value={reportText}
            onChangeText={setReportText}
            placeholder="Describe the message to report..."
            placeholderTextColor={Colors.textMuted}
            multiline
            numberOfLines={3}
          />
          <TouchableOpacity style={styles.reportBtn} onPress={submitReport} accessibilityLabel="Submit report">
            <Text style={styles.reportBtnText}>SUBMIT REPORT</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionTitle}>DANGER ZONE</Text>
        <View style={[styles.group, styles.dangerGroup]}>
          <SectionListRow
            icon="🗑"
            title="Delete Account"
            subtitle="Appear deleted (owner can restore)"
            danger
            onPress={handleDelete}
          />
        </View>
        <Text style={styles.footerNote}>DaakuVerse · Temporary accounts expire in 24 hours.</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 18, color: Colors.textSecondary },
  title: {
    ...Typography.h2, color: Colors.primary,
    textShadowColor: Colors.primary, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 10,
  },
  spacer: { width: 44 },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  profileCard: { alignItems: 'center', paddingVertical: Spacing.lg },
  profileName: { ...Typography.h3, color: Colors.textPrimary, marginTop: Spacing.md },
  profileHandle: { ...Typography.bodySmall, color: Colors.textSecondary, marginTop: 2 },
  statsRow: {
    flexDirection: 'row', alignItems: 'center', marginTop: Spacing.lg,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.divider,
    borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.xl, paddingVertical: Spacing.md,
  },
  stat: { alignItems: 'center', minWidth: 72 },
  statValue: { ...Typography.body, color: Colors.textPrimary, fontWeight: '800' },
  statLabel: { ...Typography.caption, color: Colors.textMuted, marginTop: 2 },
  statDivider: { width: 1, height: 28, backgroundColor: Colors.divider },
  sectionTitle: {
    ...Typography.caption, color: Colors.textMuted, fontWeight: '800', letterSpacing: 1.5,
    marginTop: Spacing.xl, marginBottom: Spacing.sm, marginLeft: Spacing.xs,
  },
  group: {
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.divider,
    borderRadius: BorderRadius.lg, overflow: 'hidden',
  },
  dangerGroup: { borderColor: Colors.danger, backgroundColor: Colors.dangerBg },
  groupPad: {
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.divider,
    borderRadius: BorderRadius.lg, padding: Spacing.md,
  },
  rowDivider: { height: 1, backgroundColor: Colors.divider, marginLeft: 76 },
  emptyText: { ...Typography.bodySmall, color: Colors.textMuted, padding: Spacing.lg },
  reportInput: {
    backgroundColor: Colors.surfaceLow, borderWidth: 1, borderColor: Colors.border,
    borderRadius: BorderRadius.md, color: Colors.textPrimary,
    padding: Spacing.md, fontSize: 16, minHeight: 84, textAlignVertical: 'top',
  },
  reportBtn: {
    backgroundColor: Colors.accent, borderRadius: BorderRadius.full,
    minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: Spacing.md,
  },
  reportBtnText: { ...Typography.bodySmall, fontWeight: '800', color: Colors.onAccent, letterSpacing: 1 },
  footerNote: { ...Typography.caption, color: Colors.textMuted, textAlign: 'center', marginTop: Spacing.xl },
  identityCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    alignItems: 'center',
  },
  peerIdLabel: { ...Typography.caption, color: Colors.textMuted, fontWeight: '700', letterSpacing: 1.5 },
  peerIdValue: {
    ...Typography.h1,
    color: Colors.primary,
    letterSpacing: 6,
    marginTop: Spacing.xs,
    marginBottom: Spacing.md,
    textShadowColor: Colors.primary,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 12,
  },
  qrFrame: {
    padding: Spacing.sm,
    backgroundColor: '#ffffff',
    borderRadius: BorderRadius.lg,
    marginBottom: Spacing.md,
  },
  qrHint: { ...Typography.caption, color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.md },
  keyBtnRow: { flexDirection: 'row', gap: Spacing.sm, width: '100%' },
  keyBtn: {
    flex: 1,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  keyBtnText: { ...Typography.caption, color: Colors.onPrimary, fontWeight: '800', letterSpacing: 0.6, textAlign: 'center' },
  keyBtnSecondary: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  keyBtnSecondaryText: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.6, textAlign: 'center' },
  keyBox: { width: '100%', marginTop: Spacing.md },
  keyBoxLabel: { ...Typography.caption, color: Colors.textMuted, fontWeight: '700', letterSpacing: 1, marginBottom: Spacing.xs },
  keyInput: {
    backgroundColor: Colors.surfaceLow,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    color: Colors.textPrimary,
    fontFamily: 'monospace',
    fontSize: 12,
    padding: Spacing.sm,
    minHeight: 68,
    textAlignVertical: 'top',
  },
  restoreBtn: {
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.full,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  restoreBtnText: { ...Typography.caption, color: '#04120a', fontWeight: '800', letterSpacing: 0.8 },
  relayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  relayDot: { width: 10, height: 10, borderRadius: BorderRadius.full },
  relayInfo: { flex: 1 },
  relayLabel: { ...Typography.bodySmall, color: Colors.textPrimary, fontWeight: '700' },
  relayUrl: { ...Typography.caption, color: Colors.textMuted, marginTop: 1 },
  relayMetrics: { alignItems: 'flex-end' },
  relayStatus: { ...Typography.caption, fontWeight: '800', letterSpacing: 0.6 },
  relayLatency: { ...Typography.caption, color: Colors.textSecondary, marginTop: 1 },
  relayDivider: { height: 1, backgroundColor: Colors.divider, marginLeft: 42 },
  efficiencyBar: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.primaryGlow,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  efficiencyTitle: { ...Typography.caption, color: Colors.primary, fontWeight: '800', letterSpacing: 0.8 },
  efficiencyMeta: { ...Typography.caption, color: Colors.textSecondary, marginTop: 2, fontSize: 11 },
});
