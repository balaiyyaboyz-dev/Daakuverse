const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept",
  "Cache-Control": "no-store",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function toBase64(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function createTurnCredential(secret, username) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(username)
  );
  return toBase64(signature);
}

async function shortClientId(request) {
  const address = request.headers.get("CF-Connecting-IP") || "unknown-client";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address));
  return Array.from(new Uint8Array(digest).slice(0, 12))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname !== "/api/turn-credentials") return json({ error: "Not found" }, 404);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);

    const sharedSecret = env.TURN_SHARED_SECRET;
    const serverUrls = String(env.TURN_SERVER_URLS || "")
      .split(",")
      .map((url) => url.trim())
      .filter((url) => /^turns?:/i.test(url));

    if (!sharedSecret || sharedSecret.length < 32 || serverUrls.length === 0) {
      return json({ error: "TURN service is not configured" }, 503);
    }

    const configuredTtl = Number(env.TURN_CREDENTIAL_TTL_SECONDS || 3600);
    const ttlSeconds = Number.isFinite(configuredTtl)
      ? Math.max(60, Math.min(3600, Math.floor(configuredTtl)))
      : 3600;
    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    const clientId = await shortClientId(request);
    const nonceBytes = crypto.getRandomValues(new Uint8Array(8));
    const nonce = Array.from(nonceBytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const username = expiresAt + ":" + clientId + ":" + nonce;
    const credential = await createTurnCredential(sharedSecret, username);

    return json({
      iceServers: [{ urls: serverUrls, username, credential }],
      ttlSeconds,
      expiresAt: expiresAt * 1000,
    });
  },
};
