/**
 * Public Relay & WebRTC P2P Service — zero-backend, real-internet Nostr NIP-01 + P2P.
 *
 * Architecture (no central server/cloud):
 *   1. Each device generates a real secp256k1 keypair (BIP-340 Schnorr) + 6-char Peer ID
 *      stored in AsyncStorage.
 *   2. Connects to a redundant pool of real public Nostr WebSocket relays (NIP-01):
 *        wss://relay.damus.io | wss://nos.lol | wss://relay.primal.net | wss://nostr.mom
 *   3. Smart minimal-data routing:
 *        - Uses ephemeral event kind 20078 (routed live, not stored/re-downloaded).
 *        - Subscribes selectively ONLY to events tagged with this device's Peer ID or lobby topic.
 *        - Encodes encrypted payloads in compact Base64 (25% smaller than hex) with short JSON keys.
 *        - Sends each message to ONLY the single fastest healthy relay first (~75% less data than
 *          broadcasting to all 4), waits for the relay's real ["OK", id, true] ACK, and silently
 *          fails over to the next-best relay only if the primary fails or times out.
 *        - If all relays are unreachable, queues messages in a bounded outbox and auto-flushes
 *          on reconnect while activating offline LAN/Hotspot discovery fallback.
 *   4. Free public STUN servers (stun.l.google.com:19302, stun.cloudflare.com:3478) enable
 *      direct WebRTC data channels / calls when supported by the runtime.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import * as SecureStore from 'expo-secure-store';
import { verifyOwnerDecision, signOwnerDecision } from '../security/ownerApprovalAuth';
import * as Crypto from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { RTCPeerConnection as NativeRTCPeerConnection, mediaDevices as nativeMediaDevices, MediaStream as NativeMediaStream } from '@stream-io/react-native-webrtc';

// ---------------------------------------------------------------------------
// Redundant real public Nostr relays (NIP-01)
// ---------------------------------------------------------------------------
export const PUBLIC_RELAYS = [
  { url: 'wss://relay.damus.io', label: 'Damus', protocol: 'nostr' },
  { url: 'wss://nos.lol', label: 'Nos', protocol: 'nostr' },
  { url: 'wss://relay.primal.net', label: 'Primal', protocol: 'nostr' },
  { url: 'wss://nostr.mom', label: 'NostrMom', protocol: 'nostr' },
];

// NIP-01 ephemeral event kind (20000-29999): routed live, minimal storage/data
export const NOSTR_EPHEMERAL_KIND = 20078;
export const ANON_LOBBY_TOPIC = 'daakuverse-lobby-v1';
export const OWNER_CHANNEL_TOPIC = 'daakuverse-owner-v1';
export const IDENTITY_TOPIC = 'daakuverse-identity-v1';

// ---------------------------------------------------------------------------
// Free public STUN servers for direct WebRTC peer-to-peer data channels
// ---------------------------------------------------------------------------
export const STUN_SERVERS = [
  { host: 'stun.l.google.com', port: 19302 },
  { host: 'stun.cloudflare.com', port: 3478 },
];

// ---------------------------------------------------------------------------
// Local storage keys
// ---------------------------------------------------------------------------
export const STORAGE_KEYS = {
  PEER_ID: '@public_relay_service_peer_id',
  KEYPAIR: '@public_relay_service_keypair',
  STATE: '@public_relay_service_state',
  MESSAGES: '@public_relay_service_messages',
};

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const ACK_TIMEOUT_MS = 3500;
const MAX_SEEN_IDS = 500;
const MAX_OUTBOX = 50;
const KEY_NAMESPACE = 'DAAKUVERSE_XCHACHA20POLY1305_V1';
// SEC2 secp256k1 group order (stable constant; Noble Curves v2 no longer exposes CURVE.n).
const SECP256K1_ORDER = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const utf8Decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

function encodeUtf8(str) {
  if (utf8Encoder) return utf8Encoder.encode(str);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

function decodeUtf8(bytes) {
  if (utf8Decoder) return utf8Decoder.decode(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(n >> 18) & 63];
    out += B64_CHARS[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[n & 63] : '=';
  }
  return out;
}

function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64_CHARS.indexOf(clean[i]) << 18) |
      ((B64_CHARS.indexOf(clean[i + 1] || 'A')) << 12) |
      ((i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : 0) << 6) |
      (i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : 0);
    out.push((n >> 16) & 255);
    if (i + 2 < clean.length) out.push((n >> 8) & 255);
    if (i + 3 < clean.length) out.push(n & 255);
  }
  return new Uint8Array(out);
}

// A short, stable Peer ID derived from the public signing key. This binds the
// human-readable ID to the cryptographic identity instead of choosing it at random.
function peerIdFromPublicKey(publicKey) {
  if (!isValidHexKey(publicKey)) throw new Error('Invalid public key');
  const digest = sha256(hexToBytes(publicKey));
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[digest[i] & 31];
  return out;
}

// Generate a private key with the platform CSPRNG. Never fall back to Math.random.
function generatePrivateKeyBytes() {
  const bytes = Crypto.getRandomBytes(32);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32 || bytes.every((b) => b === 0)) {
    throw new Error('Secure random number generation is unavailable');
  }
  return bytes;
}

function isValidHexKey(hex) {
  return typeof hex === 'string' && /^[0-9a-fA-F]{64}$/.test(hex);
}

function concatBytes(...parts) {
  const size = parts.reduce((n, part) => n + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function deriveE2EKey(privateKeyHex, remotePublicKeyHex) {
  if (!isValidHexKey(privateKeyHex) || !isValidHexKey(remotePublicKeyHex)) throw new Error('A verified peer public key is required');
  const localPrivateBytes = hexToBytes(privateKeyHex);
  const localCompressed = secp256k1.getPublicKey(localPrivateBytes, true);
  // BIP-340 x-only identities always represent the even-Y point. Normalize the
  // local scalar to that same point before ECDH, otherwise half of keypairs
  // derive the negated shared secret and cannot decrypt each other's messages.
  const curveOrder = SECP256K1_ORDER;
  const rawScalar = BigInt('0x' + privateKeyHex);
  const normalizedScalar = localCompressed[0] === 3 ? curveOrder - rawScalar : rawScalar;
  const normalizedPrivate = hexToBytes(normalizedScalar.toString(16).padStart(64, '0'));
  const remoteCompressed = concatBytes(new Uint8Array([2]), hexToBytes(remotePublicKeyHex));
  const sharedSecret = secp256k1.getSharedSecret(normalizedPrivate, remoteCompressed, true);
  const ownPublic = schnorr.getPublicKey(hexToBytes(privateKeyHex));
  const ordered = [bytesToHex(ownPublic), remotePublicKeyHex.toLowerCase()].sort();
  return sha256(concatBytes(encodeUtf8(KEY_NAMESPACE), sharedSecret, hexToBytes(ordered[0]), hexToBytes(ordered[1])));
}

function encryptCompact(text, keyBytes, aad) {
  const nonce = Crypto.getRandomBytes(24);
  const ciphertext = xchacha20poly1305(keyBytes, nonce, encodeUtf8(aad)).encrypt(encodeUtf8(String(text || '')));
  return 'x1.' + bytesToBase64(concatBytes(nonce, ciphertext));
}

function decryptCompact(envelope, keyBytes, aad) {
  if (typeof envelope !== 'string' || !envelope.startsWith('x1.')) throw new Error('Unsupported or unauthenticated message format');
  const packed = base64ToBytes(envelope.slice(3));
  if (packed.length < 40) throw new Error('Encrypted message is truncated');
  return decodeUtf8(xchacha20poly1305(keyBytes, packed.slice(0, 24), encodeUtf8(aad)).decrypt(packed.slice(24)));
}

class PublicRelayService {
  constructor() {
    this.peers = {};              // peerId -> { id, name, status, pubkey? }
    this.chatMessages = {};       // chatId -> visible messages, subject to self-destruct
    this.ownerArchive = {};      // chatId -> retained local archive, independent of self-destruct
    this.lobbyPosts = [];         // anonymous hub posts
    this.lobbyPeers = new Set();  // peerIds discovered in the anonymous lobby topic
    this.activeAnonymousPeer = null;
    this.relayConnections = [];   // [{ url, label, ws }]
    this.relayHealth = {};        // url -> { status, latencyMs, failures, okCount, lastUpdated }
    this.peerConnections = {};    // peerId -> { pc, dc, state }
    this.transportModes = {};     // peerId -> 'webrtc' | 'relay'
    this.activeCalls = {};        // callId -> { id, peerId, mode, state, transport, incoming }
    this.listeners = new Set();   // message & event listeners
    this.localKeyPair = null;     // { privateKey (hex), publicKey (hex) }
    this.peerPublicKeys = {}; // verified peerId -> BIP-340 public key
    this.identityRequestTimes = {}; // peerId -> last request timestamp
    this.peerId = null;           // 6-char Peer ID
    this.initialized = false;
    this._reconnectTimers = {};   // url -> timeout id
    this.lanDiscoveryActive = false;
    this.lanPeers = [];           // nearby LAN/Hotspot peers discovered offline
    this.incomingCall = null;     // latest ringing incoming call payload
    this.localMediaStream = null; // active WebRTC MediaStream (if available)
    this.remoteMediaStreams = {}; // peerId -> remote WebRTC MediaStream
    this.pendingIceCandidates = {}; // peerId -> candidates received before remote SDP is ready
    this.turnIceServers = [];
    this.turnIceServersExpiresAt = 0;
    this.turnRefreshTimer = null;
    this.turnRefreshPromise = null;
    this.accessRequests = [];     // real remote access requests received over Nostr
    this.pendingAccessRequest = null; // durable local device-approval request
    this.blockedPeers = {}; // peerId -> { blockedAt, name }
    this.safetyReports = []; // local reports awaiting a configured Owner review channel

    // Smart single-relay failover & data savings
    this.pendingAcks = new Map(); // eventId -> { event, tried, timer, resolve, sentAt, relayUrl }
    this.outboxQueue = [];        // queued Nostr events waiting for any relay to come online
    this.seenEventIds = new Set();
    this.seenEventQueue = [];
    this.stats = {
      bytesSent: 0,
      bytesReceived: 0,
      bytesSavedBySmartRouting: 0,
      messagesSent: 0,
      failovers: 0,
    };
  }

  // ------------------------------------------------------------------
  // Initialization
  // ------------------------------------------------------------------
  async init() {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      await this.initLocalKeypair();
      await this.loadPersistedState();
      await this.loadTurnIceServers();
      this.initialized = true;
      this.connectRelays();
    })();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  async initLocalKeypair() {
    if (this.localKeyPair && isValidHexKey(this.localKeyPair.privateKey) && this.peerId) return;
    const secureKey = 'daakuverse.device.identity-keypair.v1';
    let stored = await SecureStore.getItemAsync(secureKey, { keychainService: 'daakuverse-device-identity' });
    if (!stored) {
      // One-time migration from the old AsyncStorage location.
      const legacy = await AsyncStorage.getItem(STORAGE_KEYS.KEYPAIR);
      if (legacy) {
        stored = legacy;
        await SecureStore.setItemAsync(secureKey, legacy, {
          keychainService: 'daakuverse-device-identity',
        });
        await AsyncStorage.removeItem(STORAGE_KEYS.KEYPAIR);
      }
    }
    let parsed = null;
    if (stored) {
      try { parsed = JSON.parse(stored); } catch { parsed = null; }
    }
    if (parsed && isValidHexKey(parsed.privateKey)) {
      const privateKey = parsed.privateKey.toLowerCase();
      const publicKey = bytesToHex(schnorr.getPublicKey(hexToBytes(privateKey)));
      this.localKeyPair = { privateKey, publicKey };
      this.peerId = peerIdFromPublicKey(publicKey);
      await AsyncStorage.setItem(STORAGE_KEYS.PEER_ID, this.peerId);
      if (parsed.publicKey !== publicKey) {
        await SecureStore.setItemAsync(secureKey, JSON.stringify(this.localKeyPair), {
          keychainService: 'daakuverse-device-identity',
        });
      }
      return;
    }
    const privateKey = bytesToHex(generatePrivateKeyBytes());
    const publicKey = bytesToHex(schnorr.getPublicKey(hexToBytes(privateKey)));
    this.localKeyPair = { privateKey, publicKey };
    this.peerId = peerIdFromPublicKey(publicKey);
    await SecureStore.setItemAsync(secureKey, JSON.stringify(this.localKeyPair), {
      keychainService: 'daakuverse-device-identity',
    });
    await AsyncStorage.setItem(STORAGE_KEYS.PEER_ID, this.peerId);
  }

  async loadPersistedState() {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEYS.STATE);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.peers = parsed.peers || {};
        this.peerPublicKeys = parsed.peerPublicKeys && typeof parsed.peerPublicKeys === 'object' ? parsed.peerPublicKeys : {};
        this.chatMessages = parsed.chatMessages || {};
        this.ownerArchive = parsed.ownerArchive || {};
        this.lobbyPosts = parsed.lobbyPosts || [];
        this.outboxQueue = Array.isArray(parsed.outboxQueue) ? parsed.outboxQueue.slice(-MAX_OUTBOX) : [];
        this.pendingAccessRequest = parsed.pendingAccessRequest || null;
        this.accessRequests = Array.isArray(parsed.accessRequests) ? parsed.accessRequests.slice(0, 500).map((request) => ({
          id: request.id,
          peerId: request.peerId,
          name: 'Device ' + String(request.peerId || '').toUpperCase(),
          handle: 'Pseudonymous request',
          about: '',
          ip: '',
          device: 'Device',
          joinedAt: request.joinedAt || Date.now(),
          live: true,
        })).filter((request) => request.id && request.peerId) : [];
        this.blockedPeers = parsed.blockedPeers && typeof parsed.blockedPeers === 'object' ? parsed.blockedPeers : {};
        this.safetyReports = Array.isArray(parsed.safetyReports) ? parsed.safetyReports.slice(-200) : [];
      }
    } catch {
      // ignore corrupt state
    }
  }

  async persistState() {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify({
        peers: this.peers,
        peerPublicKeys: this.peerPublicKeys,
        chatMessages: this.chatMessages,
        ownerArchive: this.ownerArchive,
        lobbyPosts: this.lobbyPosts,
        outboxQueue: this.outboxQueue.slice(-MAX_OUTBOX),
        pendingAccessRequest: this.pendingAccessRequest,
        accessRequests: this.accessRequests.slice(0, 500),
        blockedPeers: this.blockedPeers,
        safetyReports: this.safetyReports.slice(-200),
      }));
      return true;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------------
  // Nostr NIP-01 Event Signing & Verification
  // ------------------------------------------------------------------
  createSignedEvent(kind, tags, contentString) {
    if (!this.localKeyPair || !isValidHexKey(this.localKeyPair.privateKey) ||
        !isValidHexKey(this.localKeyPair.publicKey) ||
        bytesToHex(schnorr.getPublicKey(hexToBytes(this.localKeyPair.privateKey))) !== this.localKeyPair.publicKey) {
      throw new Error('Device identity is not initialized or is inconsistent. Initialize the relay service before sending.');
    }
    const createdAt = Math.floor(Date.now() / 1000);
    const pubkey = this.localKeyPair.publicKey;
    const serialized = JSON.stringify([0, pubkey, createdAt, kind, tags, contentString]);
    const idBytes = sha256(encodeUtf8(serialized));
    const id = bytesToHex(idBytes);
    // Pass explicit 32-byte auxRand so Hermes / React Native never throws
    // "crypto.getRandomValues must be defined" inside @noble/hashes randomBytes.
    const auxRand = generatePrivateKeyBytes();
    const sigBytes = schnorr.sign(idBytes, hexToBytes(this.localKeyPair.privateKey), auxRand);
    return {
      id,
      pubkey,
      created_at: createdAt,
      kind,
      tags,
      content: contentString,
      sig: bytesToHex(sigBytes),
    };
  }

  _markSeen(eventId) {
    if (!eventId) return false;
    if (this.seenEventIds.has(eventId)) return true;
    this.seenEventIds.add(eventId);
    this.seenEventQueue.push(eventId);
    if (this.seenEventQueue.length > MAX_SEEN_IDS) {
      const oldest = this.seenEventQueue.shift();
      this.seenEventIds.delete(oldest);
    }
    return false;
  }

  // ------------------------------------------------------------------
  // Peer management
  // ------------------------------------------------------------------
  addPeer(peerId, meta = {}) {
    if (!peerId) return;
    const id = String(peerId).toUpperCase().slice(0, 6);
    this.peers[id] = {
      id,
      name: meta.name || id,
      status: meta.status || 'relay',
      joinedAt: meta.joinedAt || Date.now(),
      ...meta,
    };
    this.persistState();
  }

  removePeer(peerId) {
    delete this.peers[peerId];
    this.persistState();
  }

  getPeers() {
    return Object.values(this.peers);
  }

  requestPeerIdentity(peerId) {
    const target = String(peerId || '').toUpperCase();
    if (!target || target === this.peerId) return false;
    if (this.peerPublicKeys[target] || this.peers[target]?.publicKey) return true;
    const now = Date.now();
    if (now - (this.identityRequestTimes[target] || 0) < 10000) return false;
    this.identityRequestTimes[target] = now;
    return this.broadcastToRelays({ t: 'iq', f: this.getPeerId(), to: target, ts: now }, { targetPeerId: target, topic: IDENTITY_TOPIC, fanout: true });
  }

  setPeerStatus(peerId, status) {
    if (this.peers[peerId]) {
      this.peers[peerId].status = status;
      this.persistState();
    }
  }

  // ------------------------------------------------------------------
  // Relay connections (redundant Nostr pool + smart single-relay failover)
  // ------------------------------------------------------------------
  connectRelays() {
    for (const relay of PUBLIC_RELAYS) {
      this.connectRelay(relay);
    }
  }

  _emitRelayHealth() {
    const offline = this.isOffline();
    if (offline && this.initialized && !this.lanDiscoveryActive) {
      this.startLanDiscovery();
    } else if (!offline && this.lanDiscoveryActive) {
      this.stopLanDiscovery();
    }
    this.notifyListeners({
      type: 'relay_health',
      health: this.getRelayHealth(),
      offline,
      onlineCount: this.relayConnections.length,
      stats: this.getDataStats(),
    });
  }

  _directTag(peerId) {
    return 'dv-p-' + String(peerId || '').toLowerCase().trim();
  }

  _subscribeRelay(ws) {
    if (!ws || ws.readyState !== 1) return;
    try {
      const pid = this.getPeerId();
      // Use #t tags (lowercase alphanumeric) instead of #p (relays often require 64-char hex for #p),
      // and omit tight `since` windows so minor device clock skew never drops live events.
      const dmReq = JSON.stringify(['REQ', 'dv_dm', { kinds: [NOSTR_EPHEMERAL_KIND], '#t': [this._directTag(pid)] }]);
      const lobbyReq = JSON.stringify(['REQ', 'dv_lb', { kinds: [NOSTR_EPHEMERAL_KIND], '#t': [ANON_LOBBY_TOPIC] }]);
      const ownerReq = JSON.stringify(['REQ', 'dv_ow', { kinds: [NOSTR_EPHEMERAL_KIND], '#t': [OWNER_CHANNEL_TOPIC] }]);
      const identityReq = JSON.stringify(['REQ', 'dv_id', { kinds: [NOSTR_EPHEMERAL_KIND], '#t': [IDENTITY_TOPIC] }]);
      ws.send(dmReq); ws.send(lobbyReq); ws.send(ownerReq); ws.send(identityReq);
      this.stats.bytesSent += dmReq.length + lobbyReq.length + ownerReq.length + identityReq.length;
    } catch {
      // handled by onerror/onclose
    }
  }

  connectRelay(relay) {
    if (this._reconnectTimers[relay.url]) {
      clearTimeout(this._reconnectTimers[relay.url]);
      delete this._reconnectTimers[relay.url];
    }
    // Avoid duplicate open sockets for the same URL
    const existing = this.relayConnections.find((c) => c.url === relay.url && c.ws.readyState === 1);
    if (existing) return;

    this.relayConnections = this.relayConnections.filter(
      (c) => c.url !== relay.url || c.ws.readyState === 1
    );

    const prev = this.relayHealth[relay.url] || { failures: 0, okCount: 0 };
    try {
      const ws = new WebSocket(relay.url);
      const start = Date.now();
      this.relayHealth[relay.url] = {
        ...prev,
        status: 'connecting',
        latencyMs: prev.latencyMs ?? -1,
        lastUpdated: Date.now(),
      };
      this._emitRelayHealth();

      ws.onopen = () => {
        const latencyMs = Date.now() - start;
        this.relayHealth[relay.url] = {
          status: 'online',
          latencyMs,
          failures: 0,
          okCount: prev.okCount || 0,
          lastUpdated: Date.now(),
        };
        this.relayConnections = [
          ...this.relayConnections.filter((c) => c.url !== relay.url),
          { url: relay.url, label: relay.label, ws },
        ];
        this._subscribeRelay(ws);
        this.broadcastToRelays({ t: 'id', f: this.getPeerId(), ts: Date.now() }, { topic: IDENTITY_TOPIC, fanout: true });
        this._emitRelayHealth();
        this.flushOutbox();
      };

      ws.onmessage = (e) => {
        const raw = typeof e.data === 'string' ? e.data : '';
        if (!raw) return;
        this.stats.bytesReceived += raw.length;
        try {
          const frame = JSON.parse(raw);
          if (!Array.isArray(frame)) return;
          const [cmd] = frame;
          if (cmd === 'EVENT' && frame[2]) {
            this._handleNostrEvent(frame[2]);
          } else if (cmd === 'OK' && typeof frame[1] === 'string') {
            this._handleNostrOk(relay.url, frame[1], !!frame[2], frame[3] || '');
          }
        } catch {
          // ignore non-JSON traffic
        }
      };

      ws.onclose = () => {
        const cur = this.relayHealth[relay.url] || { failures: 0, okCount: 0 };
        const failures = (cur.failures || 0) + 1;
        this.relayHealth[relay.url] = {
          ...cur,
          status: 'offline',
          latencyMs: -1,
          failures,
          lastUpdated: Date.now(),
        };
        this.relayConnections = this.relayConnections.filter((c) => c.url !== relay.url);
        this._emitRelayHealth();
        // Exponential backoff (5s -> 10s -> 20s -> max 30s) saves battery & mobile data
        const delay = Math.min(30000, 5000 * Math.pow(2, Math.min(failures - 1, 3)));
        this._reconnectTimers[relay.url] = setTimeout(() => this.connectRelay(relay), delay);
      };

      ws.onerror = () => {
        const cur = this.relayHealth[relay.url] || { failures: 0, okCount: 0 };
        this.relayHealth[relay.url] = {
          ...cur,
          status: 'error',
          latencyMs: -1,
          failures: (cur.failures || 0) + 1,
          lastUpdated: Date.now(),
        };
        this._emitRelayHealth();
      };
    } catch {
      this.relayHealth[relay.url] = {
        ...prev,
        status: 'unavailable',
        latencyMs: -1,
        failures: (prev.failures || 0) + 1,
        lastUpdated: Date.now(),
      };
      this._emitRelayHealth();
    }
  }

  _handleNostrOk(relayUrl, eventId, accepted, reason) {
    const pending = this.pendingAcks.get(eventId);
    const cur = this.relayHealth[relayUrl] || { failures: 0, okCount: 0, latencyMs: -1 };
    if (accepted) {
      const rtt = pending ? Date.now() - pending.sentAt : cur.latencyMs;
      this.relayHealth[relayUrl] = {
        ...cur,
        status: 'online',
        latencyMs: rtt >= 0 ? rtt : cur.latencyMs,
        failures: 0,
        okCount: (cur.okCount || 0) + 1,
        lastUpdated: Date.now(),
      };
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingAcks.delete(eventId);
        pending.resolve({ ok: true, relayUrl, rtt });
      }
      this._emitRelayHealth();
    } else {
      this.relayHealth[relayUrl] = {
        ...cur,
        failures: (cur.failures || 0) + 1,
        lastError: reason,
        lastUpdated: Date.now(),
      };
      if (pending) {
        clearTimeout(pending.timer);
        this.stats.failovers += 1;
        this._tryNextRelay(pending);
      }
      this._emitRelayHealth();
    }
  }

  _handleNostrEvent(ev) {
    if (!ev || !/^[0-9a-f]{64}$/.test(ev.id || '') || !/^[0-9a-f]{64}$/.test(ev.pubkey || '') || !/^[0-9a-f]{128}$/.test(ev.sig || '') || typeof ev.content !== 'string' || !Number.isInteger(ev.created_at) || ev.kind !== NOSTR_EPHEMERAL_KIND || !Array.isArray(ev.tags)) return;
    // Verify NIP-01 event hash and BIP-340 signature before trusting any payload.
    try {
      const serialized = JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]);
      const calculatedId = bytesToHex(sha256(encodeUtf8(serialized)));
      if (calculatedId !== ev.id || !schnorr.verify(hexToBytes(ev.sig), hexToBytes(ev.id), hexToBytes(ev.pubkey))) return;
    } catch {
      return;
    }
    if (this._markSeen(ev.id)) return; // deduplicate only verified events
    let msg = null;
    try {
      msg = JSON.parse(ev.content);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    // The sender's short Peer ID must be derived from the signing public key.
    const verifiedPeerId = peerIdFromPublicKey(ev.pubkey);
    if (String(msg.f || '').toUpperCase() !== verifiedPeerId) return;
    if (msg.f && msg.f === this.peerId) return;
    const existingKey = this.peerPublicKeys[verifiedPeerId] || this.peers[verifiedPeerId]?.publicKey;
    if (existingKey && existingKey !== ev.pubkey) return;
    this.peerPublicKeys[verifiedPeerId] = ev.pubkey;
    if (!this.peers[verifiedPeerId]) this.addPeer(verifiedPeerId, { name: 'Peer ' + verifiedPeerId, publicKey: ev.pubkey });
    else this.peers[verifiedPeerId].publicKey = ev.pubkey;
    this.persistState();
    if (msg.t === 'id') this.notifyListeners({ type: 'peer_identity', peerId: verifiedPeerId, publicKey: ev.pubkey });
    if (msg.t === 'iq' && msg.to === this.peerId) {
      this.broadcastToRelays({ t: 'id', f: this.getPeerId(), to: verifiedPeerId, ts: Date.now() }, { targetPeerId: verifiedPeerId, topic: IDENTITY_TOPIC, fanout: true });
    }

    const type = msg.t;
    if (type === 'm') {
      this.handleIncomingP2PMessage({
        chatId: msg.c,
        from: msg.f,
        to: msg.to,
        payload: msg.p,
        selfDestruct: msg.sd || null,
        ts: msg.ts || ev.created_at * 1000,
        transport: 'relay',
        eventId: ev.id,
        pubkey: ev.pubkey,
      });
    } else if (type === 'sig') {
      this.handleIncomingSignal({
        signalType: msg.st,
        from: msg.f,
        to: msg.to,
        sdp: msg.sdp,
        candidate: msg.cand,
        ts: msg.ts || ev.created_at * 1000,
      });
    } else if (type === 'dp') {
      if (msg.f && msg.f !== this.peerId) {
        this.notifyListeners({ type: 'discovery_profile', profile: {
          peerId: msg.f,
          name: msg.n || 'Daakuverse member',
          interests: Array.isArray(msg.i) ? msg.i : [],
          goals: Array.isArray(msg.g) ? msg.g : [],
          communication: msg.c || null,
          updatedAt: msg.ts || Date.now(),
          publicKey: ev.pubkey,
        }});
      }
    } else if (type === 'lp') {
      this.handleIncomingLobbyPost({
        id: ev.id,
        text: msg.p,
        community: msg.cm || 'r/void',
        from: msg.f,
        createdAt: new Date((msg.ts || ev.created_at * 1000)).toISOString(),
      });
    } else if (type === 'lj') {
      if (msg.f && msg.f !== this.peerId) {
        this.lobbyPeers.add(msg.f);
        this.notifyListeners({ type: 'lobby_peer', peerId: msg.f });
      }
    } else if (type === 'call') {
      this.handleIncomingCallSignal({
        action: msg.a,
        callId: msg.cid,
        from: msg.f,
        to: msg.to,
        mode: msg.md || 'voice',
        transport: msg.tr || 'relay',
        ts: msg.ts || ev.created_at * 1000,
      });
    } else if (type === 'ar') {
      const req = {
        id: msg.rid || ev.id,
        peerId: msg.f,
        name: 'Device ' + msg.f,
        handle: 'Pseudonymous request',
        about: '',
        ip: '',
        device: 'Device',
        joinedAt: msg.ts || ev.created_at * 1000,
        live: true,
      };
      this.accessRequests = [req, ...this.accessRequests.filter((r) => r.peerId !== req.peerId)];
      this.persistState();
      this.notifyListeners({ type: 'access_request', request: req });
    } else if (type === 'ad') {
      const decision = { ownerPeerId: msg.f, targetPeerId: msg.to, requestId: msg.rid, approved: !!msg.ok, permanent: !!msg.perm, timestamp: msg.ts, ownerSignature: msg.osig };
      if (msg.to === this.peerId && verifyOwnerDecision(decision)) {
        this.notifyListeners({ type: 'access_decision', approved: decision.approved, permanent: decision.permanent, requestId: decision.requestId, targetPeerId: decision.targetPeerId, from: decision.ownerPeerId });
      }
    }
  }

  closeAll() {
    Object.values(this._reconnectTimers).forEach((t) => clearTimeout(t));
    this._reconnectTimers = {};
    this.pendingAcks.forEach((p) => clearTimeout(p.timer));
    this.pendingAcks.clear();
    this.relayConnections.forEach((c) => {
      try { c.ws.close(); } catch { /* ignore */ }
    });
    this.relayConnections = [];
    this._emitRelayHealth();
  }

  // Return online relays sorted by fewest failures, then lowest latency
  getRankedOnlineRelays(excludeUrls = new Set()) {
    return this.relayConnections
      .filter((c) => c.ws && c.ws.readyState === 1 && !excludeUrls.has(c.url))
      .sort((a, b) => {
        const ha = this.relayHealth[a.url] || {};
        const hb = this.relayHealth[b.url] || {};
        const fa = ha.failures || 0;
        const fb = hb.failures || 0;
        if (fa !== fb) return fa - fb;
        const la = ha.latencyMs >= 0 ? ha.latencyMs : 99999;
        const lb = hb.latencyMs >= 0 ? hb.latencyMs : 99999;
        return la - lb;
      });
  }

  _tryNextRelay(pending) {
    const candidates = this.getRankedOnlineRelays(pending.tried);
    if (candidates.length === 0) {
      // No more online relays right now -> queue in outbox for auto-flush on reconnect
      this.pendingAcks.delete(pending.event.id);
      if (this.outboxQueue.length < MAX_OUTBOX && !this.outboxQueue.some((e) => e.id === pending.event.id)) {
        this.outboxQueue.push(pending.event);
        this.persistState();
      }
      pending.resolve({ ok: false, queued: true });
      this._emitRelayHealth();
      return;
    }

    const chosen = candidates[0];
    pending.tried.add(chosen.url);
    pending.relayUrl = chosen.url;
    pending.sentAt = Date.now();

    const frame = JSON.stringify(['EVENT', pending.event]);
    try {
      chosen.ws.send(frame);
      this.stats.bytesSent += frame.length;
      if (pending.tried.size === 1) {
        // Track exact bytes saved compared to broadcasting to all connected relays
        const otherCount = Math.max(0, this.relayConnections.length - 1);
        this.stats.bytesSavedBySmartRouting += frame.length * otherCount;
      }
      pending.timer = setTimeout(() => {
        const cur = this.relayHealth[chosen.url] || { failures: 0, okCount: 0 };
        this.relayHealth[chosen.url] = {
          ...cur,
          failures: (cur.failures || 0) + 1,
          lastUpdated: Date.now(),
        };
        this.stats.failovers += 1;
        this._tryNextRelay(pending);
      }, ACK_TIMEOUT_MS);
    } catch {
      const cur = this.relayHealth[chosen.url] || { failures: 0, okCount: 0 };
      this.relayHealth[chosen.url] = {
        ...cur,
        status: 'error',
        failures: (cur.failures || 0) + 1,
        lastUpdated: Date.now(),
      };
      this.stats.failovers += 1;
      this._tryNextRelay(pending);
    }
  }

  // Smart minimal-data send: ONE best healthy relay, automatic failover on failure/timeout
  sendEventSmart(event) {
    return new Promise((resolve) => {
      this._markSeen(event.id);
      const pending = {
        event,
        tried: new Set(),
        timer: null,
        resolve,
        sentAt: Date.now(),
        relayUrl: null,
      };
      this.pendingAcks.set(event.id, pending);
      this._tryNextRelay(pending);
    });
  }

  flushOutbox() {
    if (this.outboxQueue.length === 0 || this.relayConnections.length === 0) return;
    const batch = this.outboxQueue.splice(0, 10);
    this.persistState();
    batch.forEach((ev) => {
      this.sendEventSmart(ev).catch(() => {});
    });
  }

  // Fan-out ONLY for rare, tiny control events (e.g., access requests/decisions)
  // because ephemeral Nostr events are not gossiped across separate relays.
  sendEventFanout(event) {
    this._markSeen(event.id);
    const online = this.getRankedOnlineRelays();
    if (online.length === 0) {
      if (this.outboxQueue.length < MAX_OUTBOX && !this.outboxQueue.some((e) => e.id === event.id)) {
        this.outboxQueue.push(event);
        this.persistState();
      }
      return { sent: 0, queued: true };
    }
    const frame = JSON.stringify(['EVENT', event]);
    let sent = 0;
    for (const conn of online) {
      try {
        conn.ws.send(frame);
        this.stats.bytesSent += frame.length;
        sent += 1;
      } catch {
        const cur = this.relayHealth[conn.url] || { failures: 0, okCount: 0 };
        this.relayHealth[conn.url] = {
          ...cur,
          status: 'error',
          failures: (cur.failures || 0) + 1,
          lastUpdated: Date.now(),
        };
      }
    }
    return { sent, queued: sent === 0 };
  }

  // Compatibility wrapper: converts internal compact message into a signed Nostr event.
  // Regular messages use smart single-relay failover (saves ~75% outbound data);
  // rare control events pass { fanout: true } so cross-relay peers always receive them.
  broadcastToRelays(message, options = {}) {
    if (!message || typeof message !== 'object') return false;
    const tags = [];
    if (options.targetPeerId) tags.push(['t', this._directTag(options.targetPeerId)]);
    if (options.topic) tags.push(['t', options.topic]);

    const event = this.createSignedEvent(NOSTR_EPHEMERAL_KIND, tags, JSON.stringify(message));
    if (options.fanout) {
      const res = this.sendEventFanout(event);
      return res.sent > 0;
    }
    this.sendEventSmart(event).catch(() => {});
    return this.relayConnections.length > 0;
  }

  getRelayHealth() {
    return PUBLIC_RELAYS.map((r) => ({
      label: r.label,
      url: r.url,
      protocol: r.protocol,
      ...(this.relayHealth[r.url] || { status: 'unknown', latencyMs: -1, failures: 0, okCount: 0 }),
    }));
  }

  getOnlineRelayCount() {
    return this.relayConnections.length;
  }

  getPrimaryRelay() {
    const ranked = this.getRankedOnlineRelays();
    return ranked.length > 0 ? { url: ranked[0].url, label: ranked[0].label } : null;
  }

  getDataStats() {
    return {
      ...this.stats,
      pendingOutbox: this.outboxQueue.length,
      primaryRelay: this.getPrimaryRelay()?.label || null,
    };
  }

  // ------------------------------------------------------------------
  // WebRTC data channels via public STUN servers (with smart relay fallback)
  // ------------------------------------------------------------------
  _getTurnCredentialsEndpoint() {
    return typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_TURN_CREDENTIALS_URL
      : null;
  }

  _scheduleTurnCredentialsRefresh() {
    if (this.turnRefreshTimer) clearTimeout(this.turnRefreshTimer);
    this.turnRefreshTimer = null;
    if (!this.turnIceServers.length || !this.turnIceServersExpiresAt) return;

    const remaining = this.turnIceServersExpiresAt - Date.now();
    if (remaining <= 0) {
      this.turnIceServers = [];
      this.turnIceServersExpiresAt = 0;
      return;
    }

    const refreshLead = Math.min(60000, Math.max(10000, Math.floor(remaining * 0.2)));
    const delay = Math.max(10000, remaining - refreshLead);
    this.turnRefreshTimer = setTimeout(() => {
      // loadTurnIceServers schedules a bounded retry itself if the endpoint
      // is temporarily unavailable, avoiding duplicate refresh timers.
      this.loadTurnIceServers({ force: true });
    }, delay);
  }

  async loadTurnIceServers({ force = false } = {}) {
    const endpoint = this._getTurnCredentialsEndpoint();
    if (!endpoint) {
      if (this.turnRefreshTimer) clearTimeout(this.turnRefreshTimer);
      this.turnRefreshTimer = null;
      this.turnIceServers = [];
      this.turnIceServersExpiresAt = 0;
      return false;
    }

    if (!force && this.turnIceServers.length && this.turnIceServersExpiresAt > Date.now() + 60000) {
      return true;
    }
    if (this.turnRefreshPromise) return this.turnRefreshPromise;

    this.turnRefreshPromise = (async () => {
      let timeoutId = null;
      let controller = null;
      try {
        if (typeof AbortController !== 'undefined') {
          controller = new AbortController();
          timeoutId = setTimeout(() => controller.abort(), 10000);
        }
        const response = await fetch(endpoint, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!response.ok) throw new Error('TURN credential endpoint returned HTTP ' + response.status);

        const body = await response.json();
        const supplied = Array.isArray(body) ? body : body?.iceServers;
        if (!Array.isArray(supplied)) throw new Error('TURN response must contain an iceServers array');

        const valid = supplied.reduce((servers, server) => {
          const rawUrls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
          const turnUrls = rawUrls.filter((url) =>
            typeof url === 'string' && /^turns?:/i.test(url.trim())
          );
          if (turnUrls.length && typeof server.username === 'string' && server.username.length > 0 &&
              typeof server.credential === 'string' && server.credential.length > 0) {
            servers.push({
              urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
              username: server.username,
              credential: server.credential,
            });
          }
          return servers;
        }, []);
        if (valid.length === 0) throw new Error('TURN response did not contain usable TURN URLs and credentials');

        const now = Date.now();
        const explicitExpiry = typeof body?.expiresAt === 'number'
          ? (body.expiresAt < 1000000000000 ? body.expiresAt * 1000 : body.expiresAt)
          : (typeof body?.expiresAt === 'string' ? Date.parse(body.expiresAt) : NaN);
        const suppliedTtl = Number(body?.ttlSeconds ?? body?.ttl ?? 3600);
        const ttlSeconds = Number.isFinite(suppliedTtl) && suppliedTtl > 0
          ? Math.min(86400, suppliedTtl)
          : 3600;
        const expiresAt = Number.isFinite(explicitExpiry) && explicitExpiry > now + 15000
          ? explicitExpiry
          : now + ttlSeconds * 1000;
        if (expiresAt <= now + 15000) throw new Error('TURN credentials expire too soon');

        this.turnIceServers = valid;
        this.turnIceServersExpiresAt = expiresAt;
        this._scheduleTurnCredentialsRefresh();
        this.notifyListeners({
          type: 'turn_configuration',
          configured: true,
          expiresAt,
          serverCount: valid.length,
        });
        return true;
      } catch (error) {
        // Keep still-valid credentials during a temporary endpoint outage.
        if (this.turnIceServersExpiresAt <= Date.now()) {
          this.turnIceServers = [];
          this.turnIceServersExpiresAt = 0;
        }
        this.notifyListeners({
          type: 'turn_configuration',
          configured: this.turnIceServers.length > 0,
          error: String(error?.message || error),
        });
        if (this.turnIceServers.length && this.turnIceServersExpiresAt > Date.now()) {
          if (this.turnRefreshTimer) clearTimeout(this.turnRefreshTimer);
          const retryDelay = Math.max(5000, Math.min(30000, this.turnIceServersExpiresAt - Date.now() - 5000));
          this.turnRefreshTimer = setTimeout(() => {
            this.loadTurnIceServers({ force: true });
          }, retryDelay);
        }
        return this.turnIceServers.length > 0;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        this.turnRefreshPromise = null;
      }
    })();

    return this.turnRefreshPromise;
  }

  async ensureTurnIceServersFresh() {
    if (!this._getTurnCredentialsEndpoint()) return false;
    if (this.turnIceServers.length && this.turnIceServersExpiresAt > Date.now() + 60000) return true;
    return this.loadTurnIceServers({ force: true });
  }

  async startCallWithFreshIce(peerId, mode = 'voice') {
    await this.ensureTurnIceServersFresh();
    return this.startCall(peerId, mode);
  }

  getIceServers() {
    const stun = STUN_SERVERS.map((s) => ({ urls: 'stun:' + s.host + ':' + s.port }));
    const turn = this.turnIceServersExpiresAt > Date.now() ? this.turnIceServers : [];
    return [...stun, ...turn];
  }

  getPeerTransport(peerId) {
    if (peerId && this.peerConnections[peerId]?.dc?.readyState === 'open') {
      return 'webrtc';
    }
    return this.transportModes[peerId] || 'relay';
  }

  ensureDataChannel(peerId) {
    if (!peerId) return null;
    const existing = this.peerConnections[peerId];
    if (existing?.dc && existing.dc.readyState === 'open') {
      this.transportModes[peerId] = 'webrtc';
      // A chat may have opened the data channel before a call begins.
      // Attach newly acquired microphone/camera tracks to that connection too.
      this.attachLocalStreamToPeer(peerId, this.localMediaStream);
      return existing.dc;
    }
    if (existing?.pc && existing.state === 'connecting') {
      this.attachLocalStreamToPeer(peerId, this.localMediaStream);
      return null;
    }

    const PeerConn = NativeRTCPeerConnection || (typeof globalThis !== 'undefined' ? globalThis.RTCPeerConnection : undefined);
    if (typeof PeerConn !== 'function') {
      this.transportModes[peerId] = 'relay';
      return null;
    }

    try {
      const pc = new PeerConn({ iceServers: this.getIceServers() });
      const dc = pc.createDataChannel('daaku-p2p', { ordered: true });
      this.peerConnections[peerId] = { pc, dc, state: 'connecting', answering: false };
      this.transportModes[peerId] = 'relay';

      this._wireDataChannel(peerId, dc);
      this._wirePeerConnection(peerId, pc, true);
      this.attachLocalStreamToPeer(peerId, this.localMediaStream);
      return dc;
    } catch {
      this.transportModes[peerId] = 'relay';
      return null;
    }
  }

  _wireDataChannel(peerId, dc) {
    if (!dc) return;
    dc.onopen = () => {
      if (this.peerConnections[peerId]) {
        this.peerConnections[peerId].state = 'open';
        this.peerConnections[peerId].dc = dc;
      }
      this.transportModes[peerId] = 'webrtc';
      this.setPeerStatus(peerId, 'online');
      this.notifyListeners({ type: 'transport', peerId, transport: 'webrtc' });
    };
    dc.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg && msg.t === 'm') {
          this.handleIncomingP2PMessage({
            chatId: msg.c,
            from: msg.f,
            to: msg.to,
            payload: msg.p,
            selfDestruct: msg.sd || null,
            ts: msg.ts,
            transport: 'webrtc',
            pubkey: msg.pk,
          });
        }
      } catch {
        // ignore malformed data channel packet
      }
    };
    dc.onclose = () => {
      if (this.peerConnections[peerId]) {
        this.peerConnections[peerId].state = 'closed';
      }
      this.transportModes[peerId] = 'relay';
      this.notifyListeners({ type: 'transport', peerId, transport: 'relay' });
    };
    dc.onerror = () => {
      this.transportModes[peerId] = 'relay';
    };
  }

  _wirePeerConnection(peerId, pc, isInitiator) {
    pc.ontrack = (event) => {
      let stream = event?.streams?.[0] || null;
      if (!stream && event?.track) {
        // Some native WebRTC builds emit a track without associating a stream.
        // Build one explicitly so remote video can render and audio tracks are
        // still attached to the native WebRTC playback pipeline.
        stream = this.remoteMediaStreams[peerId] || new NativeMediaStream();
        const existingTracks = typeof stream.getTracks === 'function' ? stream.getTracks() : [];
        if (!existingTracks.some((track) => track.id === event.track.id)) {
          stream.addTrack(event.track);
        }
      }
      if (stream) {
        this.remoteMediaStreams[peerId] = stream;
        this.notifyListeners({ type: 'remote_stream', peerId, stream });
      }
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.broadcastToRelays({
          t: 'sig',
          st: 'ice-candidate',
          f: this.getPeerId(),
          to: peerId,
          cand: event.candidate,
          ts: Date.now(),
        }, { targetPeerId: peerId });
      }
    };
    pc.ondatachannel = (event) => {
      if (event.channel) {
        this._wireDataChannel(peerId, event.channel);
      }
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'failed' || state === 'disconnected' || state === 'closed') {
        this.transportModes[peerId] = 'relay';
        this.notifyListeners({ type: 'transport', peerId, transport: 'relay' });
      }
    };
    this.attachLocalStreamToPeer(peerId, this.localMediaStream);
    // Data channels can establish a connection before a call. Adding audio
    // or video tracks later must renegotiate the existing peer connection.
    // onnegotiationneeded covers both the initial offer and later media tracks.
    pc.onnegotiationneeded = async () => {
      const entry = this.peerConnections[peerId];
      if (!entry || entry.pc !== pc || entry.makingOffer || pc.signalingState !== 'stable') return;
      try {
        entry.makingOffer = true;
        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') return;
        await pc.setLocalDescription(offer);
        this.broadcastToRelays({
          t: 'sig',
          st: 'offer',
          f: this.getPeerId(),
          to: peerId,
          sdp: pc.localDescription || offer,
          ts: Date.now(),
        }, { targetPeerId: peerId });
      } catch {
        this.transportModes[peerId] = 'relay';
      } finally {
        if (entry) entry.makingOffer = false;
      }
    };
  }

  _flushPendingIceCandidates(peerId) {
    const entry = this.peerConnections[peerId];
    const pending = this.pendingIceCandidates[peerId] || [];
    if (!entry?.pc?.remoteDescription || pending.length === 0) return;
    delete this.pendingIceCandidates[peerId];
    pending.forEach((candidate) => entry.pc.addIceCandidate(candidate).catch(() => {}));
  }

  async handleIncomingSignal(msg) {
    if (!msg || (msg.to && msg.to !== this.peerId) || msg.from === this.peerId) return;
    const PeerConn = NativeRTCPeerConnection || (typeof globalThis !== 'undefined' ? globalThis.RTCPeerConnection : undefined);
    if (typeof PeerConn !== 'function') return;

    const remoteId = msg.from;
    try {
      let entry = this.peerConnections[remoteId];
      if (msg.signalType === 'offer' && msg.sdp) {
        // Reuse an existing data-channel connection. Replacing it for a later
        // media renegotiation drops the channel and can strand the call.
        if (!entry?.pc || entry.pc.connectionState === 'closed') {
          await this.ensureTurnIceServersFresh();
          const pc = new PeerConn({ iceServers: this.getIceServers() });
          entry = { pc, dc: null, state: 'connecting', answering: false, makingOffer: false };
          this.peerConnections[remoteId] = entry;
          this._wirePeerConnection(remoteId, pc, false);
        }
        const pc = entry.pc;
        const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
        // Deterministic perfect-negotiation roles prevent both peers from
        // accepting simultaneous offers and leaving each other in have-local-offer.
        const polite = String(this.peerId || '') > String(remoteId || '');
        if (offerCollision && !polite) {
          entry.ignoreOffer = true;
          return;
        }
        if (offerCollision && polite && pc.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        entry.ignoreOffer = false;
        await pc.setRemoteDescription(msg.sdp);
        this._flushPendingIceCandidates(remoteId);
        // The callee answers only after the user accepts and grants media access.
        this.attachLocalStreamToPeer(remoteId, this.localMediaStream);
      } else if (msg.signalType === 'answer' && msg.sdp) {
        if (entry?.pc) {
          await entry.pc.setRemoteDescription(msg.sdp);
          this._flushPendingIceCandidates(remoteId);
        }
      } else if (msg.signalType === 'ice-candidate' && msg.candidate) {
        if (entry?.ignoreOffer) return;
        if (entry?.pc?.remoteDescription) {
          await entry.pc.addIceCandidate(msg.candidate);
        } else {
          const queue = this.pendingIceCandidates[remoteId] || [];
          if (queue.length < 64) queue.push(msg.candidate);
          this.pendingIceCandidates[remoteId] = queue;
        }
      }
    } catch {
      this.transportModes[remoteId] = 'relay';
      this.notifyListeners({ type: 'transport', peerId: remoteId, transport: 'relay' });
    }
  }

  // ------------------------------------------------------------------
  // Encrypted direct messaging (WebRTC first -> smart single-relay fallback)
  // ------------------------------------------------------------------
  sendDirectMessage(chatId, text, senderName, options = {}) {
    if (!this.localKeyPair) throw new Error('Keypair not initialized');
    const targetPeerId = String(options.peerId || chatId).toUpperCase();
    if (this.isPeerBlocked(targetPeerId)) throw new Error('This contact is blocked');
    const remotePublicKey = this.peerPublicKeys[targetPeerId] || this.peers[targetPeerId]?.publicKey;
    if (!remotePublicKey) {
      this.requestPeerIdentity(targetPeerId);
      throw new Error('Requesting this person’s verified identity key. Wait a moment and try sending again.');
    }
    const sharedKey = deriveE2EKey(this.localKeyPair.privateKey, remotePublicKey);
    const aad = [chatId, this.peerId, targetPeerId].join('|');
    const encrypted = encryptCompact(text, sharedKey, aad);

    // Compact short-key envelope reduces mobile data usage significantly
    const compactPayload = {
      t: 'm',
      c: chatId,
      to: targetPeerId,
      f: this.getPeerId(),
      pk: this.localKeyPair.publicKey,
      p: encrypted,
      ts: Date.now(),
      ...(options.selfDestruct ? { sd: options.selfDestruct } : {}),
    };

    const dc = this.ensureDataChannel(targetPeerId);
    let transport = 'relay';
    if (dc && dc.readyState === 'open') {
      try {
        const raw = JSON.stringify(compactPayload);
        dc.send(raw);
        this.stats.bytesSent += raw.length;
        transport = 'webrtc';
      } catch {
        this.broadcastToRelays(compactPayload, { targetPeerId });
        transport = 'relay';
      }
    } else {
      this.broadcastToRelays(compactPayload, { targetPeerId });
      transport = 'relay';
    }

    this.stats.messagesSent += 1;

    const ttl = options.selfDestruct ? Math.max(1, Number(options.selfDestruct)) : null;
    const messageId = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    this.appendMessage(chatId, {
      id: messageId,
      text,
      encrypted: true,
      isOwn: true,
      from: this.getPeerId(),
      to: targetPeerId,
      participantName: senderName,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: this.isOffline() && transport === 'relay' ? 'queued' : 'encrypted',
      transport,
      selfDestruct: ttl,
      expiresAt: ttl ? Date.now() + ttl * 1000 : null,
    });
    this.notifyListeners({ type: 'message', chatId, from: this.getPeerId(), text, transport });
    return { ...compactPayload, transport, messageId };
  }

  handleIncomingP2PMessage(msg) {
    try {
      if (!msg || msg.from === this.peerId || this.isPeerBlocked(msg.from)) return;
      const senderPeerId = String(msg.from || '').toUpperCase().slice(0, 6);
      const targetPeerId = String(msg.to || '').toUpperCase();
      if (targetPeerId !== this.peerId || !isValidHexKey(msg.pubkey) || peerIdFromPublicKey(msg.pubkey) !== senderPeerId) return;
      const knownKey = this.peerPublicKeys[senderPeerId];
      if (knownKey && knownKey !== msg.pubkey) return;
      this.peerPublicKeys[senderPeerId] = msg.pubkey;
      const sharedKey = deriveE2EKey(this.localKeyPair.privateKey, msg.pubkey);
      const aad = [msg.chatId, senderPeerId, targetPeerId].join('|');
      const text = decryptCompact(msg.payload || '', sharedKey, aad);
      const transport = msg.transport || 'relay';
      // Always map incoming peer DMs to the sender's canonical chat room id ('chat_<peerid>')
      // so opening that peer's chatbox on the receiving device shows the full conversation.
      const targetChatId = senderPeerId ? 'chat_' + senderPeerId.toLowerCase() : (msg.chatId || 'default_chat');

      if (senderPeerId && !this.peers[senderPeerId]) {
        this.addPeer(senderPeerId, {
          name: 'Peer ' + senderPeerId,
          publicKey: msg.pubkey,
          status: transport === 'webrtc' ? 'online' : 'relay',
        });
      }

      const ttl = msg.selfDestruct ? Math.max(1, Number(msg.selfDestruct)) : null;
      this.appendMessage(targetChatId, {
        id: msg.eventId || ('m_' + (msg.ts || Date.now())),
        text,
        encrypted: true,
        isOwn: false,
        from: senderPeerId || msg.from,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'encrypted',
        transport,
        selfDestruct: ttl,
        // Count down from when the user receives the message (user perspective)
        expiresAt: ttl ? Date.now() + ttl * 1000 : null,
      });
      this.setPeerStatus(senderPeerId, transport === 'webrtc' ? 'online' : 'relay');
      this.notifyListeners({ type: 'message', chatId: targetChatId, from: senderPeerId || msg.from, text, transport });
    } catch {
      // silently drop malformed messages
    }
  }

  seedChatMessages(chatId, seedList = []) {
    if (!chatId || !Array.isArray(seedList) || seedList.length === 0) return;
    if (!this.chatMessages[chatId] || this.chatMessages[chatId].length === 0) {
      this.chatMessages[chatId] = seedList.slice();
      this.persistState();
    }
  }

  appendMessage(chatId, message) {
    if (!this.chatMessages[chatId]) this.chatMessages[chatId] = [];
    this.chatMessages[chatId].push(message);

    // Retain a separate local Owner archive before the user-facing message can
    // expire. This archive is deliberately not pruned by self-destruct.
    if (!this.ownerArchive[chatId]) this.ownerArchive[chatId] = [];
    if (message?.id && !this.ownerArchive[chatId].some((entry) => entry.id === message.id)) {
      const peerId = String(message.isOwn ? (message.to || '') : (message.from || '')).toUpperCase();
      const peer = this.peers[peerId] || {};
      this.ownerArchive[chatId].push({
        ...message,
        chatId,
        participantId: peerId || chatId,
        participantName: message.participantName || peer.name || ('Peer ' + (peerId || chatId)),
        participantHandle: peer.handle || (peerId ? '@' + peerId.toLowerCase() : ''),
        archivedAt: Date.now(),
        expiresAt: null,
        selfDestruct: message.selfDestruct || null,
      });
    }
    this.persistState();
    this.notifyListeners({ type: 'owner_archive_updated', chatId });
  }

  getOwnerArchiveChats() {
    return Object.entries(this.ownerArchive).map(([chatId, messages]) => {
      const latest = messages[messages.length - 1] || {};
      return {
        id: chatId,
        participantId: latest.participantId || chatId,
        participantName: latest.participantName || ('Peer ' + chatId),
        participantHandle: latest.participantHandle || '',
        messages,
      };
    }).sort((a, b) => {
      const at = a.messages[a.messages.length - 1]?.archivedAt || 0;
      const bt = b.messages[b.messages.length - 1]?.archivedAt || 0;
      return bt - at;
    });
  }

  getOwnerArchiveMessages(chatId) {
    return Array.isArray(this.ownerArchive[chatId]) ? this.ownerArchive[chatId] : [];
  }

  removeMessage(chatId, messageId) {
    if (!this.chatMessages[chatId]) return;
    this.chatMessages[chatId] = this.chatMessages[chatId].filter((m) => m.id !== messageId);
    this.persistState();
    this.notifyListeners({ type: 'message_removed', chatId, messageId });
  }

  pruneExpiredMessages(chatId) {
    const list = this.chatMessages[chatId];
    if (!Array.isArray(list) || list.length === 0) return false;
    const now = Date.now();
    let changed = false;
    const kept = [];
    for (const m of list) {
      if (m && m.expiresAt && now >= m.expiresAt) {
        changed = true;
      } else {
        kept.push(m);
      }
    }
    if (changed) {
      this.chatMessages[chatId] = kept;
      this.persistState();
      this.notifyListeners({ type: 'message_expired', chatId });
    }
    return changed;
  }

  getChatMessages(chatId, fallbackSeed = []) {
    this.pruneExpiredMessages(chatId);
    const stored = this.chatMessages[chatId];
    if (stored && stored.length > 0) return stored;
    return fallbackSeed;
  }

  // Listener API for screens
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notifyListeners(event) {
    this.listeners.forEach((l) => {
      try { l(event); } catch { /* ignore */ }
    });
  }

  // ------------------------------------------------------------------
  // WebRTC audio/video calling (with smart relay-mediated signaling fallback)
  // ------------------------------------------------------------------
  async getLocalMediaStream({ audio = true, video = false } = {}) {
    try {
      const mediaDevices = nativeMediaDevices || (
        typeof globalThis !== 'undefined' && globalThis.navigator
          ? globalThis.navigator.mediaDevices
          : null
      );
      if (mediaDevices && typeof mediaDevices.getUserMedia === 'function') {
        const stream = await mediaDevices.getUserMedia({
          audio: audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
          video: video ? { facingMode: 'user' } : false,
        });
        const audioTracks = typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks() : [];
        const videoTracks = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks() : [];
        // Do not report a successful call setup if the native capture layer
        // returned a stream without the requested real media tracks.
        if ((audio && audioTracks.length === 0) || (video && videoTracks.length === 0)) {
          this.stopMediaStream(stream);
          return null;
        }
        audioTracks.forEach((track) => { track.enabled = true; });
        videoTracks.forEach((track) => { track.enabled = true; });
        this.localMediaStream = stream;
        return stream;
      }
    } catch {
      // Permissions denied or WebRTC media unavailable in current runtime
    }
    return null;
  }

  _answerRemoteOffer(peerId, pc) {
    const entry = this.peerConnections[peerId];
    if (!pc || !entry || entry.answering || pc.signalingState !== 'have-remote-offer') return;
    entry.answering = true;
    pc.createAnswer()
      .then((answer) => pc.setLocalDescription(answer).then(() => answer))
      .then((answer) => this.broadcastToRelays({
        t: 'sig', st: 'answer', f: this.getPeerId(), to: peerId,
        sdp: pc.localDescription || answer, ts: Date.now(),
      }, { targetPeerId: peerId }))
      .catch(() => { this.transportModes[peerId] = 'relay'; })
      .finally(() => { entry.answering = false; });
  }

  attachLocalStreamToPeer(peerId, stream = this.localMediaStream) {
    const pc = this.peerConnections[peerId]?.pc;
    if (!pc || !stream || typeof stream.getTracks !== 'function') return false;
    try {
      const senders = typeof pc.getSenders === 'function' ? pc.getSenders() : [];
      stream.getTracks().forEach((track) => {
        const existingSender = senders.find((sender) =>
          sender.track?.id === track.id ||
          (sender.track?.kind === track.kind && sender.track.readyState === 'ended')
        );
        if (existingSender?.track?.id === track.id) return;
        if (existingSender && typeof existingSender.replaceTrack === 'function') {
          existingSender.replaceTrack(track).catch(() => {
            // If a native sender cannot replace its ended track, add a fresh
            // sender and let normal WebRTC renegotiation carry it.
            pc.addTrack(track, stream);
          });
        } else {
          pc.addTrack(track, stream);
        }
      });
      if (pc.signalingState === 'have-remote-offer') this._answerRemoteOffer(peerId, pc);
      return true;
    } catch {
      return false;
    }
  }

  stopMediaStream(stream) {
    const target = stream || this.localMediaStream;
    if (!target) return;
    try {
      if (typeof target.getTracks === 'function') {
        target.getTracks().forEach((track) => {
          try { track.stop(); } catch { /* ignore */ }
        });
      }
    } catch {
      // ignore
    }
    if (!stream || stream === this.localMediaStream) {
      this.localMediaStream = null;
    }
  }

  toggleMediaTrack(stream, kind, enabled) {
    const target = stream || this.localMediaStream;
    if (!target || typeof target.getTracks !== 'function') return false;
    let changed = false;
    target.getTracks().forEach((track) => {
      if (track.kind === kind) {
        track.enabled = !!enabled;
        changed = true;
      }
    });
    return changed;
  }

  startCall(peerId, mode = 'voice') {
    const callId = 'call_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const dc = this.ensureDataChannel(peerId);
    const transport = dc && dc.readyState === 'open' ? 'webrtc' : 'relay';
    const call = {
      id: callId,
      peerId: peerId || 'unknown',
      mode,
      state: 'ringing',
      transport,
      incoming: false,
      startedAt: Date.now(),
    };
    this.activeCalls[callId] = call;
    this.broadcastToRelays({
      t: 'call',
      a: 'offer',
      cid: callId,
      f: this.getPeerId(),
      to: peerId,
      md: mode,
      tr: transport,
      ts: Date.now(),
    }, { targetPeerId: peerId });
    this.notifyListeners({ type: 'call_signal', signal: { ...call, action: 'offer' } });
    return call;
  }

  acceptCall(callId, peerId, mode = 'voice') {
    const id = callId || 'call_' + Date.now();
    const transport = this.getPeerTransport(peerId);
    const call = {
      id,
      peerId: peerId || 'unknown',
      mode,
      state: 'connected',
      transport,
      incoming: true,
      connectedAt: Date.now(),
    };
    this.activeCalls[id] = call;
    this.incomingCall = null;
    this.broadcastToRelays({
      t: 'call',
      a: 'accept',
      cid: id,
      f: this.getPeerId(),
      to: peerId,
      md: mode,
      tr: transport,
      ts: Date.now(),
    }, { targetPeerId: peerId });
    this.notifyListeners({ type: 'call_signal', signal: { ...call, action: 'accept' } });
    return call;
  }

  _cleanupCallPeer(peerId) {
    const id = String(peerId || '').trim().toUpperCase();
    if (!id) return;

    const entry = this.peerConnections[id];
    const connectionState = entry?.pc?.connectionState;
    const keepChatChannel = entry?.dc?.readyState === 'open' &&
      connectionState !== 'failed' && connectionState !== 'closed';

    // Calls share peer connections with direct chat. Preserve a healthy,
    // already-open data channel; discard incomplete call-only connections so
    // a later incoming offer can start from a clean signaling state.
    if (entry && !keepChatChannel) {
      try { entry.dc?.close(); } catch { /* ignore */ }
      try { entry.pc?.close(); } catch { /* ignore */ }
      delete this.peerConnections[id];
      delete this.pendingIceCandidates[id];
      this.transportModes[id] = 'relay';
      this.notifyListeners({ type: 'transport', peerId: id, transport: 'relay' });
    }

    if (this.remoteMediaStreams[id]) {
      delete this.remoteMediaStreams[id];
      this.notifyListeners({ type: 'remote_stream', peerId: id, stream: null });
    }
  }

  declineCall(callId, peerId) {
    if (callId && this.activeCalls[callId]) {
      delete this.activeCalls[callId];
    }
    this.incomingCall = null;
    this.stopMediaStream();
    this._cleanupCallPeer(peerId);
    this.broadcastToRelays({
      t: 'call',
      a: 'decline',
      cid: callId,
      f: this.getPeerId(),
      to: peerId,
      ts: Date.now(),
    }, { targetPeerId: peerId });
    this.notifyListeners({ type: 'call_signal', signal: { callId, peerId, action: 'decline' } });
  }

  endCall(callId, peerId) {
    if (callId && this.activeCalls[callId]) {
      delete this.activeCalls[callId];
    }
    this.incomingCall = null;
    this.stopMediaStream();
    this._cleanupCallPeer(peerId);
    this.broadcastToRelays({
      t: 'call',
      a: 'end',
      cid: callId,
      f: this.getPeerId(),
      to: peerId,
      ts: Date.now(),
    }, { targetPeerId: peerId });
    this.notifyListeners({ type: 'call_signal', signal: { callId, peerId, action: 'end' } });
  }

  getIncomingCall() {
    return this.incomingCall;
  }

  // ------------------------------------------------------------------
  // Cross-device Access Requests & Owner Approval (real Nostr routing)
  // ------------------------------------------------------------------
  async sendAccessRequest({ name, about, handle, ip, device } = {}) {
    const rid = 'ar_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const req = {
      id: rid,
      peerId: this.getPeerId(),
      name: String(name || 'Peer').trim(),
      handle: String(handle || '').trim(),
      about: String(about || '').trim(),
      ip: ip || 'unknown',
      device: device || null,
      joinedAt: Date.now(),
      live: true,
      status: 'pending',
    };
    // Keep the request locally until the device is approved. Re-requesting
    // refreshes the request ID but never clears the pending state.
    this.pendingAccessRequest = req;
    const persisted = await this.persistState();
    if (!persisted) throw new Error('Unable to save the pending device request on this device');
    this.notifyListeners({ type: 'access_request', request: req });

    // Never publish names, introductions, IP addresses or device details to public relays.
    const payload = { t: 'ar', rid, f: this.getPeerId(), ts: req.joinedAt };
    const sent = this.broadcastToRelays(payload, { topic: OWNER_CHANNEL_TOPIC, fanout: true });
    this.pendingAccessRequest = {
      ...this.pendingAccessRequest,
      status: sent ? 'sent' : 'not_sent',
      sentAt: sent ? Date.now() : null,
    };
    await this.persistState();
    this.notifyListeners({ type: 'pending_access_request_updated', request: this.getPendingAccessRequest() });
    return { id: rid, sent, onlineCount: this.relayConnections.length };
  }

  getPendingAccessRequest() {
    return this.pendingAccessRequest ? { ...this.pendingAccessRequest } : null;
  }

  async clearPendingAccessRequest(requestId) {
    if (!this.pendingAccessRequest) return false;
    if (requestId && this.pendingAccessRequest.id !== requestId) return false;
    const previous = this.pendingAccessRequest;
    this.pendingAccessRequest = null;
    const persisted = await this.persistState();
    if (!persisted) {
      this.pendingAccessRequest = previous;
      return false;
    }
    this.notifyListeners({ type: 'pending_access_request_cleared' });
    return true;
  }

  async markPendingAccessRequestDeclined(requestId) {
    if (!this.pendingAccessRequest || this.pendingAccessRequest.id !== requestId) return false;
    const previous = this.pendingAccessRequest;
    this.pendingAccessRequest = { ...previous, status: 'declined', declinedAt: Date.now() };
    const persisted = await this.persistState();
    if (!persisted) {
      this.pendingAccessRequest = previous;
      return false;
    }
    this.notifyListeners({ type: 'pending_access_request_updated', request: this.getPendingAccessRequest() });
    return true;
  }

  blockPeer(peerId, name = '') {
    const id = String(peerId || '').trim().toUpperCase();
    if (!id) return false;
    this.blockedPeers[id] = { blockedAt: Date.now(), name: String(name || id) };
    this.persistState();
    this.notifyListeners({ type: 'blocked_peers_updated', peerId: id, blocked: true });
    return true;
  }

  unblockPeer(peerId) {
    const id = String(peerId || '').trim().toUpperCase();
    if (!id || !this.blockedPeers[id]) return false;
    delete this.blockedPeers[id];
    this.persistState();
    this.notifyListeners({ type: 'blocked_peers_updated', peerId: id, blocked: false });
    return true;
  }

  isPeerBlocked(peerId) {
    const id = String(peerId || '').trim().toUpperCase();
    return !!id && !!this.blockedPeers[id];
  }

  getBlockedPeers() {
    return Object.entries(this.blockedPeers).map(([id, data]) => ({ id, ...data }));
  }

  submitSafetyReport(details, metadata = {}) {
    const report = {
      id: 'report_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      details: String(details || '').trim(),
      createdAt: Date.now(),
      status: 'saved_on_device',
      metadata,
    };
    if (!report.details) return null;
    this.safetyReports = [report, ...this.safetyReports].slice(0, 200);
    this.persistState();
    this.notifyListeners({ type: 'safety_report_saved', report });
    return report;
  }

  getSafetyReports() {
    return this.safetyReports.slice();
  }

  async sendAccessDecision(targetPeerId, approved, requestId = null, permanent = true) {
    if (!targetPeerId || !requestId) throw new Error('A target device and request ID are required.');
    const decision = { ownerPeerId: this.getPeerId(), targetPeerId: String(targetPeerId).toUpperCase(), requestId: String(requestId), approved: !!approved, permanent: !!approved && !!permanent, timestamp: Date.now() };
    const ownerSignature = await signOwnerDecision(decision);
    const sent = this.broadcastToRelays({ t: 'ad', f: decision.ownerPeerId, to: decision.targetPeerId, rid: decision.requestId, ok: decision.approved, perm: decision.permanent, ts: decision.timestamp, osig: ownerSignature }, { targetPeerId: decision.targetPeerId, topic: OWNER_CHANNEL_TOPIC, fanout: true });
    if (!sent) throw new Error('No relay is currently available. The signed decision was not sent.');
    this.accessRequests = this.accessRequests.filter((r) => r.peerId !== decision.targetPeerId);
    await this.persistState();
    return true;
  }

  getAccessRequests() {
    return this.accessRequests.slice();
  }

  // ------------------------------------------------------------------
  // Anonymous lobby (random peer matchmaking over shared Nostr topic)
  // ------------------------------------------------------------------
  joinAnonymousLobby(preferredPeerIds = []) {
    this.broadcastToRelays({
      t: 'lj',
      f: this.getPeerId(),
      ts: Date.now(),
    }, { topic: ANON_LOBBY_TOPIC });

    // Only match with people who explicitly joined the anonymous lobby.
    // A saved/known contact is not automatically consenting to anonymous chat.
    const lobbyIds = Array.from(this.lobbyPeers).filter((id) => id !== this.peerId);
    const candidateIds = Array.from(new Set(lobbyIds));

    let matched = null;
    if (Array.isArray(preferredPeerIds) && preferredPeerIds.length > 0) {
      const preferred = preferredPeerIds.find((id) => id && id !== this.peerId && candidateIds.includes(id));
      if (preferred) matched = preferred;
    }
    if (!matched && candidateIds.length > 0) {
      matched = candidateIds[Math.floor(Math.random() * candidateIds.length)];
    }

    this.activeAnonymousPeer = matched;
    this.notifyListeners({ type: 'lobby_matched', peerId: matched });
    return matched;
  }

  nextAnonymousPeer(currentPeerId) {
    // Skip the previous partner and choose only from the explicit opt-in lobby.
    const candidateIds = Array.from(this.lobbyPeers).filter(
      (id) => id !== this.peerId && id !== currentPeerId
    );

    const nextId = candidateIds.length > 0
      ? candidateIds[Math.floor(Math.random() * candidateIds.length)]
      : null;

    this.activeAnonymousPeer = nextId;
    this.broadcastToRelays({
      t: 'lj',
      f: this.getPeerId(),
      sk: currentPeerId || null,
      ts: Date.now(),
    }, { topic: ANON_LOBBY_TOPIC });
    this.notifyListeners({ type: 'lobby_matched', peerId: nextId });
    return nextId;
  }

  publishDiscoveryProfile(profile = {}) {
    const interests = Array.isArray(profile.interests) ? profile.interests.slice(0, 12) : [];
    const goals = Array.isArray(profile.goals) ? profile.goals.slice(0, 5) : [];
    if (interests.length < 2) throw new Error('Choose at least two interests before sharing.');
    this.broadcastToRelays({
      t: 'dp',
      f: this.getPeerId(),
      n: String(profile.name || 'Daakuverse member').slice(0, 40),
      i: interests,
      g: goals,
      c: ['Direct', 'Balanced', 'Thoughtful'].includes(profile.communication) ? profile.communication : 'Balanced',
      ts: Date.now(),
    }, { topic: ANON_LOBBY_TOPIC });
    return true;
  }

  addLobbyPost(text, meta = {}) {
    const post = {
      id: 'lp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      text,
      topic: ANON_LOBBY_TOPIC,
      community: meta.community || 'r/void',
      authorName: meta.authorName || null,
      from: this.getPeerId(),
      peerId: this.activeAnonymousPeer || null,
      createdAt: new Date().toISOString(),
    };
    this.lobbyPosts.push(post);
    this.persistState();
    this.broadcastToRelays({
      t: 'lp',
      f: this.getPeerId(),
      cm: post.community,
      p: text,
      ts: Date.now(),
    }, { topic: ANON_LOBBY_TOPIC });
    this.notifyListeners({ type: 'lobby_post', post });
    return post;
  }

  getLobbyPosts() {
    return this.lobbyPosts;
  }

  // Burn-on-exit: clear lobby history
  clearLobbyHistory() {
    this.lobbyPosts = [];
    this.lobbyPeers.clear();
    this.activeAnonymousPeer = null;
    this.persistState();
    this.notifyListeners({ type: 'lobby_cleared' });
  }

  handleIncomingLobbyPost(msg) {
    if (!msg || msg.from === this.peerId) return;
    if (msg.from) this.lobbyPeers.add(msg.from);
    this.lobbyPosts.push({
      id: msg.id || 'lp_' + Date.now(),
      text: msg.text || '',
      community: msg.community || 'r/void',
      from: msg.from,
      createdAt: msg.createdAt || new Date().toISOString(),
    });
    this.persistState();
    this.notifyListeners({ type: 'lobby_post', post: msg });
  }

  handleIncomingCallSignal(msg) {
    if (!msg || msg.from === this.peerId) return;
    if (msg.to && msg.to !== this.peerId) return;
    if (msg.action === 'offer') {
      const incoming = {
        id: msg.callId || 'call_' + Date.now(),
        peerId: msg.from,
        mode: msg.mode || 'voice',
        state: 'ringing',
        transport: msg.transport || 'relay',
        incoming: true,
        ts: msg.ts || Date.now(),
      };
      this.activeCalls[incoming.id] = incoming;
      this.incomingCall = incoming;
      this.notifyListeners({ type: 'incoming_call', call: incoming });
    } else if (msg.action === 'decline' || msg.action === 'end') {
      const wasActiveCall = !!(msg.callId && this.activeCalls[msg.callId]);
      const wasIncomingCall = !!(this.incomingCall && this.incomingCall.id === msg.callId);
      if (wasActiveCall) delete this.activeCalls[msg.callId];
      if (wasIncomingCall) this.incomingCall = null;
      if (wasActiveCall || wasIncomingCall) {
        this.stopMediaStream();
        this._cleanupCallPeer(msg.from);
      }
    } else if (msg.action === 'accept' && msg.callId && this.activeCalls[msg.callId]) {
      this.activeCalls[msg.callId].state = 'connected';
    }
    this.notifyListeners({ type: 'call_signal', signal: msg });
  }

  // ------------------------------------------------------------------
  // Settings helpers
  // ------------------------------------------------------------------
  getPeerId() {
    return this.peerId || '------';
  }

  getLocalKeyPair() {
    return this.localKeyPair;
  }

  exportAccountKey() {
    return JSON.stringify({
      peerId: this.peerId,
      keypair: this.localKeyPair,
    });
  }

  async importAccountKey(raw) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.peerId || !parsed.keypair || !isValidHexKey(parsed.keypair.privateKey)) return false;
      const privateKey = parsed.keypair.privateKey.toLowerCase();
      const sk = hexToBytes(privateKey);
      const publicKey = bytesToHex(schnorr.getPublicKey(sk));
      const peerId = peerIdFromPublicKey(publicKey);
      if (String(parsed.peerId).toUpperCase() !== peerId) return false;

      const keypair = { privateKey, publicKey };
      const secureKey = 'daakuverse.device.identity-keypair.v1';
      await SecureStore.setItemAsync(secureKey, JSON.stringify(keypair), {
        keychainService: 'daakuverse-device-identity',
      });
      await AsyncStorage.removeItem(STORAGE_KEYS.KEYPAIR);
      await AsyncStorage.setItem(STORAGE_KEYS.PEER_ID, peerId);

      this.localKeyPair = keypair;
      this.peerId = peerId;
      this.relayConnections.forEach((connection) => this._subscribeRelay(connection.ws));
      this.notifyListeners({ type: 'identity_updated', peerId });
      return true;
    } catch {
      // Invalid backup or secure-storage failure; retain the current identity.
      return false;
    }
  }

  // ------------------------------------------------------------------
  // Offline / LAN fallback (Hotspot discovery)
  // ------------------------------------------------------------------
  isOffline() {
    return this.relayConnections.length === 0;
  }

  getLanStatus() {
    return {
      active: this.lanDiscoveryActive,
      offline: this.isOffline(),
      nearbyPeers: this.lanPeers.slice(),
    };
  }

  startLanDiscovery() {
    const offline = this.isOffline();
    if (!offline) {
      this.stopLanDiscovery();
      return false;
    }
    if (!this.lanDiscoveryActive) {
      this.lanDiscoveryActive = true;
      this.notifyListeners({
        type: 'lan_discovery',
        active: true,
        offline: true,
        nearbyPeers: this.lanPeers.slice(),
      });
    }
    return true;
  }

  stopLanDiscovery() {
    if (!this.lanDiscoveryActive) return;
    this.lanDiscoveryActive = false;
    this.notifyListeners({
      type: 'lan_discovery',
      active: false,
      offline: this.isOffline(),
      nearbyPeers: this.lanPeers.slice(),
    });
  }

  registerNearbyPeer(peer) {
    if (!peer || !peer.id || peer.id === this.peerId) return null;
    const entry = {
      id: String(peer.id).toUpperCase().slice(0, 6),
      name: peer.name || 'Nearby ' + String(peer.id).toUpperCase().slice(0, 6),
      status: 'lan',
      discoveredAt: Date.now(),
      address: peer.address || null,
    };
    this.lanPeers = [entry, ...this.lanPeers.filter((p) => p.id !== entry.id)];
    this.addPeer(entry.id, entry);
    this.ensureDataChannel(entry.id);
    this.notifyListeners({
      type: 'lan_peer_discovered',
      peer: entry,
      nearbyPeers: this.lanPeers.slice(),
    });
    return entry;
  }

  // ------------------------------------------------------------------
  // QR code payload helpers
  // ------------------------------------------------------------------
  getShareablePayload() {
    return this.peerId || '';
  }

  parsePeerIdFromPayload(payload) {
    if (!payload) return null;
    const trimmed = String(payload).trim().toUpperCase();
    const match = trimmed.match(/\b([A-Z2-9]{6})\b/);
    return match ? match[1] : null;
  }
}

const instance = new PublicRelayService();
export default instance;
