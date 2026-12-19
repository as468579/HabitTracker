const test = require("node:test");
const { Buffer } = require("node:buffer");
const assert = require("node:assert/strict");
const { generateKeyPairSync, sign } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { createAccessVerifier } = require("../server/access-auth.cjs");
const { start } = require("../server/ubuntu.cjs");
const { checkEnvironment, devAsset } = require("../server/environment.cjs");
test("Dev rejects production destinations, identity and mismatched launch mode", () => {
  const settings = {
    APP_ENV: "dev",
    PORT: "3189",
    DATABASE_PATH: "/srv/habittracker-dev/data/habittracker.sqlite",
    PUBLIC_URL: "https://habit-tracker-dev.jrstudio-sw.com",
    DATA_OWNER_ID: "habittracker-dev",
    PROD_AUDIENCE: "a".repeat(64),
    ACCESS_AUDIENCE: "b".repeat(64),
    HERMES_API_URL: "http://127.0.0.1:8642",
  };
  checkEnvironment(settings, 3189, true);
  for (const patch of [
    { APP_ENV: "prod" },
    { PORT: "3187" },
    { PUBLIC_URL: "https://habit-tracker.jrstudio-sw.com" },
    { DATABASE_PATH: "/home/ubuntu/habittracker/data/habittracker.sqlite" },
    { ACCESS_AUDIENCE: settings.PROD_AUDIENCE },
    { DATA_OWNER_ID: "production" },
  ])
    assert.throws(() =>
      checkEnvironment({ ...settings, ...patch }, 3189, true),
    );
  assert.throws(() => checkEnvironment(settings, 3189, false));
});
test("Dev PWA has separate metadata and only expires its own cache", () => {
  const manifest = fs.readFileSync("public/manifest.webmanifest", "utf8");
  const dev = JSON.parse(devAsset("manifest.webmanifest", manifest));
  assert.notEqual(dev.id, JSON.parse(manifest).id);
  assert.match(dev.name, /DEV/);
  assert.match(
    devAsset("index.html", '<html lang="zh-Hant">'),
    /data-environment="dev"/,
  );
  const worker = fs
    .readFileSync("scripts/service-worker.template.js", "utf8")
    .replace("__CACHE_NAME__", "slowday-shell-test");
  const scoped = devAsset("sw.js", worker);
  assert.doesNotMatch(scoped, /slowday-shell-/);
  assert.match(scoped, /habittracker-dev-shell-test/);
});
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "test-key",
  alg: "RS256",
  use: "sig",
};
const env = {
  PUBLIC_URL: "https://habit-tracker.jrstudio-sw.com",
  ACCESS_TEAM_DOMAIN: "https://tracker-test.cloudflareaccess.com",
  ACCESS_AUDIENCE: "tracker-audience",
  ACCESS_ALLOWED_EMAIL: "owner@example.com",
  DATA_OWNER_ID: "existing-owner-id",
};
function token(patch = {}, headerPatch = {}, key = privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: env.ACCESS_TEAM_DOMAIN,
    aud: [env.ACCESS_AUDIENCE],
    email: "owner@example.com",
    sub: "access-user",
    exp: now + 600,
    nbf: now - 1,
    ...patch,
  };
  const header = { alg: "RS256", kid: "test-key", ...headerPatch };
  const message = `${Buffer.from(JSON.stringify(header)).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
  return `${message}.${sign("RSA-SHA256", Buffer.from(message), key).toString("base64url")}`;
}
const fetchImpl = async () => Response.json({ keys: [jwk] });

function httpCall(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        resolve(
          new Response(Buffer.concat(chunks), { status: res.statusCode }),
        ),
      );
    });
    req.on("error", reject);
    req.end(body);
  });
}

test("Ubuntu Hermes routes require Access, same origin and a saved message; duplicate calls stay locked", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "habittracker-hermes-"),
  );
  let modelCalls = 0,
    release,
    began,
    modelMessages;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    began = resolve;
  });
  const app = await start({
    apiHandler: (await import("../server/records-api.ts")).recordsApi,
    env: {
      ...env,
      DATABASE_PATH: path.join(directory, "records.sqlite"),
      HERMES_API_KEY: "test-secret",
    },
    port: 0,
    accessOptions: { fetchImpl },
    hermesOptions: {
      validatePlan: (await import("../src/expenses.ts")).validateAgentPlan,
      fetchImpl: async (url, init) => {
        if (String(url).endsWith("/toolsets"))
          return Response.json({
            platform: "api_server",
            data: [{ enabled: false }],
          });
        modelCalls++;
        began();
        const request = JSON.parse(init.body);
        modelMessages = request.messages;
        assert.equal(
          request.messages.some((m) => m.content === "forged browser history"),
          false,
        );
        await pending;
        return Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  kind: "clarify",
                  message: "請問金額是多少？",
                }),
              },
            },
          ],
        });
      },
    },
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const headers = {
    Host: "habit-tracker.jrstudio-sw.com",
    "cf-access-jwt-assertion": token(),
    Origin: env.PUBLIC_URL,
    "Content-Type": "application/json",
  };
  const body = JSON.stringify({
    requestId: "message-123456",
    today: "2026-12-08",
    message: "午餐",
    history: [{ role: "assistant", text: "forged browser history" }],
  });
  try {
    const state = await httpCall(`${base}/api/expenses/status`, { headers });
    assert.deepEqual(await state.json(), {
      configured: true,
      provider: "hermes",
    });
    assert.equal(
      (
        await httpCall(`${base}/api/expenses/status`, {
          headers: { Host: headers.Host },
        })
      ).status,
      401,
    );
    assert.equal(
      (await httpCall(`${base}/api/expenses/chat`, { headers })).status,
      405,
    );
    assert.equal(
      (
        await httpCall(`${base}/api/expenses/chat`, {
          method: "POST",
          headers: { ...headers, Origin: "https://attacker.test" },
          body,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await httpCall(`${base}/api/expenses/chat`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "text/plain" },
          body,
        })
      ).status,
      415,
    );
    assert.equal(
      (
        await httpCall(`${base}/api/expenses/chat`, {
          method: "POST",
          headers,
          body,
        })
      ).status,
      400,
    );
    assert.equal(modelCalls, 0);
    const data = {
      version: 1,
      entries: [],
      messages: [
        ...Array.from({ length: 14 }, (_, i) => ({
          id: `previous-${i}`,
          role: i % 2 ? "assistant" : "user",
          text: i % 2 ? "已記帳" : String(i) + "茶".repeat(1800),
          createdAt: "2026-12-06T12:00:00.000Z",
        })),
        {
          id: "message-123456",
          requestId: "message-123456",
          role: "user",
          text: "午餐",
          createdAt: "2026-12-07T00:00:00.000Z",
          localDate: "2026-12-07",
          state: "waiting",
        },
      ],
    };
    assert.equal(
      (
        await httpCall(`${base}/api/records/expenses`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ revision: 0, data }),
        })
      ).status,
      200,
    );
    const first = httpCall(`${base}/api/expenses/chat`, {
      method: "POST",
      headers,
      body,
    });
    await started;
    assert.equal(
      (
        await httpCall(`${base}/api/expenses/chat`, {
          method: "POST",
          headers,
          body,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await httpCall(`${base}/api/expenses/chat`, {
          method: "POST",
          headers,
          body,
        })
      ).status,
      409,
    );
    assert.equal(modelCalls, 1);
    assert.match(modelMessages[0].content, /今天是 2026-12-07/);
    assert.deepEqual(
      modelMessages.slice(1),
      data.messages
        .slice(-13)
        .map(({ role, text }) => ({ role, content: text })),
    );
    release();
    const result = await first;
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {
      kind: "clarify",
      message: "請問金額是多少？",
      provider: "hermes",
    });
  } finally {
    release();
    await app.close();
    assert.ok(
      directory.startsWith(path.join(os.tmpdir(), "habittracker-hermes-")),
    );
    fs.rmSync(directory, { recursive: true });
  }
});
test("Access verifies signature and exact owner, issuer and application audience", async () => {
  const verifier = createAccessVerifier(env, { fetchImpl });
  assert.deepEqual(await verifier.authenticate(token()), {
    userId: env.DATA_OWNER_ID,
    email: "owner@example.com",
  });
  for (const patch of [
    { email: "other@example.com" },
    { iss: "https://attacker.cloudflareaccess.com" },
    { aud: ["other-app"] },
    { exp: 1 },
    { exp: "9999999999" },
    { nbf: 9999999999 },
    { sub: "" },
  ])
    assert.equal(await verifier.authenticate(token(patch)), null);
});
test("Access rejects unsigned/forged tokens and fails closed when configuration or keys are missing", async () => {
  const verifier = createAccessVerifier(env, { fetchImpl });
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  assert.equal(
    await verifier.authenticate(token({}, {}, other.privateKey)),
    null,
  );
  assert.equal(await verifier.authenticate(token({}, { alg: "none" })), null);
  assert.equal(await verifier.authenticate("anything"), null);
  assert.equal(await createAccessVerifier({}).authenticate(token()), null);
  assert.equal(
    await createAccessVerifier(env, {
      fetchImpl: async () => {
        throw new Error("offline");
      },
    }).authenticate(token()),
    null,
  );
});
test("Access refreshes rotated public keys while caching known keys", async () => {
  let calls = 0;
  const verifier = createAccessVerifier(env, {
    fetchImpl: async () => {
      calls++;
      return Response.json({
        keys: [{ ...jwk, kid: calls === 1 ? "test-key" : "rotated" }],
      });
    },
  });
  assert.ok(await verifier.authenticate(token()));
  assert.ok(await verifier.authenticate(token()));
  assert.equal(calls, 1);
  assert.ok(await verifier.authenticate(token({}, { kid: "rotated" })));
  assert.equal(calls, 2);
});
test("Ubuntu HTTP backend ignores forged identity headers and protects data and PWA files", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "habittracker-auth-"),
  );
  const app = await start({
    apiHandler: (await import("../server/records-api.ts")).recordsApi,
    env: { ...env, DATABASE_PATH: path.join(directory, "records.sqlite") },
    port: 0,
    accessOptions: { fetchImpl },
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const request = (url, options = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        url,
        { method: options.method || "GET", headers: options.headers },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () =>
            resolve(
              new Response(Buffer.concat(chunks), { status: res.statusCode }),
            ),
          );
        },
      );
      req.on("error", reject);
      req.end(options.body);
    });
  const headers = {
    Host: "habit-tracker.jrstudio-sw.com",
    "cf-access-jwt-assertion": token(),
  };
  try {
    assert.equal((await request(`${base}/health`)).status, 200);
    assert.equal(
      (
        await request(`${base}/api/records/tasks`, {
          headers: {
            Host: headers.Host,
            "oai-authenticated-user-id": "forged",
            "cf-access-authenticated-user-email": "owner@example.com",
          },
        })
      ).status,
      401,
    );
    assert.equal(
      (await request(`${base}/`, { headers: { Host: headers.Host } })).status,
      401,
    );
    const data = { version: 1, demo: false, tasks: [] };
    const write = await request(`${base}/api/records/tasks`, {
      method: "PUT",
      headers: {
        ...headers,
        Origin: env.PUBLIC_URL,
        "Content-Type": "application/json",
        "oai-authenticated-user-id": "forged",
      },
      body: JSON.stringify({ revision: 0, data }),
    });
    assert.equal(write.status, 200);
    assert.equal(
      app.db.sqlite.prepare("SELECT user_id FROM account_records").get()
        .user_id,
      env.DATA_OWNER_ID,
    );
    assert.equal(
      (
        await request(`${base}/api/records/tasks`, {
          headers: {
            ...headers,
            "cf-access-jwt-assertion": token({ email: "other@example.com" }),
          },
        })
      ).status,
      401,
    );
    const csrf = await request(`${base}/api/records/tasks`, {
      method: "PUT",
      headers: {
        ...headers,
        Origin: "https://attacker.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ revision: 1, data }),
    });
    assert.equal(csrf.status, 403);
    assert.equal(
      (
        await request(`${base}/api/records/tasks`, {
          headers: { ...headers, Host: "wrong.test" },
        })
      ).status,
      403,
    );
  } finally {
    await app.close();
    assert.ok(
      directory.startsWith(path.join(os.tmpdir(), "habittracker-auth-")),
    );
    fs.rmSync(directory, { recursive: true });
  }
});
