import * as SecureStore from 'expo-secure-store';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { OWNER_PUBLIC_KEY_HEX } from './ownerPublicKey';

const STORE_KEY = 'daakuverse.owner.signing-seed.v1';
const DOMAIN = 'DAAKUVERSE_DEVICE_DECISION_V1';
const MAX_AGE_MS = 10 * 60 * 1000;

function validSeed(seed) {
  return typeof seed === 'string' && /^[0-9a-f]{64}$/i.test(seed);
}

function decisionBytes(decision) {
  const canonical = JSON.stringify([
    DOMAIN,
    String(decision.ownerPeerId || ''),
    String(decision.targetPeerId || '').toUpperCase(),
    String(decision.requestId || ''),
    !!decision.approved,
    !!decision.permanent,
    Number(decision.timestamp),
  ]);
  const bytes = new Uint8Array(canonical.length);\n  for (let i = 0; i < canonical.length; i += 1) bytes[i] = canonical.charCodeAt(i);\n  return bytes;
}

export async function storeOwnerSigningSeed(seedHex) {
  const seed = String(seedHex || '').trim().toLowerCase();
  if (!validSeed(seed)) throw new Error('The Owner private seed must be exactly 64 hexadecimal characters.');
  if (!/^[0-9a-f]{64}$/i.test(OWNER_PUBLIC_KEY_HEX || '')) {
    throw new Error('The app has no registered Owner public key. Generate and commit the public key first.');
  }
  const derivedPublicKey = bytesToHex(ed25519.getPublicKey(hexToBytes(seed)));
  if (derivedPublicKey !== OWNER_PUBLIC_KEY_HEX.toLowerCase()) {
    throw new Error('This private seed does not match the Owner public key in this app.');
  }
  await SecureStore.setItemAsync(STORE_KEY, seed, { keychainService: 'daakuverse-owner-signing' });
  return true;
}

export async function isOwnerSigningKeyConfigured() {
  try {
    const seed = await SecureStore.getItemAsync(STORE_KEY, { keychainService: 'daakuverse-owner-signing' });
    return validSeed(seed) &&
      bytesToHex(ed25519.getPublicKey(hexToBytes(seed))) === String(OWNER_PUBLIC_KEY_HEX || '').toLowerCase();
  } catch {
    return false;
  }
}

export async function signOwnerDecision(decision) {
  const seed = await SecureStore.getItemAsync(STORE_KEY, { keychainService: 'daakuverse-owner-signing' });
  if (!validSeed(seed)) throw new Error('Import the Owner signing key on this device before approving requests.');
  const publicKey = bytesToHex(ed25519.getPublicKey(hexToBytes(seed)));
  if (publicKey !== String(OWNER_PUBLIC_KEY_HEX || '').toLowerCase()) {
    throw new Error('Stored Owner signing key does not match the registered public key.');
  }
  const signature = ed25519.sign(decisionBytes(decision), hexToBytes(seed));
  return bytesToHex(signature);
}

export function verifyOwnerDecision(decision) {
  try {
    if (!decision || !/^[0-9a-f]{128}$/i.test(decision.ownerSignature || '')) return false;
    if (!/^[0-9a-f]{64}$/i.test(OWNER_PUBLIC_KEY_HEX || '')) return false;
    const age = Date.now() - Number(decision.timestamp);
    if (!Number.isFinite(age) || age < -60_000 || age > MAX_AGE_MS) return false;
    if (!decision.ownerPeerId || !decision.targetPeerId || !decision.requestId) return false;
    return ed25519.verify(
      hexToBytes(decision.ownerSignature),
      decisionBytes(decision),
      hexToBytes(OWNER_PUBLIC_KEY_HEX),
    );
  } catch {
    return false;
  }
}
