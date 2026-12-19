import test from "node:test";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import {
  applyAgentPlan,
  emptyExpenseStore,
  parseAmount,
  readExpenseStore,
  validateAgentPlan,
  validateExpense,
  validExpenseDate,
} from "../src/expenses.ts";
import openclaw from "../server/openclaw.cjs";
import expenseApi from "../server/expense-api.cjs";
import { Readable } from "node:stream";
import {
  expenseChatRequest,
  pendingExpenseMessage,
} from "../src/expense-chat-request.ts";

test("expense retries keep the send date after reload, including legacy messages", () => {
  const sentAt = new Date(2026, 11, 31, 23, 58);
  const msg = pendingExpenseMessage("pending-123", "昨天午餐120", sentAt);
  assert.equal(msg.localDate, "2026-12-31");
  const retryDate = (message) => {
    const store = readExpenseStore(
      JSON.stringify({
        ...emptyExpenseStore(),
        messages: [{ ...message, state: "failed" }],
      }),
    );
    return JSON.parse(expenseChatRequest(store.messages, 0)).today;
  };
  assert.equal(retryDate(msg), "2026-12-31");
  assert.equal(retryDate({ ...msg, localDate: undefined }), "2026-12-31");
  // A different device's timezone must not change the captured calendar day.
  assert.equal(
    retryDate({ ...msg, createdAt: "2027-01-01T04:58:00Z" }),
    "2026-12-31",
  );
  assert.throws(() => retryDate({ ...msg, localDate: "2026-02-30" }));
});

test("long Chinese history stays off the Hermes wire and fits local preview requests", () => {
  const history = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    role: i % 2 ? "assistant" : "user",
    text: i % 2 ? "花了多少？" : "茶".repeat(1900),
    createdAt: "2026-12-17T03:00:00Z",
  }));
  const last = pendingExpenseMessage("latest-123", "120元");
  const messages = [...history, last];
  assert.ok(Buffer.byteLength(JSON.stringify(history)) > 32000);
  const hermes = expenseChatRequest(messages, history.length);
  assert.deepEqual(JSON.parse(hermes), {
    requestId: last.requestId,
    today: last.localDate,
    message: "120元",
  });
  const preview = expenseChatRequest(messages, history.length, true);
  assert.ok(Buffer.byteLength(preview) <= 32000);
  const kept = JSON.parse(preview).history;
  assert.ok(kept.length > 0 && kept.length < history.length);
  assert.deepEqual(
    kept,
    history.slice(-kept.length).map(({ role, text }) => ({ role, text })),
  );
});

test("local expense API rejects foreign origins, host rebinding and malformed requests", async () => {
  const handle = expenseApi.createExpenseApi({});
  const invoke = async (request) => {
    let status, data, headers;
    const res = {
      writeHead(code, values) {
        status = code;
        headers = values;
      },
      end(value) {
        data = JSON.parse(value);
      },
    };
    assert.equal(await handle(request, res), true);
    return { status, data, headers };
  };
  assert.equal(
    (
      await invoke({
        url: "/api/expenses/status",
        method: "GET",
        headers: { host: "evil.test" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await invoke({
        url: "/api/expenses/status",
        method: "GET",
        headers: { host: "localhost:8083", origin: "https://evil.test" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await invoke({
        url: "/api/expenses/chat",
        method: "POST",
        headers: { host: "localhost:8083" },
      })
    ).status,
    415,
  );
  const localStatus = await invoke({
    url: "/api/expenses/status",
    method: "GET",
    headers: { host: "localhost:8083" },
  });
  assert.deepEqual(localStatus.data, {
    configured: false,
    provider: "hermes",
    inlineHistory: true,
  });
  const req = Object.assign(
    Readable.from([
      new TextEncoder().encode(JSON.stringify({ requestId: "bad" })),
    ]),
    {
      url: "/api/expenses/chat",
      method: "POST",
      headers: { host: "localhost:8083", "content-type": "application/json" },
    },
  );
  const result = await invoke(req);
  assert.equal(result.status, 400);
  assert.equal(result.headers["Cache-Control"], "no-store");
});
const draft = {
  item: "午餐",
  amountMinor: 12000,
  currency: "TWD",
  date: "2026-11-08",
  category: "餐飲",
};
const waiting = () => ({
  ...emptyExpenseStore(),
  messages: [
    {
      id: "request-123",
      requestId: "request-123",
      role: "user",
      text: "午餐120",
      createdAt: "2026-11-08T08:00:00Z",
      state: "waiting",
    },
  ],
});
test("Hermes plans preserve provider attribution and remain idempotent after reload", () => {
  const original = waiting();
  const requestId = original.messages[0].requestId;
  const recorded = applyAgentPlan(
    original,
    requestId,
    { kind: "record", entries: [draft], provider: "hermes" },
    "2026-12-07T00:00:00.000Z",
  );
  assert.equal(recorded.entries[0].source, "hermes");
  const restored = readExpenseStore(JSON.stringify(recorded));
  assert.deepEqual(restored, recorded);
  assert.equal(
    applyAgentPlan(
      restored,
      requestId,
      { kind: "record", entries: [draft], provider: "hermes" },
      "2026-12-07T01:00:00.000Z",
    ),
    restored,
  );
});

test("currency amounts use integer minor units with strict decimal parsing", () => {
  assert.equal(parseAmount("65.5"), 6550);
  assert.equal(parseAmount("1,234.56"), 123456);
  for (const bad of ["0", "-3", "1,23", "10.001", "abc", "Infinity"])
    assert.throws(() => parseAmount(bad));
  assert.equal(validExpenseDate("2024-02-29"), true);
  assert.equal(validExpenseDate("2026-02-30"), false);
});
test("a validated multi-expense agent plan commits once, including retries", () => {
  const original = waiting();
  const result = applyAgentPlan(
    original,
    "request-123",
    {
      kind: "record",
      entries: [draft, { ...draft, item: "咖啡", amountMinor: 6550 }],
    },
    "2026-11-08T08:01:00Z",
  );
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].source, "openclaw");
  assert.equal(
    result.entries.reduce((sum, e) => sum + e.amountMinor, 0),
    18550,
  );
  assert.equal(result.messages[0].state, "recorded");
  assert.equal(
    applyAgentPlan(
      result,
      "request-123",
      { kind: "record", entries: [draft] },
      "later",
    ),
    result,
  );
  assert.equal(original.entries.length, 0);
  assert.deepEqual(readExpenseStore(JSON.stringify(result)), result);
});
test("ambiguous messages create a clarification without recording; invalid batches are atomic", () => {
  const store = waiting();
  const result = applyAgentPlan(
    store,
    "request-123",
    { kind: "clarify", message: "午餐花了多少元？" },
    "now",
  );
  assert.equal(result.entries.length, 0);
  assert.equal(result.messages[0].state, "clarification");
  assert.throws(() =>
    applyAgentPlan(
      store,
      "request-123",
      { kind: "record", entries: [draft, { ...draft, amountMinor: NaN }] },
      "now",
    ),
  );
  assert.equal(store.messages.length, 1);
  assert.equal(store.entries.length, 0);
  assert.throws(() => validateExpense({ ...draft, date: "2026-02-30" }));
  assert.throws(() => validateAgentPlan({ kind: "record", entries: [] }));
});
test("OpenClaw remains unconfigured with blank values and disallows remote plaintext", async () => {
  assert.equal(openclaw.config({}), null);
  await assert.rejects(
    openclaw.interpretExpense(
      {},
      { env: {}, fetchImpl: () => assert.fail("must not call Gateway") },
    ),
    /尚未設定/,
  );
  assert.throws(
    () =>
      openclaw.config({
        OPENCLAW_GATEWAY_URL: "http://remote.test",
        OPENCLAW_GATEWAY_TOKEN: "test-token",
        OPENCLAW_AGENT_ID: "expense",
      }),
    /HTTPS/,
  );
});
test("real adapter targets OpenClaw Responses with function tools and validates output", async () => {
  const env = {
    OPENCLAW_GATEWAY_URL: "http://127.0.0.1:18789",
    OPENCLAW_GATEWAY_TOKEN: "unit-test-token",
    OPENCLAW_AGENT_ID: "expense",
  };
  let request;
  const result = await openclaw.interpretExpense(
    { message: "午餐120", today: "2026-11-08", history: [] },
    {
      env,
      fetchImpl: async (url, options) => {
        request = { url, options, body: JSON.parse(options.body) };
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              status: "completed",
              output: [
                {
                  type: "function_call",
                  name: "record_expenses",
                  arguments: JSON.stringify({ entries: [draft] }),
                },
              ],
            }),
        };
      },
    },
  );
  assert.equal(request.url.pathname, "/v1/responses");
  assert.equal(request.body.model, "openclaw/expense");
  assert.equal(request.body.tool_choice, "required");
  assert.equal(request.options.redirect, "error");
  assert.deepEqual(result, { kind: "record", entries: [draft] });
  assert.throws(() =>
    openclaw.readPlan({
      status: "completed",
      output: [{ type: "message", content: "已記錄" }],
    }),
  );
  assert.throws(() =>
    openclaw.readPlan({
      status: "completed",
      output: [
        {
          type: "function_call",
          name: "record_expenses",
          arguments: JSON.stringify({
            entries: [{ ...draft, amountMinor: -1 }],
          }),
        },
      ],
    }),
  );
});
