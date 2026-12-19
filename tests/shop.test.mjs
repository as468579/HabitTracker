import test from "node:test";
import assert from "node:assert/strict";
import { readStore, totalCoins, toggleTaskInStore } from "../src/domain.ts";
import { coinSummary } from "../src/bonuses.ts";
import {
  emptyShop,
  readShop,
  redeemItem,
  saveShopItem,
  resetTasksAndCoins,
} from "../src/shop.ts";

const now = new Date(2026, 10, 19, 12);
const item = {
  id: "reward",
  title: "自訂商品",
  note: "",
  cost: 30,
  active: true,
};
function funded() {
  return toggleTaskInStore(
    {
      version: 1,
      demo: false,
      tasks: [
        {
          id: "task",
          title: "任務",
          note: "",
          category: "生活",
          frequency: "once",
          createdAt: "2026-11-01",
          completed: [],
          coins: 100,
        },
      ],
    },
    "task",
    now,
  );
}

test("new stores have no sample items or receipts; old data roundtrips unchanged", () => {
  assert.deepEqual(emptyShop(), { items: [], redemptions: [] });
  const legacy = funded();
  assert.equal(legacy.shop, undefined);
  assert.deepEqual(readStore(JSON.stringify(legacy)), legacy);
});

test("redeeming deducts coins once and snapshots the item price/title", () => {
  const state = saveShopItem(funded(), item);
  const spent = redeemItem(state, item.id, "receipt", now);
  assert.equal(totalCoins(spent, now), 70);
  assert.equal(coinSummary(spent, now).earned, 100);
  assert.equal(coinSummary(spent, now).spent, 30);
  assert.equal(spent.shop.redemptions.length, 1);
  assert.equal(redeemItem(spent, item.id, "receipt", now), spent);
  const changed = saveShopItem(spent, {
    ...item,
    title: "改名",
    cost: 80,
    active: false,
  });
  assert.equal(changed.shop.redemptions[0].title, "自訂商品");
  assert.equal(changed.shop.redemptions[0].cost, 30);
  assert.equal(totalCoins(changed, now), 70);
  assert.deepEqual(readStore(JSON.stringify(changed)), changed);
});

test("insufficient coins, unavailable items and reused receipt IDs never spend coins", () => {
  const state = saveShopItem(funded(), { ...item, cost: 80 });
  const spent = redeemItem(state, item.id, "receipt", now);
  assert.throws(() => redeemItem(spent, item.id, "another", now), /餘額不足/);
  assert.throws(() => redeemItem(spent, "missing", "another", now), /不存在/);
  assert.throws(() => redeemItem(spent, "missing", "receipt", now), /已使用/);
  assert.throws(
    () =>
      redeemItem(
        saveShopItem(state, { ...item, active: false }),
        item.id,
        "new",
        now,
      ),
    /下架/,
  );
  assert.equal(totalCoins(spent, now), 20);
  assert.equal(state.shop.redemptions.length, 0);
});

test("undoing earned coins preserves redemption history and blocks further spending", () => {
  const spent = redeemItem(
    saveShopItem(funded(), item),
    item.id,
    "receipt",
    now,
  );
  const reversed = toggleTaskInStore(spent, "task", now);
  assert.equal(totalCoins(reversed, now), -30);
  assert.equal(reversed.shop.redemptions.length, 1);
  assert.throws(() => redeemItem(reversed, item.id, "new", now), /餘額不足/);
});

test("reset explicitly clears task/coin/redemption data while preserving the catalog", () => {
  const spent = redeemItem(
    saveShopItem(funded(), item),
    item.id,
    "receipt",
    now,
  );
  const reset = resetTasksAndCoins(spent);
  assert.deepEqual(reset.tasks, []);
  assert.deepEqual(reset.shop.items, [item]);
  assert.deepEqual(reset.shop.redemptions, []);
  assert.equal(totalCoins(reset, now), 0);
});

test("invalid prices, malformed receipts and duplicate identifiers are rejected", () => {
  for (const cost of [0, -1, 1.5, 1_000_001, "30", null]) {
    assert.throws(() =>
      readShop({ items: [{ ...item, cost }], redemptions: [] }),
    );
  }
  const valid = redeemItem(
    saveShopItem(funded(), item),
    item.id,
    "receipt",
    now,
  ).shop;
  assert.throws(() => readShop({ ...valid, items: [item, item] }));
  assert.throws(() =>
    readShop({
      ...valid,
      redemptions: [...valid.redemptions, ...valid.redemptions],
    }),
  );
  assert.throws(() =>
    readShop({
      ...valid,
      redemptions: [{ ...valid.redemptions[0], createdAt: "bad" }],
    }),
  );
  assert.throws(() =>
    readStore(
      JSON.stringify({ ...funded(), shop: { items: [], redemptions: [{}] } }),
    ),
  );
});
