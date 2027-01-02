import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { MessageBubble, SelfDestructTimer, Avatar, DateChip, EncryptionNotice } from '../components';
import relayService from '../services/publicRelayService';

export default function ChatRoomScreen({ route, navigation }) {
  const chatParam = route?.params?.chat;
  const chatId = chatParam?.id || route?.params?.chatId || route?.params?.peerId || 'default_chat';
  const peerId = chatParam?.peerId || route?.params?.peerId || chatParam?.participantId || chatId;
  const chat = {
    id: chatId,
    peerId,
    participantId: chatParam?.participantId || peerId,
    participantName: chatParam?.participantName || route?.params?.contactName || 'Peer ' + peerId,
    participantHandle: chatParam?.participantHandle || '@' + String(peerId).toLowerCase(),
    status: chatParam?.status || 'online',
    messages: chatParam?.messages || [],
  };

  const [input, setInput] = useState('');
  const [selfDestruct, setSelfDestruct] = useState(false);
  const [destructSeconds, setDestructSeconds] = useState(10);
  const [messages, setMessages] = useState(() =>
    relayService.getChatMessages(chatId, chat?.messages || [])
  );
  const [transport, setTransport] = useState(() => relayService.getPeerTransport(peerId));
  const [now, setNow] = useState(() => Date.now());
  const flatListRef = useRef(null);

  const scrollEnd = () => setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);

  // Screen is keyed by chat id in the navigator, so state initializes per chat.
  useEffect(() => {
    scrollEnd();
  }, []);

  // Seed initial chat messages to AsyncStorage if empty, attempt WebRTC data channel
  // via public STUN servers, and subscribe to incoming P2P / relay updates.
  useEffect(() => {
    if (chat?.messages?.length) {
      relayService.seedChatMessages(chatId, chat.messages);
    }
    relayService.ensureDataChannel(peerId);

    const listener = (event) => {
      if (!event) return;
      if (event.type === 'transport' && event.peerId === peerId) {
        setTransport(event.transport || 'relay');
        return;
      }
      if (event.chatId === chatId) {
        setMessages([...relayService.getChatMessages(chatId, chat?.messages || [])]);
        if (event.transport) setTransport(event.transport);
        scrollEnd();
      }
    };
    const unsubscribe = relayService.subscribe(listener);
    return () => {
      unsubscribe();
    };
  }, [chatId, peerId, chat?.messages]);

  // Live 1-second countdown + automatic burn/prune for BOTH outgoing and
  // incoming self-destruct messages from the user's perspective.
  const hasExpiring = messages.some((m) => !!m.expiresAt || !!m.selfDestruct);
  useEffect(() => {
    if (!hasExpiring) return undefined;
    const tick = setInterval(() => {
      setNow(Date.now());
      const pruned = relayService.pruneExpiredMessages(chatId);
      if (pruned) {
        setMessages([...relayService.getChatMessages(chatId, [])]);
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [hasExpiring, chatId]);

  const sendMessage = () => {
    if (!input.trim()) return;
    const text = input.trim();
    try {
      const ttl = selfDestruct ? destructSeconds : null;
      const result = relayService.sendDirectMessage(chatId, text, chat?.participantName, {
        peerId,
        selfDestruct: ttl,
      });
      setInput('');
      setTransport(result.transport || 'relay');
      setNow(Date.now());
      setMessages([...relayService.getChatMessages(chatId, chat?.messages || [])]);
      scrollEnd();
    } catch (error) {
      Alert.alert('Message not sent', error?.message || 'The recipient identity key is not ready. Ask them to open Daakuverse while connected, then try again.');
    }
  };

  const micPress = () => Alert.alert('Voice message', 'Hold to record — voice notes are not enabled in this build.');

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
    >
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Text style={styles.backText}>◀</Text>
        </TouchableOpacity>
        <Avatar name={chat?.participantName || 'Chat'} size={40} online={chat?.status === 'online'} />
        <View style={styles.chatHeader}>
          <Text style={styles.chatName} numberOfLines={1}>{chat?.participantName || 'Chat'}</Text>
          <Text style={styles.chatStatus} numberOfLines={1}>
            {chat?.participantHandle || ''}{chat?.status ? ' · ' + (chat.status === 'online' ? 'online' : 'last seen recently') : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => navigation.navigate('Call', { contactName: chat?.participantName || 'Unknown', peerId, mode: 'video' })}
          accessibilityLabel="Video call"
        >
          <Text style={styles.callText}>▣</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => navigation.navigate('Call', { contactName: chat?.participantName || 'Unknown', peerId, mode: 'voice' })}
          accessibilityLabel="Voice call"
        >
          <Text style={styles.callText}>☎</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.options}>
        <View style={styles.optionsLeft}>
          <Text style={{ color: Colors.warning, fontSize: 10, fontWeight: '800' }}>EXPERIMENTAL E2E · NOT AUDITED</Text>
          <View style={[styles.transportChip, transport === 'webrtc' && styles.transportChipDirect]}>
            <Text style={[styles.transportText, transport === 'webrtc' && styles.transportTextDirect]}>
              {transport === 'webrtc' ? '⚡ DIRECT' : '● CONNECTED'}
            </Text>
          </View>
        </View>
        <View style={styles.optionsRight}>
          {selfDestruct && (
            <View style={styles.destructControl}>
              <TouchableOpacity
                style={styles.destructBtn}
                onPress={() => setDestructSeconds(Math.max(5, destructSeconds - 5))}
                accessibilityLabel="Decrease timer"
              >
                <Text style={styles.destructBtnText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.destructValue}>{destructSeconds}s</Text>
              <TouchableOpacity
                style={styles.destructBtn}
                onPress={() => setDestructSeconds(destructSeconds + 5)}
                accessibilityLabel="Increase timer"
              >
                <Text style={styles.destructBtnText}>+</Text>
              </TouchableOpacity>
            </View>
          )}
          <TouchableOpacity
            style={[styles.destructIconBtn, selfDestruct && styles.destructIconBtnActive]}
            onPress={() => setSelfDestruct(!selfDestruct)}
            accessibilityLabel="Toggle self-destruct"
          >
            <Text style={[styles.destructIconText, selfDestruct && styles.destructIconTextActive]}>
              ⏱
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        ref={flatListRef}
        style={styles.list}
        data={messages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <>
            <DateChip label="TODAY" />
            <EncryptionNotice text="Messages use peer-key ECDH and authenticated encryption. This implementation is experimental and has not been independently audited; avoid sharing highly sensitive information." />
            <View style={styles.retentionNotice}>
              <Text style={styles.retentionNoticeText}>OWNER ARCHIVE NOTICE: Messages may be retained in an Owner archive on this device, including messages with self-destruct enabled. The archive is local to this device and is not automatically synced to other devices.</Text>
            </View>
          </>
        }
        ListEmptyComponent={<Text style={styles.empty}>No messages yet. Say hello.</Text>}
        renderItem={({ item }) => (
          <View style={styles.messageWrapper}>
            <MessageBubble message={item} isOwn={item.isOwn} status={item.status} />
            {!!item.selfDestruct && (
              <SelfDestructTimer
                seconds={item.selfDestruct}
                expiresAt={item.expiresAt}
                now={now}
                isOwn={!!item.isOwn}
              />
            )}
          </View>
        )}
      />

      <View style={styles.inputContainer}>
        <View style={[styles.inputRow, selfDestruct && styles.inputRowDestruct]}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder={selfDestruct ? 'Self-destruct message (' + destructSeconds + 's)...' : 'Message...'}
            placeholderTextColor={Colors.textMuted}
            returnKeyType="send"
            onSubmitEditing={sendMessage}
            blurOnSubmit={false}
          />
          <TouchableOpacity
            style={[styles.sendBtn, !input.trim() && styles.sendBtnIdle]}
            onPress={sendMessage}
            disabled={!input.trim()}
            accessibilityLabel="Send message"
          >
            <Text style={styles.sendText}>➤</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.micBtn} onPress={micPress} accessibilityLabel="Voice message">
            <Text style={styles.micText}>🎙</Text>
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.chatBgPattern },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    borderBottomWidth: 1, borderBottomColor: Colors.divider, backgroundColor: Colors.surface,
  },
  iconBtn: {
    width: 44, height: 44, borderRadius: BorderRadius.full,
    alignItems: 'center', justifyContent: 'center',
  },
  backText: { fontSize: 18, color: Colors.textSecondary },
  chatHeader: { flex: 1 },
  chatName: { ...Typography.body, fontWeight: '700', color: Colors.textPrimary },
  chatStatus: { ...Typography.caption, color: Colors.textSecondary },
  callText: { fontSize: 20, color: Colors.primary },
  options: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'nowrap',
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
    backgroundColor: Colors.surfaceLow,
  },
  optionsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexShrink: 1,
  },
  optionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  transportChip: {
    paddingHorizontal: Spacing.sm, paddingVertical: 3,
    borderRadius: BorderRadius.full, borderWidth: 1,
    borderColor: Colors.divider, backgroundColor: Colors.surfaceElevated,
  },
  transportChipDirect: {
    borderColor: Colors.online, backgroundColor: 'rgba(0, 255, 136, 0.12)',
  },
  transportText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700', fontSize: 10, letterSpacing: 0.5 },
  transportTextDirect: { color: Colors.online },
  destructIconBtn: {
    width: 34,
    height: 34,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.divider,
    backgroundColor: Colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  destructIconBtnActive: {
    borderColor: Colors.accent,
    backgroundColor: Colors.accentGlow,
  },
  destructIconText: { fontSize: 16, color: Colors.textSecondary },
  destructIconTextActive: { color: Colors.accent },
  destructControl: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  destructBtn: {
    width: 26, height: 26, borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  destructBtnText: { color: Colors.textPrimary, fontSize: 14, fontWeight: '700', lineHeight: 16 },
  destructValue: { ...Typography.caption, color: Colors.accent, fontWeight: '800', fontSize: 11, minWidth: 24, textAlign: 'center' },
  list: { flex: 1, flexShrink: 1, minHeight: 0 },
  listContent: { paddingHorizontal: Spacing.sm, paddingBottom: Spacing.lg, paddingTop: Spacing.sm, flexGrow: 1 },
  retentionNotice: {
    marginHorizontal: Spacing.sm,
    marginBottom: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.warning,
    backgroundColor: Colors.warningBg,
  },
  retentionNoticeText: {
    ...Typography.caption,
    color: Colors.warning,
    lineHeight: 17,
  },
  messageWrapper: { marginBottom: Spacing.xs },
  empty: { ...Typography.bodySmall, color: Colors.textMuted, textAlign: 'center', paddingVertical: Spacing.xl },
  inputContainer: {
    flexShrink: 0,
    width: '100%',
    zIndex: 10,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Platform.OS === 'android' ? 44 : 28,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    backgroundColor: Colors.searchBg,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderRadius: BorderRadius.full,
    paddingLeft: Spacing.lg,
    paddingRight: Spacing.xs,
  },
  inputRowDestruct: {
    borderColor: Colors.accent,
  },
  input: { flex: 1, minWidth: 0, color: Colors.textPrimary, paddingVertical: Spacing.sm, fontSize: 16, minHeight: 44 },
  sendBtn: {
    backgroundColor: Colors.primary, borderRadius: BorderRadius.full,
    width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginLeft: Spacing.xs,
  },
  sendBtnIdle: { opacity: 0.4 },
  sendText: { fontSize: 17, color: Colors.onPrimary, fontWeight: '700' },
  micBtn: {
    width: 40, height: 40, borderRadius: BorderRadius.full,
    alignItems: 'center', justifyContent: 'center', marginLeft: Spacing.xs,
    backgroundColor: Colors.surfaceElevated, borderWidth: 1, borderColor: Colors.divider,
  },
  micText: { fontSize: 16 },
});
