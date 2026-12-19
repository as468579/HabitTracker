import React, { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useAppearance } from "./Appearance";
import {
  bonusCycleKey,
  bonusRules,
  coinSummary,
  emptyBonusCycle,
} from "./bonuses";
import { periodStart, type Frequency, type Store } from "./domain";

export default function CoinsPanel({
  store,
  today,
  anchor,
  frequency,
}: {
  store: Store;
  today: Date;
  anchor: Date;
  frequency: Frequency;
}) {
  const { theme, ui } = useAppearance();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(() => coinSummary(store, today), [store, today]);
  const cycleDate = periodStart(anchor, frequency);
  const cycles = new Map(report.cycles.map((cycle) => [cycle.key, cycle]));
  const tasks = store.tasks.filter((task) => task.frequency === frequency);
  const rule = frequency === "once" ? null : bonusRules[frequency];
  const label =
    frequency === "monthly"
      ? `${cycleDate.getFullYear()} 年`
      : `${cycleDate.getFullYear()} 年 ${cycleDate.getMonth() + 1} 月`;
  return (
    <View
      style={[
        ui.card,
        { marginBottom: theme.spacing.md, gap: theme.spacing.sm },
      ]}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: theme.spacing.sm,
        }}
      >
        <Text style={ui.sectionTitle}>可用 Coins</Text>
        <Text style={[ui.sectionTitle, { color: theme.colors.green }]}>
          {report.total.toLocaleString()} coins
        </Text>
      </View>
      <Text style={ui.caption}>
        基本 {report.basic.toLocaleString()} · 已結算加成{" "}
        {report.bonus.toLocaleString()}
        {report.spent > 0 ? ` · 已兌換 ${report.spent.toLocaleString()}` : ""}
      </Text>
      {frequency === "once" ? (
        <Text style={ui.caption}>單次任務只領取完成獎勵，不參與週期加成。</Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={ui.link}>
            {expanded ? "收起加成進度 −" : "查看加成進度 ＋"}
          </Text>
        </Pressable>
      )}
      {expanded && frequency !== "once" && rule && (
        <>
          <Text style={ui.label}>
            {label} · {rule.label}任務加成
          </Text>
          <Text style={ui.caption}>
            {frequency === "daily"
              ? "完成至少 25 天 ×25；整月每日完成 ×50。"
              : frequency === "weekly"
                ? "完成至少 3 週 ×3；整月每週完成 ×8。"
                : "完成至少 8 個月 ×8；全年每月完成 ×15。"}
            同一任務只取最高倍數，另加於基本 Coins。
          </Text>
          {tasks.map((task) => {
            const cycle =
              cycles.get(bonusCycleKey(task.id, frequency, cycleDate)) ??
              emptyBonusCycle(task, cycleDate, today);
            if (!cycle) return null;
            return (
              <View
                key={task.id}
                style={{
                  borderTopWidth: 1,
                  borderColor: theme.colors.line,
                  paddingTop: theme.spacing.md,
                  gap: theme.spacing.xs,
                }}
              >
                <Text style={ui.label}>{task.title}</Text>
                <Text style={ui.body}>
                  {cycle.completed} / {cycle.required}{" "}
                  {frequency === "daily"
                    ? "天"
                    : frequency === "weekly"
                      ? "週"
                      : "個月"}{" "}
                  · {cycle.multiplier ? `×${cycle.multiplier}` : "尚未達標"}
                </Text>
                <Text style={[ui.caption, { color: theme.colors.green }]}>
                  {cycle.settled ? "已結算" : "預計加成"} +
                  {cycle.amount.toLocaleString()} coins
                  {!cycle.settled &&
                    (frequency === "monthly" ? " · 年底結算" : " · 月底結算")}
                </Text>
              </View>
            );
          })}
          {!tasks.length && (
            <Text style={ui.caption}>尚無{rule.label}任務。</Text>
          )}
          <Text style={ui.caption}>
            加成基準固定為此結算期首次完成時的
            Coins。每週以週一所在月份歸屬；取消或補登完成會重新計算。僅計入已有
            Coins 領取紀錄的完成。
          </Text>
        </>
      )}
    </View>
  );
}
