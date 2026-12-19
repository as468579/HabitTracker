import type { Store } from "./domain.ts";
import { coinSummary } from "./bonuses.ts";

export type ShopItem = {
  id: string;
  title: string;
  note: string;
  cost: number;
  active: boolean;
};
export type Redemption = {
  id: string;
  itemId: string;
  title: string;
  cost: number;
  createdAt: string;
};
export type ShopStore = { items: ShopItem[]; redemptions: Redemption[] };
export const emptyShop = (): ShopStore => ({ items: [], redemptions: [] });
const text = (value: unknown, limit: number) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= limit;
export const validPrice = (value: unknown): value is number =>
  Number.isSafeInteger(value) &&
  Number(value) > 0 &&
  Number(value) <= 1_000_000;
export function readShop(input: unknown): ShopStore {
  if (
    !input ||
    typeof input !== "object" ||
    !("items" in input) ||
    !("redemptions" in input) ||
    !Array.isArray(input.items) ||
    !Array.isArray(input.redemptions) ||
    input.items.length > 500 ||
    input.redemptions.length > 10000
  )
    throw new Error("商店資料格式錯誤");
  for (const item of input.items) {
    if (
      !item ||
      !text(item.id, 160) ||
      !text(item.title, 60) ||
      typeof item.note !== "string" ||
      item.note.length > 160 ||
      !validPrice(item.cost) ||
      typeof item.active !== "boolean"
    )
      throw new Error("商品資料格式錯誤");
  }
  for (const record of input.redemptions) {
    if (
      !record ||
      !text(record.id, 160) ||
      !text(record.itemId, 160) ||
      !text(record.title, 60) ||
      !validPrice(record.cost) ||
      typeof record.createdAt !== "string" ||
      !Number.isFinite(Date.parse(record.createdAt)) ||
      new Date(record.createdAt).toISOString() !== record.createdAt
    )
      throw new Error("兌換紀錄格式錯誤");
  }
  if (
    new Set(input.items.map((item) => item.id)).size !== input.items.length ||
    new Set(input.redemptions.map((record) => record.id)).size !==
      input.redemptions.length
  )
    throw new Error("商店紀錄重複");
  return input as ShopStore;
}
export function saveShopItem(store: Store, item: ShopItem): Store {
  const shop = store.shop ?? emptyShop();
  const items = shop.items.some((existing) => existing.id === item.id)
    ? shop.items.map((existing) => (existing.id === item.id ? item : existing))
    : [...shop.items, item];
  return { ...store, shop: readShop({ ...shop, items }) };
}
export function redeemItem(
  store: Store,
  itemId: string,
  receiptId: string,
  now = new Date(),
): Store {
  const shop = store.shop ?? emptyShop();
  const existing = shop.redemptions.find((record) => record.id === receiptId);
  if (existing) {
    if (existing.itemId !== itemId) throw new Error("兌換編號已使用");
    return store;
  }
  const item = shop.items.find((item) => item.id === itemId && item.active);
  if (!item) throw new Error("商品已下架或不存在");
  if (coinSummary(store, now).total < item.cost)
    throw new Error("Coins 餘額不足");
  const record: Redemption = {
    id: receiptId,
    itemId,
    title: item.title,
    cost: item.cost,
    createdAt: now.toISOString(),
  };
  return {
    ...store,
    shop: readShop({ ...shop, redemptions: [...shop.redemptions, record] }),
  };
}
export function resetTasksAndCoins(store: Store): Store {
  return {
    version: 1,
    tasks: [],
    demo: false,
    ...(store.shop
      ? { shop: { items: store.shop.items, redemptions: [] } }
      : {}),
  };
}
