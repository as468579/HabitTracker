import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useAppearance } from "./Appearance";
import {
  dateKey,
  frequencies,
  localDate,
  monthCells,
  periodStart,
  shiftPeriod,
  taskHistory,
  type Task,
} from "./domain";

export default function TaskCalendar({
  task,
  initialDate,
  today,
  onClose,
}: {
  task: Task;
  initialDate: Date;
  today: Date;
  onClose: () => void;
}) {
  const { theme, ui } = useAppearance();
  const [month, setMonth] = useState(() => periodStart(initialDate, "monthly"));
  const [selected, setSelected] = useState(() => dateKey(initialDate));
  const changeMonth = (count: number) => {
    const next = shiftPeriod(month, "monthly", count);
    setMonth(next);
    setSelected(dateKey(next));
  };
  const history = useMemo(() => taskHistory(task), [task]);
  const todayKey = dateKey(today);
  const days = new Set(
    history.flatMap((entry) =>
      entry.date && entry.date <= todayKey ? [entry.date] : [],
    ),
  );
  const monthKey = dateKey(month).slice(0, 7);
  const count = Array.from(days).filter((day) =>
    day.startsWith(monthKey),
  ).length;
  const nextDisabled = monthKey >= todayKey.slice(0, 7);
  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0, 12);
  const undated = history.filter((entry) => {
    if (entry.date) return false;
    if (task.frequency === "once") return true;
    const start = localDate(entry.period.split(":")[1]);
    const end =
      task.frequency === "weekly"
        ? shiftPeriod(start, "daily", 6)
        : new Date(start.getFullYear(), start.getMonth() + 1, 0, 12);
    return start <= monthEnd && end >= month;
  });
  const icon = (
    name: React.ComponentProps<typeof Feather>["name"],
    disabled = false,
  ) => (
    <Feather
      name={name}
      size={20}
      color={disabled ? theme.colors.disabled : theme.colors.ink}
    />
  );
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={[ui.overlay, { padding: theme.spacing.lg }]}>
        <View style={[ui.dialog, { padding: 0 }]}>
          <ScrollView
            contentContainerStyle={{
              padding: theme.spacing.lg,
              gap: theme.spacing.md,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text style={ui.sectionTitle}>任務日曆</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="關閉任務日曆"
                onPress={onClose}
                style={ui.iconButton}
              >
                {icon("x")}
              </Pressable>
            </View>
            <Text style={ui.label}>{task.title}</Text>
            <Text style={ui.caption}>
              {
                frequencies.find(
                  (frequency) => frequency.key === task.frequency,
                )?.label
              }
              任務 · 本月執行 {count} 天
            </Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="任務日曆上一個月"
                onPress={() => changeMonth(-1)}
                style={ui.iconButton}
              >
                {icon("chevron-left")}
              </Pressable>
              <Text style={ui.label}>
                {month.getFullYear()} 年 {month.getMonth() + 1} 月
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="任務日曆下一個月"
                disabled={nextDisabled}
                onPress={() => changeMonth(1)}
                style={ui.iconButton}
              >
                {icon("chevron-right", nextDisabled)}
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {["一", "二", "三", "四", "五", "六", "日"].map((day) => (
                <View
                  key={day}
                  style={{
                    width: "14.285714%",
                    alignItems: "center",
                    paddingBottom: theme.spacing.sm,
                  }}
                >
                  <Text style={ui.caption}>{day}</Text>
                </View>
              ))}
              {monthCells(month.getFullYear(), month.getMonth()).map(
                (date, index) => {
                  if (!date)
                    return (
                      <View
                        key={`blank-${index}`}
                        style={{ width: "14.285714%", minHeight: 44 }}
                      />
                    );
                  const key = dateKey(date);
                  const done = days.has(key);
                  const future = key > todayKey;
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="button"
                      accessibilityLabel={`${key} ${done ? "已執行" : future ? "尚未開始" : "無完成日期紀錄"}`}
                      accessibilityState={{
                        selected: selected === key,
                        disabled: future,
                      }}
                      disabled={future}
                      onPress={() => setSelected(key)}
                      style={{
                        width: "14.285714%",
                        minHeight: 44,
                        alignItems: "center",
                        justifyContent: "center",
                        paddingVertical: 4,
                      }}
                    >
                      <View
                        style={{
                          minWidth: 32,
                          minHeight: 32,
                          alignItems: "center",
                          justifyContent: "center",
                          borderRadius: theme.radius.control,
                          backgroundColor: done
                            ? theme.colors.green
                            : selected === key
                              ? theme.colors.mint
                              : "transparent",
                          borderWidth: 1,
                          borderColor:
                            selected === key || key === todayKey
                              ? theme.colors.green
                              : "transparent",
                        }}
                      >
                        <Text
                          style={[
                            ui.label,
                            {
                              color: future
                                ? theme.colors.disabled
                                : done
                                  ? theme.colors.onPrimary
                                  : theme.colors.ink,
                            },
                          ]}
                        >
                          {date.getDate()}
                        </Text>
                      </View>
                    </Pressable>
                  );
                },
              )}
            </View>
            <Text style={ui.caption}>綠色代表此任務的完成日期。</Text>
            <View
              style={{
                borderTopWidth: 1,
                borderColor: theme.colors.line,
                paddingTop: theme.spacing.md,
                gap: theme.spacing.xs,
              }}
            >
              <Text style={ui.label}>{selected}</Text>
              <Text
                style={[
                  ui.body,
                  days.has(selected) && { color: theme.colors.green },
                ]}
              >
                {days.has(selected) ? "當天已完成此任務" : "當天無完成日期紀錄"}
              </Text>
            </View>
            {undated.length > 0 && (
              <View style={{ gap: theme.spacing.xs }}>
                <Text style={ui.label}>既有完成紀錄</Text>
                {undated.map((entry) => (
                  <Text key={entry.period} style={ui.caption}>
                    {task.frequency === "once"
                      ? "單次任務"
                      : entry.period.split(":")[1]}{" "}
                    {task.frequency === "once"
                      ? ""
                      : task.frequency === "weekly"
                        ? "該週"
                        : "該月"}
                    已完成，實際日期未記錄。
                  </Text>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
