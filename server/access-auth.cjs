const { createPublicKey, verify } = require("node:crypto");
const { Buffer } = require("node:buffer");

function createAccessVerifier(
  env,
  { fetchImpl = fetch, now = () => Date.now() } = {},
) {
  const issuer = env.ACCESS_TEAM_DOMAIN?.replace(/\/$/, "");
  const audience = env.ACCESS_AUDIENCE;
  const email = env.ACCESS_ALLOWED_EMAIL?.trim().toLowerCase();
  const ready = !!(
    issuer &&
    /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) &&
    audience &&
    email &&
    env.DATA_OWNER_ID
  );
  let cache = { keys: [], expires: 0 };
  let pending;
  async function keys(refresh = false) {
    if (!refresh && cache.expires > now()) return cache.keys;
    if (!pending)
      pending = (async () => {
        const response = await fetchImpl(`${issuer}/cdn-cgi/access/certs`, {
          signal: AbortSignal.timeout(5000),
          redirect: "error",
        });
        if (!response.ok) throw new Error("Access signing keys unavailable");
        const body = await response.json();
        if (!Array.isArray(body.keys) || body.keys.length > 20)
          throw new Error("Invalid Access keys");
        cache = { keys: body.keys, expires: now() + 300_000 };
        return cache.keys;
      })().finally(() => {
        pending = undefined;
      });
    return pending;
  }
  return {
    ready,
    async authenticate(token) {
      if (!ready || typeof token !== "string" || token.length > 16_384)
        return null;
      try {
        const parts = token.split(".");
        if (
          parts.length !== 3 ||
          parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))
        )
          return null;
        const header = JSON.parse(Buffer.from(parts[0], "base64url"));
        const payload = JSON.parse(Buffer.from(parts[1], "base64url"));
        if (
          header.alg !== "RS256" ||
          typeof header.kid !== "string" ||
          header.crit
        )
          return null;
        const seconds = Math.floor(now() / 1000);
        if (
          payload.iss !== issuer ||
          !Array.isArray(payload.aud) ||
          !payload.aud.includes(audience) ||
          !Number.isFinite(payload.exp) ||
          payload.exp <= seconds ||
          (payload.nbf !== undefined &&
            (!Number.isFinite(payload.nbf) || payload.nbf > seconds + 30)) ||
          (payload.iat !== undefined &&
            (!Number.isFinite(payload.iat) || payload.iat > seconds + 30)) ||
          typeof payload.sub !== "string" ||
          !payload.sub ||
          typeof payload.email !== "string" ||
          payload.email.toLowerCase() !== email
        )
          return null;
        let jwk = (await keys()).find((key) => key.kid === header.kid);
        if (!jwk)
          jwk = (await keys(true)).find((key) => key.kid === header.kid);
        if (
          !jwk ||
          jwk.kty !== "RSA" ||
          (jwk.alg && jwk.alg !== "RS256") ||
          (jwk.use && jwk.use !== "sig")
        )
          return null;
        const key = createPublicKey({ key: jwk, format: "jwk" });
        if (
          !verify(
            "RSA-SHA256",
            Buffer.from(`${parts[0]}.${parts[1]}`),
            key,
            Buffer.from(parts[2], "base64url"),
          )
        )
          return null;
        return { userId: env.DATA_OWNER_ID, email };
      } catch {
        return null;
      }
    },
  };
}
module.exports = { createAccessVerifier };
