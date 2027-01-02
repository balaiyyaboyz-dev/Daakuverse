#!/usr/bin/env node
/**
 * Generate today's signed Owner Code using an already-created Ed25519 key.
 * This script NEVER generates or replaces the permanent public key.
 *
 * Place the matching private seed in owner-private-key.json on the trusted PC:
 * { "privateKeySeedHex": "<64 lowercase hex characters>" }
 *
 * Run: node setup-owner-keypair.mjs
 */
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DOMAIN = 'DAAKUVERSE_OWNER_BOOTSTRAP_V2';
const PRIVATE_PATH = resolve(process.cwd(), 'owner-private-key.json');
const PUBLIC_MODULE_PATH = resolve(process.cwd(), 'src/security/ownerPublicKey.js');
const PRIVATE_DER_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const EXPECTED_PUBLIC_KEY_HEX = 'cbc5678b09d913b953d10f8ef1d6018fe678d9f0503aa486747ea47afae3546b';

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

if (!existsSync(PRIVATE_PATH)) {
  throw new Error('Missing owner-private-key.json. Import the private seed that matches the committed public key; this script will not generate a replacement.');
}

const saved = JSON.parse(readFileSync(PRIVATE_PATH, 'utf8'));
const seedHex = String(saved.privateKeySeedHex || '').trim().toLowerCase();
if (!/^[0-9a-f]{64}$/.test(seedHex)) {
  throw new Error('The private seed must be exactly 64 hexadecimal characters.');
}

const seed = Buffer.from(seedHex, 'hex');
const privateKey = createPrivateKey({
  key: Buffer.concat([PRIVATE_DER_PREFIX, seed]),
  format: 'der',
  type: 'pkcs8',
});
const publicKeyHex = createPublicKey(privateKey)
  .export({ format: 'der', type: 'spki' })
  .subarray(-32)
  .toString('hex');

if (publicKeyHex !== EXPECTED_PUBLIC_KEY_HEX) {
  throw new Error('Private seed does not match the permanent public key in src/security/ownerPublicKey.js. No files were changed.');
}

const date = todayInIndia();
const payload = DOMAIN + '|' + date;
const signatureHex = sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('hex');

console.log('\nDAAKUVERSE DAILY OWNER CODE');
console.log('Date (India): ' + date);
console.log('\n' + date + '.' + signatureHex + '\n');
console.log('Permanent public key verified; no key files were modified.');
console.log('Keep owner-private-key.json secret and never commit it.');
