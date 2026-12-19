import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { recordsApi, EMPTY_TASKS } from "../server/records-api.ts";
import {
  CloudStore,
  CloudConflict,
  httpTransport,
} from "../src/cloud-store.ts";
import { readStore, toggleTaskInStore, totalCoins } from "../src/domain.ts";
import { emptyExpenseStore } from "../src/expenses.ts";
import { saveShopItem, redeemItem } from "../src/shop.ts";

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("drizzle/0000_account_records.sql", "utf8"));
  return {
    prepare(query) {
      return {
        bind(...values) {
          return {
            async first() {
              return sql.prepare(query).get(...values) ?? null;
            },
            async run() {
              return {
                meta: {
                  changes: Number(sql.prepare(query).run(...values).changes),
                },
              };
            },
          };
        },
      };
    },
  };
}
const task = (id) => ({
  id,
  title: "閱讀",
  note: "",
  frequency: "daily",
  category: "學習",
  createdAt: "2026-11-18",
  completed: [],
});
const withTasks = (...tasks) => ({ ...EMPTY_TASKS, tasks });
function request(db, user, method = "GET", body, kind = "tasks", extra = {}) {
  return recordsApi(
    new Request(`https://habit.test/api/records/${kind}`, {
      method,
      headers: {
        ...(user ? { "oai-authenticated-user-id": user } : {}),
        Origin: "https://habit.test",
        "Content-Type": "application/json",
        ...extra,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    db,
  );
}
function transport(db, user, kind = "tasks") {
  const parse = kind === "tasks" ? readStore : JSON.parse;
  return httpTransport(kind, parse, async (url, init) =>
    recordsApi(
      new Request(`https://habit.test${url}`, {
        ...init,
        headers: {
          ...init.headers,
          Origin: "https://habit.test",
          "oai-authenticated-user-id": user,
        },
      }),
      db,
    ),
  );
}

test("duplicate expense IDs reject the whole write without advancing the revision", async () => {
  const db = database();
  const entry = {
    id: "message-123:0",
    source: "hermes",
    createdAt: "2026-12-17T01:00:00Z",
    item: "咖啡",
    amountMinor: 6500,
    currency: "TWD",
    date: "2026-12-17",
    category: "餐飲",
  };
  const save = (revision, entries) =>
    request(
      db,
      "alice",
      "PUT",
      {
        revision,
        data: { ...emptyExpenseStore(), entries },
      },
      "expenses",
    );
  assert.equal((await save(0, [entry])).status, 200);
  assert.equal(
    (await save(1, [entry, { ...entry, amountMinor: 13000 }])).status,
    400,
  );
  const stored = await (
    await request(db, "alice", "GET", null, "expenses")
  ).json();
  assert.equal(stored.revision, 1);
  assert.deepEqual(stored.data.entries, [entry]);
  assert.equal(
    (await save(1, [entry, { ...entry, id: "message-123:1" }])).status,
    200,
  );
});

test("separate Dev and Prod databases isolate task edits, coins, shop and expense chats", async () => {
  const prod = database(),
    dev = database();
  const ledger = {
    ...emptyExpenseStore(),
    messages: [{ id: "dev", role: "user", text: "coffee", createdAt: "now" }],
    entries: [
      {
        id: "dev",
        item: "coffee",
        category: "餐飲",
        source: "manual",
        amountMinor: 500,
        currency: "TWD",
        date: "2026-12-17",
        createdAt: "now",
      },
    ],
  };
  const earned = toggleTaskInStore(
    withTasks({ ...task("dev"), coins: 10 }),
    "dev",
    new Date(2026, 11, 17),
  );
  const changed = saveShopItem(earned, {
    id: "reward",
    title: "DEV",
    cost: 5,
    note: "",
    active: true,
  });
  const tasks = transport(dev, "same");
  await tasks.save({ revision: 0, data: earned });
  await tasks.save({ revision: 1, data: changed });
  await transport(dev, "same", "expenses").save({ revision: 0, data: ledger });
  assert.deepEqual((await tasks.load()).data, changed);
  assert.deepEqual((await transport(prod, "same").load()).data, EMPTY_TASKS);
  assert.deepEqual(
    (await transport(prod, "same", "expenses").load()).data,
    emptyExpenseStore(),
  );
  await tasks.save({ revision: 2, data: EMPTY_TASKS });
  assert.equal((await transport(prod, "same").load()).revision, 0);
});

test("new accounts start empty, and phone reads the computer's remote records", async () => {
  const db = database();
  const computer = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const phone = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await computer.refresh();
  assert.deepEqual(computer.getSnapshot().data, EMPTY_TASKS);
  assert.equal(await computer.save(withTasks(task("reading"))), true);
  await phone.refresh();
  assert.equal(phone.getSnapshot().data.tasks[0].id, "reading");
  const completed = {
    ...phone.getSnapshot().data.tasks[0],
    completed: ["daily:2026-11-18"],
  };
  await phone.save(withTasks(completed));
  await computer.refresh();
  assert.deepEqual(
    computer.getSnapshot().data.tasks[0].completed,
    completed.completed,
  );
});

test("one-off completion, reward and execution date persist across remote devices", async () => {
  const db = database();
  const desktop = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const phone = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await desktop.refresh();
  const state = toggleTaskInStore(
    withTasks({ ...task("one-off"), frequency: "once", coins: 50 }),
    "one-off",
    new Date(2026, 10, 19, 12),
  );
  assert.equal(await desktop.save(state), true);
  await phone.refresh();
  assert.deepEqual(phone.getSnapshot().data.tasks[0].completed, ["once"]);
  assert.deepEqual(phone.getSnapshot().data.tasks[0].completionDates, {
    once: "2026-11-19",
  });
  assert.equal(
    totalCoins(phone.getSnapshot().data, new Date(2027, 0, 1, 12)),
    50,
  );
  await phone.save(
    toggleTaskInStore(
      phone.getSnapshot().data,
      "one-off",
      new Date(2027, 0, 1, 12),
    ),
  );
  await desktop.refresh();
  assert.equal(totalCoins(desktop.getSnapshot().data), 0);
});

test("simultaneous shop redemptions cannot spend the same remote balance twice", async () => {
  const db = database();
  const desktop = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const phone = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await desktop.refresh();
  const now = new Date(2026, 10, 19, 12);
  const funded = toggleTaskInStore(
    withTasks({ ...task("fund"), frequency: "once", coins: 100 }),
    "fund",
    now,
  );
  await desktop.save(
    saveShopItem(funded, {
      id: "item",
      title: "自訂商品",
      note: "",
      cost: 80,
      active: true,
    }),
  );
  await phone.refresh();
  const first = redeemItem(desktop.getSnapshot().data, "item", "first", now);
  const second = redeemItem(phone.getSnapshot().data, "item", "second", now);
  assert.equal(await desktop.save(first), true);
  assert.equal(await phone.save(second), false);
  assert.equal(phone.getSnapshot().data.shop.redemptions.length, 1);
  assert.equal(totalCoins(phone.getSnapshot().data, now), 20);
  assert.throws(
    () => redeemItem(phone.getSnapshot().data, "item", "third", now),
    /餘額不足/,
  );
  const invalid = {
    ...first,
    shop: {
      ...first.shop,
      redemptions: [{ ...first.shop.redemptions[0], cost: -80 }],
    },
  };
  assert.equal(
    (await request(db, "alice", "PUT", { revision: 2, data: invalid })).status,
    400,
  );
});

test("database identity isolation and independent task/expense records", async () => {
  const db = database();
  await request(db, "alice", "PUT", {
    revision: 0,
    data: withTasks(task("private")),
  });
  assert.deepEqual((await (await request(db, "bob")).json()).data, EMPTY_TASKS);
  assert.deepEqual(
    (await (await request(db, "alice", "GET", null, "expenses")).json()).data,
    emptyExpenseStore(),
  );
  assert.equal((await request(db, null)).status, 401);
  assert.equal((await request(undefined, "alice")).status, 503);
});

test("coins and completions sync atomically and stale devices cannot double-award", async () => {
  const db = database();
  const desktop = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const phone = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await desktop.refresh();
  await desktop.save(withTasks({ ...task("read"), coins: 35 }));
  await phone.refresh();
  const day = new Date(2026, 10, 18, 12);
  const completed = toggleTaskInStore(desktop.getSnapshot().data, "read", day);
  assert.equal(await desktop.save(completed), true);
  assert.equal(
    await phone.save(toggleTaskInStore(phone.getSnapshot().data, "read", day)),
    false,
  );
  assert.equal(totalCoins(phone.getSnapshot().data), 35);
  assert.equal(phone.getSnapshot().data.tasks[0].completed.length, 1);
  await phone.save(toggleTaskInStore(phone.getSnapshot().data, "read", day));
  await desktop.refresh();
  assert.equal(totalCoins(desktop.getSnapshot().data), 0);
  assert.deepEqual(desktop.getSnapshot().data.tasks[0].completed, []);
});

test("closed-period bonuses match across devices and undo revises the same cloud ledger", async () => {
  const db = database();
  const desktop = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const phone = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await desktop.refresh();
  let state = withTasks({
    ...task("read"),
    coins: 10,
    createdAt: "2026-10-01",
  });
  for (let day = 1; day <= 25; day++) {
    state = toggleTaskInStore(state, "read", new Date(2026, 9, day, 12));
  }
  await desktop.save(state);
  await phone.refresh();
  const settlement = new Date(2026, 10, 1, 12);
  assert.equal(totalCoins(desktop.getSnapshot().data, settlement), 500);
  assert.equal(totalCoins(phone.getSnapshot().data, settlement), 500);
  // Re-reading a closed cycle must not mint a second award or require a write.
  await phone.refresh();
  assert.equal(totalCoins(phone.getSnapshot().data, settlement), 500);
  assert.equal(phone.getSnapshot().revision, 1);
  await phone.save(
    toggleTaskInStore(
      phone.getSnapshot().data,
      "read",
      new Date(2026, 9, 25, 12),
    ),
  );
  await desktop.refresh();
  assert.equal(totalCoins(desktop.getSnapshot().data, settlement), 240);
  assert.deepEqual(
    desktop.getSnapshot().data.coinBonusBases,
    state.coinBonusBases,
  );
});

test("exact execution dates sync across devices while weekly recurrence stays anchored to Monday", async () => {
  const db = database();
  const desktop = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const phone = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await desktop.refresh();
  const state = toggleTaskInStore(
    withTasks({ ...task("read"), frequency: "weekly", coins: 10 }),
    "read",
    new Date(2027, 0, 1, 12),
  );
  assert.equal(await desktop.save(state), true);
  await phone.refresh();
  assert.deepEqual(phone.getSnapshot().data.tasks[0].completionDates, {
    "weekly:2026-12-28": "2027-01-01",
  });
  assert.deepEqual(phone.getSnapshot().data.tasks[0].completed, [
    "weekly:2026-12-28",
  ]);
  const invalid = {
    ...state,
    tasks: [
      {
        ...state.tasks[0],
        completionDates: { "weekly:2026-12-28": "2027-01-05" },
      },
    ],
  };
  assert.equal(
    (await request(db, "alice", "PUT", { revision: 1, data: invalid })).status,
    400,
  );
  await phone.save(
    toggleTaskInStore(
      phone.getSnapshot().data,
      "read",
      new Date(2027, 0, 2, 12),
    ),
  );
  await desktop.refresh();
  assert.deepEqual(desktop.getSnapshot().data.tasks[0].completionDates, {});
});

test("stale device cannot overwrite newer edits or clear newer tasks", async () => {
  const db = database();
  const first = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  const stale = new CloudStore(transport(db, "alice"), EMPTY_TASKS);
  await Promise.all([first.refresh(), stale.refresh()]);
  assert.equal(await first.save(withTasks(task("newer"))), true);
  assert.equal(await stale.save(EMPTY_TASKS), false);
  assert.match(stale.getSnapshot().error, /其他裝置/);
  assert.equal(stale.getSnapshot().data.tasks[0].id, "newer");
  assert.equal((await (await request(db, "alice")).json()).revision, 1);
  // A form opened at revision zero must conflict even after background refresh.
  assert.equal(await stale.save(withTasks(task("stale-form")), 0), false);
});

test("simultaneous initial writes use atomic SQL compare-and-swap", async () => {
  const db = database();
  const responses = await Promise.all([
    request(db, "alice", "PUT", { revision: 0, data: withTasks(task("A")) }),
    request(db, "alice", "PUT", { revision: 0, data: withTasks(task("B")) }),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await (await request(db, "alice")).json()).data.tasks.length,
    1,
  );
});

test("API rejects CSRF, unsupported methods, invalid revisions, duplicate IDs and demo data", async () => {
  const db = database();
  const valid = { revision: 0, data: withTasks(task("one")) };
  assert.equal(
    (
      await request(db, "alice", "PUT", valid, "tasks", {
        Origin: "https://evil.test",
      })
    ).status,
    403,
  );
  assert.equal((await request(db, "alice", "DELETE")).status, 405);
  assert.equal(
    (
      await request(db, "alice", "PUT", valid, "tasks", {
        "Content-Type": "text/plain",
      })
    ).status,
    415,
  );
  for (const invalid of [
    { revision: -1, data: EMPTY_TASKS },
    { revision: "0", data: EMPTY_TASKS },
    { revision: 0, data: { ...EMPTY_TASKS, demo: true } },
    { revision: 0, data: withTasks(task("same"), task("same")) },
    { revision: 0, data: withTasks({ ...task("bad"), title: "" }) },
  ])
    assert.equal((await request(db, "alice", "PUT", invalid)).status, 400);
  assert.deepEqual(
    (await (await request(db, "alice")).json()).data,
    EMPTY_TASKS,
  );
});

test("reset clears task records remotely without modifying the expense document", async () => {
  const db = database();
  await request(db, "alice", "PUT", {
    revision: 0,
    data: withTasks(task("old")),
  });
  await request(
    db,
    "alice",
    "PUT",
    { revision: 0, data: emptyExpenseStore() },
    "expenses",
  );
  assert.equal(
    (await request(db, "alice", "PUT", { revision: 1, data: EMPTY_TASKS }))
      .status,
    200,
  );
  assert.deepEqual((await (await request(db, "alice")).json()).data.tasks, []);
  assert.equal(
    (await (await request(db, "alice", "GET", null, "expenses")).json())
      .revision,
    1,
  );
});

test("failed writes never display unsaved data as committed; reconnect restores operation", async () => {
  let failed = true;
  const controller = new CloudStore(
    {
      load: async () => ({ revision: 0, data: EMPTY_TASKS }),
      save: async (s) => {
        if (failed) throw new Error("offline");
        return { ...s, revision: s.revision + 1 };
      },
    },
    EMPTY_TASKS,
  );
  await controller.refresh();
  assert.equal(await controller.save(withTasks(task("not-saved"))), false);
  assert.deepEqual(controller.getSnapshot().data, EMPTY_TASKS);
  assert.equal(controller.getSnapshot().blocked, true);
  failed = false;
  await controller.refresh();
  assert.equal(await controller.save(withTasks(task("saved"))), true);
});

test("late background reads cannot replace a successful newer write", async () => {
  let resolveRead;
  let calls = 0;
  const controller = new CloudStore(
    {
      load: async () =>
        ++calls === 1
          ? { revision: 0, data: EMPTY_TASKS }
          : new Promise((resolve) => {
              resolveRead = resolve;
            }),
      save: async (s) => ({ ...s, revision: 1 }),
    },
    EMPTY_TASKS,
  );
  await controller.refresh();
  const staleRead = controller.refresh();
  await controller.save(withTasks(task("saved")));
  resolveRead({ revision: 0, data: EMPTY_TASKS });
  await staleRead;
  assert.equal(controller.getSnapshot().data.tasks[0].id, "saved");
});

test("unauthorized or malformed server responses cannot masquerade as a synchronized store", async () => {
  const unauth = httpTransport(
    "tasks",
    readStore,
    async () => new Response("login", { status: 401 }),
  );
  await assert.rejects(unauth.load(), /登入/);
  const bad = httpTransport("tasks", readStore, async () =>
    Response.json({ revision: "bad", data: EMPTY_TASKS }),
  );
  await assert.rejects(bad.load(), /格式/);
  const conflict = httpTransport("tasks", readStore, async () =>
    Response.json({ revision: 2, data: EMPTY_TASKS }, { status: 409 }),
  );
  await assert.rejects(
    conflict.save({ revision: 0, data: EMPTY_TASKS }),
    CloudConflict,
  );
});
