import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import { Colors, Spacing, BorderRadius, Typography } from '../theme/colors';

export const GlassCard = ({ children, style, onPress }) => {
  if (onPress) {
    return (
      <TouchableOpacity style={[styles.container, style]} onPress={onPress} activeOpacity={0.8}>
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={[styles.container, style]}>{children}</View>;
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surfaceElevated,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
});

export const NeonText = ({ children, color = Colors.primary, style, ...props }) => (
  <Text style={[styles2.text, { color }, style]} {...props}>{children}</Text>
);

const styles2 = StyleSheet.create({
  text: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
});

export const EncryptedBadge = ({ status = 'encrypted' }) => {
  const colors = {
    encrypted: { bg: 'rgba(0, 242, 255, 0.15)', border: Colors.primary, text: Colors.primary },
    pending: { bg: 'rgba(255, 170, 0, 0.15)', border: Colors.warning, text: Colors.warning },
    failed: { bg: 'rgba(255, 0, 85, 0.15)', border: Colors.accent, text: Colors.accent },
  };
  const c = colors[status] || colors.encrypted;
  return (
    <View style={[styles3.badge, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles3.badgeText, { color: c.text }]}>{status.toUpperCase()}</Text>
    </View>
  );
};

const styles3 = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    ...Typography.caption,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
});

const AVATAR_PALETTE = [
  { bg: 'rgba(0, 242, 255, 0.14)', border: 'rgba(0, 242, 255, 0.4)', text: '#00f2ff' },
  { bg: 'rgba(188, 19, 254, 0.16)', border: 'rgba(188, 19, 254, 0.42)', text: '#d875ff' },
  { bg: 'rgba(255, 0, 110, 0.14)', border: 'rgba(255, 0, 110, 0.38)', text: '#ff4d94' },
  { bg: 'rgba(0, 245, 155, 0.14)', border: 'rgba(0, 245, 155, 0.38)', text: '#00f59b' },
  { bg: 'rgba(255, 176, 32, 0.14)', border: 'rgba(255, 176, 32, 0.38)', text: '#ffbe45' },
];

function getAvatarTone(name) {
  const ch = (name || '?').charCodeAt(0) || 0;
  return AVATAR_PALETTE[ch % AVATAR_PALETTE.length];
}

export const Avatar = ({ name = '?', size = 48, online, ring, seen }) => {
  const tone = getAvatarTone(name);
  return (
    <View style={[
      stylesA.wrap,
      ring && { borderColor: seen ? Colors.storySeen : Colors.primary, borderWidth: 2, padding: 2 },
      { width: size + (ring ? 6 : 0), height: size + (ring ? 6 : 0), borderRadius: BorderRadius.full },
    ]}>
      <View style={[
        stylesA.circle,
        {
          width: size,
          height: size,
          borderRadius: BorderRadius.full,
          backgroundColor: tone.bg,
          borderColor: tone.border,
        },
      ]}>
        <Text style={[stylesA.initial, { fontSize: Math.round(size * 0.4), color: tone.text }]}>
          {(name || '?').charAt(0).toUpperCase()}
        </Text>
        {online && (
          <View style={[
            stylesA.dot,
            {
              width: Math.max(11, Math.round(size * 0.26)),
              height: Math.max(11, Math.round(size * 0.26)),
              borderRadius: 999,
            },
          ]} />
        )}
      </View>
    </View>
  );
};

const stylesA = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  circle: {
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { ...Typography.body, fontWeight: '700', color: Colors.textPrimary },
  dot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    backgroundColor: Colors.success,
    borderWidth: 2,
    borderColor: Colors.background,
  },
});

export const UnreadBadge = ({ count }) => {
  if (!count || count <= 0) return null;
  return (
    <View style={stylesU.badge}>
      <Text style={stylesU.text}>{count > 9 ? '9+' : count}</Text>
    </View>
  );
};

const stylesU = StyleSheet.create({
  badge: {
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.full,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { ...Typography.caption, color: '#04120a', fontWeight: '800', fontSize: 11 },
});

export const SearchBar = ({ value, onChangeText, placeholder = 'Search...', secureTextEntry }) => (
  <View style={stylesS.bar}>
    <Text style={stylesS.icon}>⌕</Text>
    <TextInput
      style={stylesS.input}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Colors.textMuted}
      secureTextEntry={secureTextEntry}
    />
  </View>
);

const stylesS = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.searchBg,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.divider,
  },
  icon: { ...Typography.body, color: Colors.textMuted, marginRight: Spacing.sm },
  input: { flex: 1, color: Colors.textPrimary, paddingVertical: Spacing.md, fontSize: 16 },
});

export const DateChip = ({ label = 'TODAY' }) => (
  <View style={stylesD.wrap}>
    <Text style={stylesD.text}>{label}</Text>
  </View>
);

const stylesD = StyleSheet.create({
  wrap: {
    alignSelf: 'center',
    backgroundColor: Colors.surfaceElevated,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    marginVertical: Spacing.sm,
  },
  text: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700', letterSpacing: 1 },
});

export const EncryptionNotice = ({ text = 'Messages are end-to-end encrypted' }) => (
  <View style={stylesE.wrap}>
    <Text style={stylesE.text}>{text}</Text>
  </View>
);

const stylesE = StyleSheet.create({
  wrap: {
    alignSelf: 'center',
    backgroundColor: 'rgba(255, 170, 0, 0.12)',
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginVertical: Spacing.sm,
  },
  text: { ...Typography.caption, color: Colors.warning, textAlign: 'center' },
});

const TickMarks = ({ status, isOwn }) => {
  if (!isOwn) return null;
  if (status === 'pending') return <Text style={[styles4.tick, { color: Colors.textMuted }]}>✓</Text>;
  if (status === 'failed') return <Text style={[styles4.tick, { color: Colors.accent }]}>!</Text>;
  return <Text style={[styles4.tick, { color: Colors.tickBlue }]}>✓✓</Text>;
};

export const MessageBubble = ({ message, isOwn, status = 'encrypted', onLongPress }) => {
  const bg = isOwn ? Colors.outgoing : Colors.incoming;
  const border = isOwn ? Colors.outgoingBorder : Colors.incomingBorder;
  const text = typeof message === 'string' ? message : message?.text || '';
  const time = typeof message === 'string' ? '' : message?.time || '';
  return (
    <View style={[styles4.row, isOwn && styles4.rowOwn]}>
      <TouchableOpacity
        activeOpacity={0.9}
        onLongPress={onLongPress}
        style={[
          styles4.bubble,
          { backgroundColor: bg, borderColor: border },
          isOwn ? styles4.bubbleOwn : styles4.bubbleIn,
        ]}
      >
        <Text style={[styles4.text, isOwn && styles4.textOwn]}>{text}</Text>
        {!!time && (
          <View style={styles4.metaRow}>
            <Text style={[styles4.meta, isOwn && styles4.metaOwn]}>{time}</Text>
            <TickMarks status={status} isOwn={isOwn} />
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles4 = StyleSheet.create({
  row: { flexDirection: 'row', marginVertical: 2, marginHorizontal: Spacing.md },
  rowOwn: { justifyContent: 'flex-end' },
  bubble: {
    maxWidth: '80%',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: 18,
    borderWidth: 1,
  },
  bubbleOwn: { borderTopRightRadius: 4 },
  bubbleIn: { borderTopLeftRadius: 4 },
  text: { ...Typography.bodySmall, color: Colors.textPrimary, fontSize: 15, lineHeight: 20 },
  textOwn: { color: Colors.textPrimary },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 2 },
  meta: { ...Typography.caption, color: Colors.textMuted, fontSize: 11, marginRight: 4 },
  metaOwn: { color: Colors.textSecondary },
  tick: { fontSize: 11, fontWeight: '700', letterSpacing: -2 },
});

export const SelfDestructTimer = ({ seconds, expiresAt, now, isOwn = false }) => {
  const remaining = expiresAt && now
    ? Math.max(0, Math.ceil((expiresAt - now) / 1000))
    : Math.max(0, Number(seconds) || 0);
  const urgent = remaining <= 3;
  return (
    <View style={[
      styles5.timer,
      isOwn ? styles5.timerOwn : styles5.timerIn,
      urgent && styles5.timerUrgent,
    ]}>
      <Text style={[styles5.timerText, urgent && styles5.timerTextUrgent]}>
        {remaining > 0 ? '⏱ ' + remaining + 's' : '🔥 EXPIRING'}
      </Text>
    </View>
  );
};

const styles5 = StyleSheet.create({
  timer: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    backgroundColor: Colors.accentGlow,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.accent,
    marginTop: 3,
    marginHorizontal: Spacing.md,
  },
  timerOwn: { alignSelf: 'flex-end' },
  timerIn: { alignSelf: 'flex-start' },
  timerUrgent: { backgroundColor: Colors.dangerBg, borderColor: Colors.danger },
  timerText: {
    ...Typography.caption,
    color: Colors.accent,
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 0.4,
  },
  timerTextUrgent: { color: Colors.danger },
});

export const GlowText = ({ children, color = Colors.primary, style, ...props }) => (
  <Text
    style={[
      { ...Typography.body, color, textShadowColor: color, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 8 },
      style,
    ]}
    {...props}
  >
    {children}
  </Text>
);

// ---- Phase 1 additions ----

export const StoryRing = ({ name = '?', label, size = 56, online, seen, onPress }) => (
  <TouchableOpacity style={stylesSR.wrap} onPress={onPress} activeOpacity={0.8} accessibilityLabel={label || name}>
    <Avatar name={name} size={size} online={online} ring seen={seen} />
    {!!label && <Text style={stylesSR.label} numberOfLines={1}>{label}</Text>}
  </TouchableOpacity>
);

const stylesSR = StyleSheet.create({
  wrap: { alignItems: 'center', width: 68 },
  label: { ...Typography.caption, color: Colors.textSecondary, marginTop: Spacing.xs },
});

export const TabBar = ({ tabs = [], active, onChange }) => (
  <View style={stylesTB.bar}>
    {tabs.map((tab) => {
      const isActive = tab.id === active;
      return (
        <TouchableOpacity
          key={tab.id}
          style={stylesTB.tab}
          onPress={() => onChange && onChange(tab.id)}
          accessibilityLabel={tab.label}
          accessibilityState={{ selected: isActive }}
        >
          <Text style={[stylesTB.icon, isActive && stylesTB.iconActive]}>{tab.icon}</Text>
          <Text style={[stylesTB.label, isActive && stylesTB.labelActive]}>{tab.label}</Text>
          {isActive && <View style={stylesTB.dot} />}
        </TouchableOpacity>
      );
    })}
  </View>
);

const stylesTB = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: Colors.tabBar,
    borderTopWidth: 1,
    borderTopColor: Colors.glassBorder,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    paddingHorizontal: Spacing.sm,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 46 },
  icon: { fontSize: 19, color: Colors.textMuted },
  iconActive: { color: Colors.primary },
  label: { ...Typography.caption, color: Colors.textMuted, fontSize: 11, marginTop: 3, fontWeight: '600' },
  labelActive: { color: Colors.primary, fontWeight: '800' },
  dot: {
    width: 18,
    height: 3,
    borderRadius: 999,
    backgroundColor: Colors.primary,
    marginTop: 4,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
});

export const SectionListRow = ({ icon, title, subtitle, value, danger, onPress, showChevron = true }) => (
  <TouchableOpacity
    style={stylesSLR.row}
    onPress={onPress}
    activeOpacity={onPress ? 0.75 : 1}
    disabled={!onPress}
    accessibilityLabel={title}
  >
    {!!icon && (
      <View style={[stylesSLR.iconWrap, danger && stylesSLR.iconDanger]}>
        <Text style={[stylesSLR.icon, danger && stylesSLR.iconDangerText]}>{icon}</Text>
      </View>
    )}
    <View style={stylesSLR.info}>
      <Text style={[stylesSLR.title, danger && stylesSLR.titleDanger]} numberOfLines={1}>{title}</Text>
      {!!subtitle && <Text style={stylesSLR.subtitle} numberOfLines={2}>{subtitle}</Text>}
    </View>
    {!!value && <Text style={stylesSLR.value}>{value}</Text>}
    {showChevron && onPress && <Text style={stylesSLR.chevron}>›</Text>}
  </TouchableOpacity>
);

const stylesSLR = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.searchBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDanger: { backgroundColor: Colors.dangerBg },
  icon: { fontSize: 16, color: Colors.primary },
  iconDangerText: { color: Colors.danger },
  info: { flex: 1 },
  title: { ...Typography.bodySmall, color: Colors.textPrimary, fontWeight: '600' },
  titleDanger: { color: Colors.danger },
  subtitle: { ...Typography.caption, color: Colors.textMuted, marginTop: 2 },
  value: { ...Typography.caption, color: Colors.textMuted },
  chevron: { fontSize: 22, color: Colors.textMuted },
});

export const PostCard = ({ post, onShare, style }) => {
  const [vote, setVote] = useState(0);
  const [expanded, setExpanded] = useState(false);
  if (!post) return null;
  const score = (post.score || 0) + vote;
  const comments = post.commentsList || [];
  return (
    <View style={[stylesPC.card, style]}>
      <View style={stylesPC.voteRail}>
        <TouchableOpacity
          style={stylesPC.voteBtn}
          onPress={() => setVote(vote === 1 ? 0 : 1)}
          accessibilityLabel="Upvote"
        >
          <Text style={[stylesPC.voteArrow, vote === 1 && stylesPC.voteUp]}>▲</Text>
        </TouchableOpacity>
        <Text style={[stylesPC.score, vote === 1 && stylesPC.voteUp, vote === -1 && stylesPC.voteDownText]}>{score}</Text>
        <TouchableOpacity
          style={stylesPC.voteBtn}
          onPress={() => setVote(vote === -1 ? 0 : -1)}
          accessibilityLabel="Downvote"
        >
          <Text style={[stylesPC.voteArrow, vote === -1 && stylesPC.voteDown]}>▼</Text>
        </TouchableOpacity>
      </View>
      <View style={stylesPC.body}>
        <View style={stylesPC.metaRow}>
          <View style={[stylesPC.communityDot, { backgroundColor: post.color || Colors.accent }]} />
          <Text style={stylesPC.community}>{post.community}</Text>
          <Text style={stylesPC.meta} numberOfLines={1}>· {post.author || 'u/anon'} · {post.time || ''}</Text>
        </View>
        {!!post.title && <Text style={stylesPC.title}>{post.title}</Text>}
        <Text style={stylesPC.text}>{post.text}</Text>
        <View style={stylesPC.actions}>
          <TouchableOpacity style={stylesPC.action} onPress={() => setExpanded(!expanded)} accessibilityLabel="Toggle comments">
            <Text style={stylesPC.actionText}>💬 {post.commentCount ?? comments.length}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={stylesPC.action} onPress={() => onShare && onShare(post)} accessibilityLabel="Share post">
            <Text style={stylesPC.actionText}>↗ Share</Text>
          </TouchableOpacity>
          <TouchableOpacity style={stylesPC.action} onPress={() => setExpanded(!expanded)}>
            <Text style={[stylesPC.actionText, expanded && stylesPC.actionActive]}>{expanded ? 'Hide' : 'View comments'}</Text>
          </TouchableOpacity>
        </View>
        {expanded && (
          <View style={stylesPC.comments}>
            {comments.length === 0 ? (
              <Text style={stylesPC.empty}>No comments yet. Be the first anonymous voice.</Text>
            ) : comments.map((c, i) => (
              <View key={c.id || ('c' + i)} style={stylesPC.comment}>
                <Text style={stylesPC.commentAuthor}>{c.author || 'u/anon'} <Text style={stylesPC.meta}>· {c.time || ''}</Text></Text>
                <Text style={stylesPC.commentText}>{c.text}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

const stylesPC = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.divider,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  voteRail: { alignItems: 'center', width: 36 },
  voteBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  voteArrow: { fontSize: 16, color: Colors.textMuted },
  voteUp: { color: Colors.voteUp },
  voteDown: { color: Colors.voteDown },
  voteDownText: { color: Colors.voteDown },
  score: { ...Typography.caption, color: Colors.textPrimary, fontWeight: '800', fontSize: 13 },
  body: { flex: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.xs },
  communityDot: { width: 10, height: 10, borderRadius: 999, marginRight: Spacing.xs },
  community: { ...Typography.caption, color: Colors.textPrimary, fontWeight: '700' },
  meta: { ...Typography.caption, color: Colors.textMuted },
  title: { ...Typography.body, color: Colors.textPrimary, fontWeight: '700', marginBottom: Spacing.xs },
  text: { ...Typography.bodySmall, color: Colors.textSecondary, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: Spacing.lg, marginTop: Spacing.md },
  action: { minHeight: 44, justifyContent: 'center' },
  actionText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '600' },
  actionActive: { color: Colors.primary },
  comments: { marginTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.divider, paddingTop: Spacing.sm },
  comment: { marginBottom: Spacing.sm, paddingLeft: Spacing.sm, borderLeftWidth: 2, borderLeftColor: Colors.divider },
  commentAuthor: { ...Typography.caption, color: Colors.primary, fontWeight: '700' },
  commentText: { ...Typography.bodySmall, color: Colors.textSecondary, marginTop: 2 },
  empty: { ...Typography.caption, color: Colors.textMuted },
});
