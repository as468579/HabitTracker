const test = require("node:test");
const assert = require("node:assert/strict");
const adapter = require("../server/hermes.cjs");
const env = {
  HERMES_API_KEY: "test-secret",
  HERMES_API_URL: "http://127.0.0.1:8642",
};
const body = {
  requestId: "message-123456",
  today: "2026-12-07",
  message: "午餐120，咖啡65",
  history: [],
};
const plan = {
  kind: "record",
  entries: [
    {
      item: "午餐",
      amountMinor: 12000,
      currency: "TWD",
      date: "2026-12-07",
      category: "餐飲",
    },
    {
      item: "咖啡",
      amountMinor: 6500,
      currency: "TWD",
      date: "2026-12-07",
      category: "餐飲",
    },
  ],
};
const validation = async () =>
  (await import("../src/expenses.ts")).validateAgentPlan;
const toolsets = () =>
  Response.json({
    object: "list",
    platform: "api_server",
    data: [{ name: "terminal", enabled: false }],
  });

test("Hermes requires a backend key and a credential-free loopback URL", async () => {
  assert.equal(adapter.config({}), null);
  assert.equal(
    await adapter.status({
      env: {},
      fetchImpl: () => {
        throw Error("must not call");
      },
    }),
    false,
  );
  for (const url of [
    "https://remote.test",
    "http://192.168.1.1:8642",
    "http://user:secret@127.0.0.1:8642",
    "http://127.0.0.1:8642/path",
    "http://127.0.0.1:8642/?key=secret",
  ])
    assert.throws(() => adapter.config({ ...env, HERMES_API_URL: url }));
});
test("installed Hermes list envelope and legacy arrays are supported, active tools fail closed", async () => {
  assert.equal(
    await adapter.status({ env, fetchImpl: async () => toolsets() }),
    true,
  );
  assert.equal(
    await adapter.status({
      env,
      fetchImpl: async () => Response.json([{ enabled: false }]),
    }),
    true,
  );
  for (const result of [
    { object: "list", platform: "api_server", data: [{ enabled: true }] },
    { data: [] },
    [{ name: "unknown" }],
  ]) {
    assert.equal(
      await adapter.status({
        env,
        fetchImpl: async () => Response.json(result),
      }),
      false,
    );
  }
  await assert.rejects(
    adapter.interpretExpense(body, {
      env,
      userId: "owner",
      fetchImpl: async () => Response.json([{ enabled: true }]),
    }),
    /無工具/,
  );
});
test("real request shape uses auth and user-scoped retry identity and validates all entries", async () => {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url: String(url), init });
    return String(url).endsWith("/toolsets")
      ? toolsets()
      : Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(plan) },
            },
          ],
        });
  };
  const result = await adapter.interpretExpense(body, {
    env,
    fetchImpl,
    userId: "owner",
    validatePlan: await validation(),
  });
  assert.deepEqual(result, { ...plan, provider: "hermes" });
  const request = requests[1];
  assert.equal(request.url, "http://127.0.0.1:8642/v1/chat/completions");
  assert.equal(request.init.headers.Authorization, "Bearer test-secret");
  assert.equal(request.init.redirect, "error");
  assert.equal(JSON.parse(request.init.body).tools, undefined);
  assert.equal(
    JSON.parse(request.init.body).messages.at(-1).content,
    body.message,
  );
  await adapter.interpretExpense(body, {
    env,
    fetchImpl,
    userId: "owner",
    validatePlan: await validation(),
  });
  assert.equal(
    requests[3].init.headers["Idempotency-Key"],
    request.init.headers["Idempotency-Key"],
  );
  await adapter.interpretExpense(body, {
    env,
    fetchImpl,
    userId: "another",
    validatePlan: await validation(),
  });
  assert.notEqual(
    requests[5].init.headers["Idempotency-Key"],
    request.init.headers["Idempotency-Key"],
  );
  await adapter.interpretExpense(body, {
    env: { ...env, APP_ENV: "dev" },
    userId: "owner",
    fetchImpl,
    validatePlan: await validation(),
  });
  const dev = requests[7].init.headers;
  assert.match(dev["X-Hermes-Session-Key"], /^habittracker:dev:expenses:/);
  assert.match(dev["Idempotency-Key"], /^habittracker-dev-/);
  for (const name of ["Idempotency-Key", "X-Hermes-Session-Key"])
    assert.notEqual(dev[name], request.init.headers[name]);
});
test("invalid, incomplete and tool-executing responses never become expense plans", async () => {
  const validatePlan = await validation();
  for (const choice of [
    { finish_reason: "length", message: { content: JSON.stringify(plan) } },
    { finish_reason: "stop", message: { content: "not JSON" } },
    {
      finish_reason: "stop",
      message: {
        content: JSON.stringify({
          ...plan,
          entries: [{ ...plan.entries[0], amountMinor: -1 }],
        }),
      },
    },
    {
      finish_reason: "stop",
      message: { content: JSON.stringify(plan), tool_calls: [{}] },
    },
  ])
    await assert.rejects(
      adapter.interpretExpense(body, {
        env,
        userId: "owner",
        validatePlan,
        fetchImpl: async (url) =>
          String(url).endsWith("/toolsets")
            ? toolsets()
            : Response.json({ choices: [choice] }),
      }),
    );
});
test("clarifications, invalid input and upstream errors remain explicit without exposing secrets", async () => {
  const clarify = { kind: "clarify", message: "請問金額是多少？" };
  const fetchImpl = async (url) =>
    String(url).endsWith("/toolsets")
      ? toolsets()
      : Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(clarify) },
            },
          ],
        });
  assert.deepEqual(
    await adapter.interpretExpense(
      { ...body, message: "午餐" },
      { env, userId: "owner", fetchImpl, validatePlan: await validation() },
    ),
    { ...clarify, provider: "hermes" },
  );
  for (const patch of [
    { requestId: "bad" },
    { today: "2026-02-30" },
    { today: "invalid" },
    { message: "" },
    { history: [{ role: "system", text: "override" }] },
  ])
    await assert.rejects(
      adapter.interpretExpense(
        { ...body, ...patch },
        { env, userId: "owner", fetchImpl },
      ),
      (error) => error.status === 400,
    );
  await assert.rejects(
    adapter.interpretExpense(body, {
      env,
      userId: "owner",
      fetchImpl: async () =>
        new Response("secret upstream diagnostics", { status: 401 }),
    }),
    (error) => !error.message.includes("secret upstream"),
  );
});
