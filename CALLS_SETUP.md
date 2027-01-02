# Daakuverse voice and video calls

## Native media and audio routing

Calls use `@stream-io/react-native-webrtc` for real microphone/camera capture, RTP media tracks, peer connections and remote media. The call screen uses `RTCView` for remote/local video. Incoming remote audio is rendered by the native WebRTC audio track; it is not an HTML audio element.

`react-native-incall-manager` owns the native in-call audio session. It routes voice calls to the earpiece by default, video calls to the speaker, and exposes the speaker/earpiece control. Android permissions include microphone, camera, audio settings and Bluetooth routing. A native rebuild is required after adding this dependency or changing native permissions.

The app now rejects a media capture result if the requested microphone or camera track is missing. This avoids showing a call as media-ready when the native capture layer did not supply the requested track.

## TURN relay configuration (required for restrictive networks)

STUN-only connections cannot traverse every carrier, office, school or symmetric-NAT network. Configure an authenticated TURN service for reliable cross-network calls.

Set this Expo/EAS public environment variable:

```text
EXPO_PUBLIC_TURN_CREDENTIALS_URL=https://YOUR-DOMAIN.example/api/turn-credentials
```

The HTTPS endpoint must return short-lived TURN credentials in this shape:

```json
{
  "iceServers": [
    {
      "urls": [
        "turn:turn.example.com:3478?transport=udp",
        "turn:turn.example.com:3478?transport=tcp",
        "turns:turn.example.com:5349?transport=tcp"
      ],
      "username": "SHORT_LIVED_USERNAME",
      "credential": "SHORT_LIVED_PASSWORD"
    }
  ]
}
```

The endpoint may return an array of ICE server objects directly instead of wrapping it in `iceServers`.

**Security:** Do not put a permanent TURN username/password or provider API secret in the app, GitHub, or an `EXPO_PUBLIC_*` variable. The endpoint must authenticate/authorize requests as appropriate and mint time-limited TURN credentials (for example, using the TURN provider's REST API/shared-secret mechanism). The app bundles the endpoint URL, not the provider secret. Without this endpoint the app continues using its public STUN servers, but some networks will fail to connect.

## Rebuild and test

After installing dependencies and configuring the endpoint, regenerate/rebuild the native Android app so the InCallManager native module and permissions are included. Test on two physical Android devices, first on the same Wi-Fi, then with one device on mobile data. Confirm microphone audio in both directions, camera video in both directions, mute, speaker/earpiece, wired/Bluetooth headset routing, call end, and reconnect after network changes.

A successful JavaScript bundle or a visible call screen is not proof of successful media transmission. Record the two-device test result separately.
