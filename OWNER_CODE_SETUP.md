# Daily Owner Code setup

The app verifies a daily Owner Code using an Ed25519 public key. The matching private key must stay on the Owner's trusted computer and must never be included in the APK, GitHub, screenshots, or chat.

## One-time setup on the Owner's PC

1. Clone the `feature/native-webrtc-calls` branch with GitHub Desktop, or open the existing local checkout.
2. Install Node.js 18 or newer if it is not already installed.
3. Open a terminal in the repository's root folder.
4. Run:

   ```sh
   node setup-owner-keypair.mjs
   ```

5. The script creates `owner-private-key.json` locally and updates `src/security/ownerPublicKey.js`.
6. Commit and push **only** `src/security/ownerPublicKey.js`. The root `owner-private-key.json` is ignored by Git. Check the files staged for commit before pushing.

## Generate the daily code

Run `node setup-owner-keypair.mjs` whenever you need the current code. It uses the current date in India Standard Time and prints a signed code for that date. The app rejects codes from previous dates and codes with an invalid signature.

## Protect the private key

- Never commit, upload, email, message, or paste `owner-private-key.json`.
- Keep an encrypted offline backup in a safe place. Anyone who obtains this file can generate Owner Codes.
- If the key is lost, a new key pair must be generated, its public key committed, and a new app build installed.
- If the private key is exposed, rotate it immediately and distribute a build containing the replacement public key.

## Important limitation

The daily signature prevents people from inventing codes by reverse-engineering a date formula or extracting a shared secret from the APK. It does not create a global one-time Owner registry. The existing first-Owner claim is still limited to each app installation; a server-backed or otherwise globally coordinated claim is needed to enforce one Owner across every fresh installation.
