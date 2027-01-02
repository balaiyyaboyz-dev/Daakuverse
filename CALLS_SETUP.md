# Daakuverse voice and video calls

## Architecture: no Daakuverse-owned backend

Daakuverse does not require a server operated by the app owner. Peer discovery, encrypted signalling and message fallback use the configured public Nostr relay pool. WebRTC attempts direct peer-to-peer media using public STUN servers. The public relays are third-party infrastructure, not a private Daakuverse backend.

The default configuration is STUN-only and requires no TURN account, Cloudflare Worker, custom API, or server deployment. Direct calls can work when both networks permit peer-to-peer connectivity. Some carrier, office, school and symmetric-NAT networks block direct paths; those networks may need an optional third-party TURN service. TURN relays media and is not a Daakuverse application server.

## Native media and audio routing

Calls use `@stream-io/react-native-webrtc` for real microphone/camera capture, RTP media tracks, peer connections and remote media. The call screen uses `RTCView` for local and remote video. Incoming remote audio is handled by the native WebRTC audio track; it is not an HTML audio element.

`react-native-incall-manager` owns the native in-call audio session. Voice calls start on the earpiece by default, video calls start on the speaker, and the call screen exposes speaker/earpiece switching. Android permissions include microphone, camera, audio settings and Bluetooth routing. A native rebuild is required after adding this dependency or changing native permissions.

The media layer verifies that requested microphone and camera tracks actually exist. The remote-track handler also creates a `MediaStream` when the native `ontrack` event supplies a track without `event.streams[0]`, so the video view and native audio pipeline still receive the track.

## Optional TURN support (not required)

Leave `EXPO_PUBLIC_TURN_CREDENTIALS_URL` unset to use the built-in public STUN servers only. This is the default and does not require any additional deployment or credentials.

If direct calls fail on restrictive networks, you can optionally subscribe to a third-party TURN provider that supports short-lived credentials using the coturn REST shared-secret format. Configure the provider's credential endpoint as:

```text
EXPO_PUBLIC_TURN_CREDENTIALS_URL=https://<provider-credential-endpoint>
```

The endpoint must return JSON containing an `iceServers` array and either `ttlSeconds` or `expiresAt`. The app validates the returned TURN entries, keeps still-valid credentials during temporary endpoint outages, refreshes credentials before creating call peer connections, and refreshes them ahead of expiry while the app process is running.

The app does not host a TURN server or a credential API. Do not put long-lived TURN secrets or permanent TURN credentials in the app, GitHub, or an `EXPO_PUBLIC_*` variable. Do not deploy the removed sample Worker; it was an optional example, not a required part of Daakuverse.

## Background and terminated-app call alerts

The current Nostr relay signalling can deliver call invitations while the recipient app is connected. It cannot reliably wake an app that Android has fully terminated or that is not maintaining a relay connection. Reliable terminated-app alerts would require an optional push provider (for example, FCM) and a sender-side delivery component. This is not part of the serverless default and is not configured in this repository. Calls and chat should not depend on push being enabled.

## Rebuild and two-device test

After installing dependencies and setting native permissions, regenerate/rebuild the Android app so the InCallManager native module and permissions are included. A JavaScript reload or Expo Go session cannot add a new native module to an already-installed binary.

Test on two physical Android devices:
1. Start with both devices on the same Wi-Fi.
2. Repeat with one device on mobile data and the other on Wi-Fi.
3. Confirm voice in both directions, video in both directions, mute/unmute, speaker/earpiece, wired/Bluetooth headset routing, decline, end, and reconnect.
4. If an optional TURN provider is configured, confirm calls still work after credential refresh and after a network change.

A successful JavaScript bundle or a visible call screen is not proof of successful media transmission. Record the real-device result separately; this repository change does not claim that a two-device test has already passed.
