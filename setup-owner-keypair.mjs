#!/usr/bin/env node
/**
 * Daakuverse daily Owner Code generator.
 *
 * First run: creates owner-private-key.json (KEEP PRIVATE) and writes the
 * matching public key to src/security/ownerPublicKey.js.
 * Later runs: reuses the same private key and prints today's signed code.
 *
 * Run from the repository root:
 *   node setup-owner-keypair.mjs
 *
 * Never upload, share, or commit owner-private-key.json.
 */
import {
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
} from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DOMAIN = 'DAAKUVERSE_OWNER_BOOTSTRAP_V2';
const ROOT = process.cwd();
const PRIVATE_PATH = resolve(ROOT, 'owner-private-key.json');
const PUBLIC_MODULE_PATH = resolve(ROOT, 'src/security/ownerPublicKey.js');
const PRIVATE_DER_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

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

function loadOrCreateSeed() {
  if (existsSync(PRIVATE_PATH)) {
    const saved = JSON.parse(readFileSync(PRIVATE_PATH, 'utf8'));
    if (!/^[0-9a-f]{64}$/i.test(saved.privateKeySeedHex || '')) {
      throw new Error('owner-private-key.json is invalid. Do not overwrite it; restore your secure backup.');
    }
    return Buffer.from(saved.privateKeySeedHex, 'hex');
  }

  const seed = randomBytes(32);
  writeFileSync(
    PRIVATE_PATH,
    JSON.stringify({
      algorithm: 'Ed25519',
      privateKeySeedHex: seed.toString('hex'),
      warning: 'SECRET: never share or commit this file. Keep an encrypted offline backup.',
    }, null, 2) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  return seed;
}

const seed = loadOrCreateSeed();
const privateKey = createPrivateKey({
  key: Buffer.concat([PRIVATE_DER_PREFIX, seed]),
  format: 'der',
  type: 'pkcs8',
});
const publicDer = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
const publicKeyHex = publicDer.subarray(-32).toString('hex');

writeFileSync(
  PUBLIC_MODULE_PATH,
  '// Generated locally by: node setup-owner-keypair.mjs\n' +
  '// This public key is safe to commit. Never commit owner-private-key.json.\n' +
  "export const OWNER_PUBLIC_KEY_HEX = '" + publicKeyHex + "';\n",
);

const date = todayInIndia();
const payload = DOMAIN + '|' + date;
const signatureHex = sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('hex');

console.log('\nDAAKUVERSE DAILY OWNER CODE');
console.log('Date (India): ' + date);
console.log('\n' + date + '.' + signatureHex + '\n');
console.log('Private key: ' + PRIVATE_PATH);
console.log('Public key module updated: ' + PUBLIC_MODULE_PATH);
console.log('Open owner-private-key.json and copy privateKeySeedHex into Owner Command → Securely Import Owner Key.');\nconsole.log('Commit src/security/ownerPublicKey.js, but NEVER commit or share owner-private-key.json.');
