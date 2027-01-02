# Daakuverse voice and video calls

## Native media and audio routing

Calls use `@stream-io/react-native-webrtc` for real microphone/camera capture, RTP media tracks, peer connections and remote media. The call screen uses `RTCView` for local and remote video. Incoming remote audio is handled by the native WebRTC audio track; it is not an HTML audio element.

`react-native-incall-manager` owns the native in-call audio session. Voice calls start on the earpiece by default, video calls start on the speaker, and the call screen exposes speaker/earpiece switching. Android permissions include microphone, camera, audio settings and Bluetooth routing. A native rebuild is required after adding this dependency or changing native permissions.

The media layer verifies that requested microphone and camera tracks actually exist. The remote-track handler also creates a `MediaStream` when the native `ontrack` event supplies a track without `event.streams[0]`, so the video view and native audio pipeline still receive the track.

## TURN relay configuration

STUN-only connections cannot traverse every carrier, office, school or symmetric-NAT network. For reliable cross-network calls, configure a TURN service. The repository includes an optional Cloudflare Worker endpoint in `turn-server/worker.js`. It mints short-lived TURN REST credentials for a coturn-compatible server; it does not create or host the TURN server itself.

### 1. Configure a TURN server

Use a TURN provider that supports the coturn REST shared-secret credential mechanism, or operate coturn yourself. For coturn, configure the equivalent of:

```text
use-auth-secret
static-auth-secret=<same secret that will be stored in Cloudflare>
realm=<your-turn-domain>
```

Generate a long random shared secret (at least 32 characters). Keep it only in the TURN server configuration and the Cloudflare Worker secret store. Configure the TURN server's public address, UDP/TCP listener ports, TLS listener if used, and relay port range in the provider/server firewall.

### 2. Deploy the credential Worker

From the repository root, deploy the Worker:

```powershell
npx wrangler deploy turn-server/worker.js --name daakuverse-turn-credentials
```

Store the shared secret and the comma-separated TURN URLs as Worker secrets (Wrangler prompts for their values):

```powershell
npx wrangler secret put TURN_SHARED_SECRET
npx wrangler secret put TURN_SERVER_URLS
```

Example `TURN_SERVER_URLS` value:

```text
turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349?transport=tcp
```

The Worker returns `iceServers`, `ttlSeconds` and `expiresAt`. Credentials are HMAC-SHA1 signed using the server-side shared secret and expire after one hour by default. You can set `TURN_CREDENTIAL_TTL_SECONDS` in Worker variables; the endpoint enforces a maximum of one hour. Configure Cloudflare rate limiting for the Worker route to reduce credential-generation abuse.

The resulting public Worker URL should look like:

```text
https://daakuverse-turn-credentials.<your-subdomain>.workers.dev/api/turn-credentials
```

### 3. Connect the app to the endpoint

Set this Expo/EAS environment variable to the Worker URL:

```text
EXPO_PUBLIC_TURN_CREDENTIALS_URL=https://daakuverse-turn-credentials.<your-subdomain>.workers.dev/api/turn-credentials
```

For local Expo builds, put the variable in your local `.env` file. For EAS builds, add it to the EAS environment used by the build profile. The URL is public configuration; never put `TURN_SHARED_SECRET` or permanent TURN credentials in the app, GitHub, or an `EXPO_PUBLIC_*` variable.

The app validates TURN entries, keeps still-valid credentials during temporary endpoint outages, refreshes credentials before creating call peer connections, and refreshes them ahead of expiry while the app process is running. Without a configured endpoint, the app uses its public STUN servers only; some networks will still fail to connect.

## Rebuild and two-device test

After installing dependencies and setting native permissions, regenerate/rebuild the Android app so the InCallManager native module and permissions are included. A JavaScript reload or Expo Go session cannot add a new native module to an already-installed binary.

Test on two physical Android devices:
1. Start with both devices on the same Wi-Fi.
2. Repeat with one device on mobile data and the other on Wi-Fi.
3. Confirm voice in both directions, video in both directions, mute/unmute, speaker/earpiece, wired/Bluetooth headset routing, decline, end, and reconnect.
4. Confirm the call still works after TURN credentials refresh and after a network change.

A successful JavaScript bundle or a visible call screen is not proof of successful media transmission. Record the real-device result separately; this repository change does not claim that a two-device test has already passed.
