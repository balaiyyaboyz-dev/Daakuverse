# Permanent Owner key setup

Daakuverse uses one permanent Ed25519 public key compiled into the app. The matching 32-byte private seed is required to generate daily signed Owner Codes and to sign device approval decisions.

## Important

- The public key is fixed in `src/security/ownerPublicKey.js`.
- Never run a script that generates a replacement key pair or overwrites that file.
- The private seed must derive exactly the public key already committed in the app.
- Keep the private seed only on the trusted Owner device/computer. Never commit it, upload it, or paste it into chats.

## Configure the matching private seed

On the trusted PC, create `owner-private-key.json` in the repository root with this structure:

```json
{
  "privateKeySeedHex": "YOUR_64_CHARACTER_PRIVATE_SEED"
}
```

The seed must be the exact 64-character hexadecimal Ed25519 seed that corresponds to the permanent public key in `src/security/ownerPublicKey.js`. Do not use a random seed or a seed from a different key pair.

Run:

```sh
node setup-owner-keypair.mjs
```

The script verifies that the seed matches the fixed public key and prints today's signed Owner Code. It does not generate or modify any key.

## Android Owner signing

In Owner Command, import the matching 64-character private seed using **Securely Import Owner Key**. The app checks that it derives the compiled public key and stores it with Android SecureStore.

## If the private seed is unavailable

The public key alone cannot generate Owner Codes or sign approval decisions. You cannot recover the private seed from the public key. Obtain the original matching seed from the key-generation source. Do not replace the permanent public key unless you intentionally plan a coordinated key rotation and new app release.
