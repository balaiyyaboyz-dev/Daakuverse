import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, SafeAreaView, Alert, ScrollView,
} from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';
import { NeonText, PostCard, Avatar } from '../components';
import relayService, { ANON_LOBBY_TOPIC } from '../services/publicRelayService';

const COMMUNITIES = [
  { id: 'all', label: 'All', color: Colors.primary },
  { id: 'void', label: 'r/void', color: Colors.accent },
  { id: 'signals', label: 'r/signals', color: Colors.secondary },
  { id: 'deaddrop', label: 'r/deaddrop', color: Colors.warning },
];

const SORTS = [
  { id: 'best', label: 'Best' },
  { id: 'new', label: 'New' },
  { id: 'top', label: 'Top' },
];

const SEED_POSTS = [
  {
    id: 'p1', community: 'r/void', color: Colors.accent, author: 'u/anon_7f2', time: '2h',
    title: 'Dead drop moved again', score: 128,
    text: 'Sector 7 locker is empty. New coordinates in the usual place — check your encrypted thread before 18:00.',
    commentCount: 2,
    commentsList: [
      { id: 'c1', author: 'u/anon_91', time: '1h', text: 'Confirmed, received.' },
      { id: 'c2', author: 'u/anon_03', time: '44m', text: 'Switching channels now.' },
    ],
  },
  {
    id: 'p2', community: 'r/signals', color: Colors.secondary, author: 'u/anon_44', time: '5h',
    title: 'They are watching — rotate keys',
    score: 342,
    text: 'Reminder for everyone in temporary accounts: rotate your channel keys weekly and never reuse handles across hubs.',
    commentCount: 1,
    commentsList: [
      { id: 'c3', author: 'u/anon_7f2', time: '4h', text: 'Guide pinned in r/signals wiki.' },
    ],
  },
  {
    id: 'p3', community: 'r/deaddrop', color: Colors.warning, author: 'u/anon_12', time: '1d',
    title: 'Package delivered',
    score: 86,
    text: 'Anonymous broadcast channel active. Viewer transmission received and logged. Keep it brief, keep it clean.',
    commentCount: 0,
    commentsList: [],
  },
];

export default function AnonymousChatScreen({ navigation, route }) {
  const preferredPeerIds = route?.params?.preferredPeerIds || [];
  const [posts, setPosts] = useState(SEED_POSTS);
  const [input, setInput] = useState('');
  const [community, setCommunity] = useState('all');
  const [sort, setSort] = useState('best');
  const [matchedPeerId, setMatchedPeerId] = useState(null);
  const [lobbyStatus, setLobbyStatus] = useState('matching');
  const matchedPeerRef = useRef(null);
  const idRef = useRef(10);

  useEffect(() => {
    const unsubscribe = relayService.subscribe((event) => {
      if (!event) return;
      if (event.type === 'lobby_matched') {
        matchedPeerRef.current = event.peerId || null;
        setMatchedPeerId(event.peerId || null);
        setLobbyStatus(event.peerId ? 'matched' : 'waiting');
      } else if (event.type === 'lobby_peer' && !matchedPeerRef.current) {
        relayService.joinAnonymousLobby(preferredPeerIds);
      } else if (event.type === 'lobby_post' && event.post && event.post.from !== relayService.getPeerId()) {
        const incoming = event.post;
        setPosts((prev) => {
          if (prev.some((p) => p.id === incoming.id)) return prev;
          return [{
            id: incoming.id || 'lp_in_' + Date.now(),
            community: incoming.community || 'r/void',
            color: Colors.accent,
            author: 'u/anon_' + String(incoming.from || 'peer').slice(0, 4).toLowerCase(),
            time: 'now',
            title: '',
            score: 1,
            text: incoming.text || '',
            commentCount: 0,
            commentsList: [],
          }, ...prev];
        });
      }
    });

    relayService.joinAnonymousLobby(preferredPeerIds);

    // Burn-on-exit: wipe ephemeral anonymous lobby history when leaving the screen
    return () => {
      unsubscribe();
      relayService.clearLobbyHistory();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNextPeer = () => {
    const nextPeer = relayService.nextAnonymousPeer(matchedPeerId);
    setMatchedPeerId(nextPeer);
    setLobbyStatus(nextPeer ? 'matched' : 'waiting');
    if (nextPeer) {
      setPosts(SEED_POSTS);
    } else {
      Alert.alert(
        'Searching lobby',
        'No other peer is available right now on ' + ANON_LOBBY_TOPIC + '. Waiting for a new random peer.'
      );
    }
  };

  const visible = posts
    .filter((p) => community === 'all' || p.community === 'r/' + community)
    .slice()
    .sort((a, b) => {
      if (sort === 'top' || sort === 'best') return (b.score || 0) - (a.score || 0);
      return b.id.localeCompare(a.id);
    });

  const createPost = () => {
    const text = input.trim();
    if (!text) return;
    idRef.current += 1;
    const comm = COMMUNITIES.find((c) => c.id === community);
    const targetCommunity = community === 'all' ? 'r/void' : 'r/' + community;
    const created = relayService.addLobbyPost(text, { community: targetCommunity });
    setPosts((prev) => [{
      id: created?.id || ('p_new_' + idRef.current),
      community: targetCommunity,
      color: comm ? comm.color : Colors.accent,
      author: matchedPeerId ? 'u/anon_you → #' + matchedPeerId : 'u/anon_you',
      time: 'now',
      title: '',
      score: 1,
      text,
      commentCount: 0,
      commentsList: [],
    }, ...prev]);
    setInput('');
    setSort('new');
  };

  const sharePost = (post) => Alert.alert('Share post', 'Link copied for: ' + (post.title || post.text.slice(0, 48) + '…'));

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <Text style={styles.backText}>◀</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <NeonText style={styles.title}>HUBS</NeonText>
          <Text style={styles.subtitle}>ANONYMOUS FEED</Text>
        </View>
        <Avatar name="Anon" size={36} />
      </View>

      <View style={styles.lobbyBar}>
        <View style={styles.lobbyInfo}>
          <View style={[styles.lobbyDot, lobbyStatus === 'matched' ? styles.lobbyDotOnline : styles.lobbyDotWaiting]} />
          <View style={styles.lobbyTextWrap}>
            <Text style={styles.lobbyLabel}>
              {matchedPeerId ? 'MATCHED: #' + matchedPeerId : 'LOBBY: SEARCHING PEER…'}
            </Text>
            <Text style={styles.lobbyTopic} numberOfLines={1}>
              {ANON_LOBBY_TOPIC} · burns on exit
            </Text>
          </View>
        </View>
        <TouchableOpacity style={styles.nextPeerBtn} onPress={handleNextPeer} accessibilityLabel="Next peer">
          <Text style={styles.nextPeerText}>NEXT PEER ↻</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {COMMUNITIES.map((c) => (
          <TouchableOpacity
            key={c.id}
            style={[styles.communityChip, community === c.id && styles.chipActive]}
            onPress={() => setCommunity(c.id)}
            accessibilityLabel={c.label}
          >
            <View style={[styles.dot, { backgroundColor: c.color }]} />
            <Text style={[styles.chipText, community === c.id && styles.chipTextActive]}>{c.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={styles.sortRow}>
        {SORTS.map((s) => (
          <TouchableOpacity
            key={s.id}
            style={[styles.sortPill, sort === s.id && styles.sortPillActive]}
            onPress={() => setSort(s.id)}
          >
            <Text style={[styles.sortText, sort === s.id && styles.sortTextActive]}>
              {s.id === 'top' ? '▲ ' : s.id === 'new' ? '✦ ' : '⬢ '}{s.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={visible}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={<Text style={styles.empty}>No posts in this hub yet. Start the thread below.</Text>}
        renderItem={({ item }) => <PostCard post={item} onShare={sharePost} style={styles.post} />}
      />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.inputContainer}>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Post anonymously to this hub..."
            placeholderTextColor={Colors.textMuted}
            maxLength={280}
            returnKeyType="send"
            onSubmitEditing={createPost}
          />
          <TouchableOpacity style={styles.sendBtn} onPress={createPost} accessibilityLabel="Create post">
            <Text style={styles.sendText}>POST</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.inputHint}>No identity required · Posts are public to all viewers · Max 280 chars</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
  headerCenter: { flex: 1, alignItems: 'flex-start' },
  title: {
    ...Typography.h2, color: Colors.accent,
    textShadowColor: Colors.accent, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 10,
  },
  subtitle: { ...Typography.caption, color: Colors.textMuted, fontWeight: '700', letterSpacing: 2 },
  chipRow: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: Spacing.sm, alignItems: 'center' },
  communityChip: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, minHeight: 36,
    paddingHorizontal: Spacing.md, borderRadius: BorderRadius.full,
    borderWidth: 1, borderColor: Colors.divider, backgroundColor: Colors.surfaceElevated,
  },
  chipActive: { borderColor: Colors.accent, backgroundColor: Colors.accentGlow },
  dot: { width: 10, height: 10, borderRadius: 999 },
  chipText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700' },
  chipTextActive: { color: Colors.textPrimary },
  sortRow: { flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  sortPill: {
    minHeight: 36, justifyContent: 'center', paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.divider, backgroundColor: Colors.surface,
  },
  sortPillActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  sortText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700' },
  sortTextActive: { color: Colors.onPrimary },
  listContent: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.lg, gap: Spacing.md },
  post: { marginBottom: Spacing.md },
  empty: { ...Typography.bodySmall, color: Colors.textMuted, textAlign: 'center', paddingVertical: Spacing.xl },
  inputContainer: {
    padding: Spacing.md, backgroundColor: Colors.surface,
    borderTopWidth: 1, borderTopColor: Colors.border,
  },
  inputRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.searchBg, borderWidth: 1, borderColor: Colors.divider,
    borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md,
  },
  input: { flex: 1, color: Colors.textPrimary, paddingVertical: Spacing.md, fontSize: 16 },
  sendBtn: {
    backgroundColor: Colors.accent, borderRadius: BorderRadius.full,
    minHeight: 44, paddingHorizontal: Spacing.lg, alignItems: 'center', justifyContent: 'center', marginLeft: Spacing.sm,
  },
  sendText: { ...Typography.caption, color: Colors.onAccent, fontWeight: '800', letterSpacing: 1 },
  inputHint: { ...Typography.caption, color: Colors.textMuted, textAlign: 'center', marginTop: Spacing.sm },
  lobbyBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm,
    backgroundColor: Colors.surfaceElevated,
    borderBottomWidth: 1, borderBottomColor: Colors.divider,
    gap: Spacing.sm,
  },
  lobbyInfo: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: Spacing.sm },
  lobbyDot: { width: 10, height: 10, borderRadius: BorderRadius.full },
  lobbyDotOnline: { backgroundColor: Colors.online },
  lobbyDotWaiting: { backgroundColor: Colors.warning },
  lobbyTextWrap: { flex: 1 },
  lobbyLabel: { ...Typography.caption, color: Colors.textPrimary, fontWeight: '800', letterSpacing: 0.8 },
  lobbyTopic: { ...Typography.caption, color: Colors.textMuted, fontSize: 11 },
  nextPeerBtn: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextPeerText: { ...Typography.caption, color: Colors.onPrimary, fontWeight: '800', letterSpacing: 0.8 },
});
