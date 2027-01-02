import { ed25519 } from '@noble/curves/ed25519.js';
import { OWNER_PUBLIC_KEY_HEX } from './ownerPublicKey';

const OWNER_CODE_DOMAIN = 'DAAKUVERSE_OWNER_BOOTSTRAP_V2';

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = {};
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = part.value;
  }
  return values.year + '-' + values.month + '-' + values.day;
}

export function verifyOwnerCode(input) {
  try {
    if (typeof OWNER_PUBLIC_KEY_HEX !== 'string' || !/^[0-9a-f]{64}$/i.test(OWNER_PUBLIC_KEY_HEX)) return false;
    const code = String(input || '').trim();
    const match = /^(\d{4}-\d{2}-\d{2})\.([0-9a-f]{128})$/i.exec(code);
    if (!match || match[1] !== todayInIndia()) return false;

    const publicKey = hexToBytes(OWNER_PUBLIC_KEY_HEX);
    const signature = hexToBytes(match[2]);
    const message = OWNER_CODE_DOMAIN + '|' + match[1];
    const messageBytes = new Uint8Array(message.length);
    for (let i = 0; i < message.length; i += 1) messageBytes[i] = message.charCodeAt(i);

    return !!(publicKey && signature && ed25519.verify(signature, messageBytes, publicKey));
  } catch {
    return false;
  }
}
