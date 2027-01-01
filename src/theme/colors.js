export const Colors = {
  background: '#07070c',
  surface: '#0f0f18',
  surfaceElevated: '#161624',
  card: '#131320',
  border: '#25253d',
  
  primary: '#00f2ff',
  primaryGlow: 'rgba(0, 242, 255, 0.22)',
  primaryDark: '#00b8d9',
  
  secondary: '#bc13fe',
  secondaryGlow: 'rgba(188, 19, 254, 0.2)',
  
  accent: '#ff006e',
  accentGlow: 'rgba(255, 0, 110, 0.2)',
  
  success: '#00f59b',
  warning: '#ffb020',
  error: '#ff3b5c',
  
  textPrimary: '#f5f7ff',
  textSecondary: '#9ea4be',
  textMuted: '#646a86',
  
  incoming: '#141422',
  incomingBorder: '#262642',
  outgoing: '#052c36',
  outgoingBorder: '#00d9e8',

  surfaceLow: '#0b0b13',
  divider: '#1f1f36',
  searchBg: '#171726',
  tabBar: '#0c0c15',
  tickBlue: '#4fd1ff',
  upvote: '#ff4500',
  downvote: '#7193ff',
  storyGradient: ['#bc13fe', '#ff006e', '#ffb020'],
  storySeen: '#33334c',
  chatBgPattern: '#07070c',
  
  shadow: 'rgba(0, 242, 255, 0.16)',

  // Phase 1 additions (WhatsApp surfaces / IG gradients / Reddit votes)
  surfaceRaised: '#1d1d30',
  pressed: '#25253f',
  onPrimary: '#031c24',
  onAccent: '#ffffff',
  voteUp: '#ff006e',
  voteDown: '#7193ff',
  primaryGradient: ['#00f2ff', '#bc13fe'],
  accentGradient: ['#ff006e', '#ffb020'],
  callGradient: ['#0e0e1e', '#032934', '#07070c'],
  online: '#00f59b',
  away: '#ffb020',
  danger: '#ff3b5c',
  dangerBg: 'rgba(255, 59, 92, 0.13)',
  successBg: 'rgba(0, 245, 155, 0.12)',
  warningBg: 'rgba(255, 176, 32, 0.12)',
  glass: 'rgba(22, 22, 36, 0.88)',
  glassBorder: 'rgba(0, 242, 255, 0.16)',
};

export const Layout = {
  touchTarget: 44,
  avatarSm: 36,
  avatarMd: 48,
  avatarLg: 72,
  tabBarHeight: 60,
  headerHeight: 56,
};

export const Shadows = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 3,
  },
  glow: {
    shadowColor: '#00f2ff',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 6,
  },
  fab: {
    shadowColor: '#00f2ff',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 8,
  },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const BorderRadius = {
  sm: 6,
  md: 10,
  lg: 16,
  xl: 24,
  full: 9999,
};

export const Typography = {
  h1: { fontSize: 32, fontWeight: '800', letterSpacing: -1 },
  h2: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
  h3: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 16 },
  bodySmall: { fontSize: 14 },
  caption: { fontSize: 12 },
  mono: { fontFamily: 'monospace', fontSize: 14 },
};
