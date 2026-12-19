import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useAppearance } from "./Appearance";
import { coinSummary } from "./bonuses";
import type { Store } from "./domain";
import {
  emptyShop,
  redeemItem,
  saveShopItem,
  validPrice,
  type ShopItem,
} from "./shop";

const newId = (kind: string) =>
  `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
function Action({
  title,
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  title: string;
  label?: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  const { ui } = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        secondary ? ui.secondaryButton : ui.button,
        { minHeight: 44 },
        (disabled || pressed) && { opacity: 0.5 },
      ]}
    >
      <Text style={secondary ? ui.link : ui.buttonText}>{title}</Text>
    </Pressable>
  );
}
export default function ShopPage({
  store,
  revision,
  today,
  disabled,
  onSave,
}: {
  store: Store;
  revision: number;
  today: Date;
  disabled: boolean;
  onSave: (store: Store, revision: number) => Promise<boolean>;
}) {
  const { ui, theme } = useAppearance();
  const shop = store.shop ?? emptyShop();
  const balance = coinSummary(store, today);
  const [editor, setEditor] = useState<{
    item: ShopItem | null;
    revision: number;
  } | null>(null);
  const [selected, setSelected] = useState<{
    item: ShopItem;
    revision: number;
    receiptId: string;
  } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [historyCount, setHistoryCount] = useState(20);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const items = shop.items.filter((item) => showArchived || item.active);
  const perform = async (change: () => Store, expectedRevision: number) => {
    if (disabled) return false;
    setError("");
    setNotice("");
    try {
      const saved = await onSave(change(), expectedRevision);
      if (!saved) setError("未完成儲存。若資料已變更，請關閉視窗後重新操作。");
      return saved;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "無法完成操作");
      return false;
    }
  };
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    flexWrap: "wrap" as const,
    gap: theme.spacing.sm,
  };
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <View style={[ui.card, { gap: theme.spacing.sm }]}>
        <View style={row}>
          <Text style={ui.sectionTitle}>可用 Coins</Text>
          <Text style={[ui.metricNumber, { color: theme.colors.green }]}>
            {balance.total.toLocaleString()}
          </Text>
        </View>
        <Text style={ui.caption}>
          累計獲得 {balance.earned.toLocaleString()} · 已兌換{" "}
          {balance.spent.toLocaleString()}
        </Text>
      </View>
      <View style={row}>
        <Action
          title="新增商品"
          disabled={disabled}
          onPress={() => {
            setError("");
            setEditor({ item: null, revision });
          }}
        />
        {shop.items.some((item) => !item.active) && (
          <Action
            title={showArchived ? "隱藏已下架" : "顯示已下架"}
            secondary
            onPress={() => setShowArchived(!showArchived)}
          />
        )}
      </View>
      {notice ? (
        <Text accessibilityRole="status" style={ui.link}>
          {notice}
        </Text>
      ) : null}
      {error ? (
        <Text
          accessibilityRole="alert"
          style={[ui.body, { color: theme.colors.danger }]}
        >
          {error}
        </Text>
      ) : null}
      {!items.length && (
        <View
          style={[ui.card, { alignItems: "center", gap: theme.spacing.md }]}
        >
          <Feather name="shopping-bag" size={30} color={theme.colors.muted} />
          <Text style={ui.sectionTitle}>
            {shop.items.length ? "尚無上架商品" : "尚無商品"}
          </Text>
        </View>
      )}
      {items.map((item) => (
        <View key={item.id} style={[ui.card, { gap: theme.spacing.md }]}>
          <View style={row}>
            <Text style={[ui.sectionTitle, { flexShrink: 1 }]}>
              {item.title}
            </Text>
            <Text style={ui.link}>{item.cost.toLocaleString()} coins</Text>
          </View>
          {item.note ? <Text style={ui.body}>{item.note}</Text> : null}
          {!item.active && <Text style={ui.caption}>已下架</Text>}
          <View style={row}>
            {item.active && (
              <Action
                title={balance.total < item.cost ? "Coins 不足" : "兌換"}
                disabled={disabled || balance.total < item.cost}
                onPress={() => {
                  setError("");
                  setSelected({
                    item: { ...item },
                    revision,
                    receiptId: newId("redemption"),
                  });
                }}
              />
            )}
            <Action
              title="編輯"
              label={`編輯 ${item.title}`}
              secondary
              disabled={disabled}
              onPress={() => {
                setError("");
                setEditor({ item, revision });
              }}
            />
            <Action
              title={item.active ? "下架" : "上架"}
              secondary
              disabled={disabled}
              onPress={() => {
                void perform(
                  () => saveShopItem(store, { ...item, active: !item.active }),
                  revision,
                );
              }}
            />
          </View>
        </View>
      ))}
      <View style={[ui.card, { gap: theme.spacing.md }]}>
        <Text style={ui.sectionTitle}>兌換紀錄</Text>
        {!shop.redemptions.length && (
          <Text style={ui.caption}>尚無兌換紀錄</Text>
        )}
        {shop.redemptions
          .slice()
          .reverse()
          .slice(0, historyCount)
          .map((record) => (
            <View
              key={record.id}
              style={{
                borderTopWidth: 1,
                borderColor: theme.colors.line,
                paddingTop: theme.spacing.md,
                gap: theme.spacing.xs,
              }}
            >
              <View style={row}>
                <Text style={ui.label}>{record.title}</Text>
                <Text style={ui.label}>
                  −{record.cost.toLocaleString()} coins
                </Text>
              </View>
              <Text style={ui.caption}>
                {new Date(record.createdAt).toLocaleString("zh-TW")}
              </Text>
            </View>
          ))}
        {shop.redemptions.length > historyCount && (
          <Action
            title="顯示更多紀錄"
            secondary
            onPress={() => setHistoryCount(historyCount + 20)}
          />
        )}
      </View>
      {editor && (
        <ProductEditor
          key={editor.item?.id ?? "new"}
          item={editor.item}
          disabled={disabled}
          saveError={error}
          onClose={() => setEditor(null)}
          onSave={async (item) => {
            if (
              await perform(() => saveShopItem(store, item), editor.revision)
            ) {
              setEditor(null);
              setNotice("商品已儲存");
            }
          }}
        />
      )}
      <Modal
        transparent
        visible={!!selected}
        animationType="fade"
        onRequestClose={() => setSelected(null)}
      >
        <View style={ui.overlay}>
          <View style={[ui.dialog, { gap: theme.spacing.lg }]}>
            <Text style={ui.sectionTitle}>確認兌換</Text>
            <Text style={ui.label}>{selected?.item.title}</Text>
            <Text style={ui.body}>
              扣除 {selected?.item.cost.toLocaleString()} coins，兌換後剩餘{" "}
              {(balance.total - (selected?.item.cost ?? 0)).toLocaleString()}{" "}
              coins。
            </Text>
            {error ? (
              <Text style={[ui.caption, { color: theme.colors.danger }]}>
                {error}
              </Text>
            ) : null}
            <View style={row}>
              <Action
                title="取消"
                secondary
                onPress={() => setSelected(null)}
              />
              <Action
                title="確認兌換"
                disabled={
                  disabled || !selected || balance.total < selected.item.cost
                }
                onPress={() => {
                  if (!selected) return;
                  void perform(
                    () =>
                      redeemItem(store, selected.item.id, selected.receiptId),
                    selected.revision,
                  ).then((saved) => {
                    if (saved) {
                      setSelected(null);
                      setNotice("兌換成功");
                    }
                  });
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
function ProductEditor({
  item,
  disabled,
  saveError,
  onClose,
  onSave,
}: {
  item: ShopItem | null;
  disabled: boolean;
  saveError: string;
  onClose: () => void;
  onSave: (item: ShopItem) => Promise<void>;
}) {
  const { ui, theme } = useAppearance();
  const [id] = useState(() => item?.id ?? newId("item"));
  const [title, setTitle] = useState(item?.title ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const [cost, setCost] = useState(item ? String(item.cost) : "");
  const [error, setError] = useState("");
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={ui.overlay}
      >
        <View style={[ui.dialog, { padding: 0 }]}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: theme.spacing.xl,
              gap: theme.spacing.md,
            }}
          >
            <Text style={ui.sectionTitle}>
              {item ? "編輯商品" : "新增商品"}
            </Text>
            <Text style={ui.label}>商品名稱</Text>
            <TextInput
              accessibilityLabel="商品名稱"
              value={title}
              onChangeText={setTitle}
              maxLength={60}
              style={ui.input}
            />
            <Text style={ui.label}>兌換所需 Coins</Text>
            <TextInput
              accessibilityLabel="兌換所需 Coins"
              value={cost}
              onChangeText={setCost}
              keyboardType="number-pad"
              maxLength={7}
              style={ui.input}
            />
            <Text style={ui.caption}>1–1,000,000 的整數</Text>
            <Text style={ui.label}>備註（選填）</Text>
            <TextInput
              accessibilityLabel="商品備註"
              value={note}
              onChangeText={setNote}
              maxLength={160}
              multiline
              style={[ui.input, { minHeight: 80, textAlignVertical: "top" }]}
            />
            {error || saveError ? (
              <Text style={[ui.caption, { color: theme.colors.danger }]}>
                {error || saveError}
              </Text>
            ) : null}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "space-between",
                gap: theme.spacing.sm,
              }}
            >
              <Action title="取消" secondary onPress={onClose} />
              <Action
                title="儲存商品"
                disabled={disabled}
                onPress={() => {
                  if (!title.trim()) {
                    setError("請輸入商品名稱");
                    return;
                  }
                  if (!/^\d+$/.test(cost.trim()) || !validPrice(Number(cost))) {
                    setError("Coins 請輸入 1–1,000,000 的整數");
                    return;
                  }
                  setError("");
                  void onSave({
                    id,
                    title: title.trim(),
                    note: note.trim(),
                    cost: Number(cost),
                    active: item?.active ?? true,
                  });
                }}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
