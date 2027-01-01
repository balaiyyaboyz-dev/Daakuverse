import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

// Only the SHA-256 digest is shipped in the app; the private code is not stored in source.
const OWNER_CODE_SHA256 = 'c4caadcc1c22774b7161210bf33caec97de04df0c512049e38184062294ea795';

export function verifyOwnerCode(input) {
  const code = String(input || '').toUpperCase().replace(/[-\\s]/g, '');
  if (!/^[A-Z2-7]{52}$/.test(code)) return false;
  const bytes = new Uint8Array(code.length);
  for (let i = 0; i < code.length; i += 1) bytes[i] = code.charCodeAt(i);
  return bytesToHex(sha256(bytes)) === OWNER_CODE_SHA256;
}
