import { dateKey } from "./domain.ts";
import type { ChatMessage } from "./expenses.ts";

export function pendingExpenseMessage(
  requestId: string,
  text: string,
  sentAt = new Date(),
): ChatMessage {
  return {
    id: requestId,
    requestId,
    role: "user",
    text: text.trim(),
    createdAt: sentAt.toISOString(),
    localDate: dateKey(sentAt),
    state: "waiting",
  };
}

export function expenseChatRequest(
  messages: ChatMessage[],
  index: number,
  inlineHistory = false,
) {
  const message = messages[index];
  const body = {
    requestId: message.requestId,
    message: message.text,
    // Older messages have only a UTC timestamp. Interpret it on this device.
    today: message.localDate ?? dateKey(new Date(message.createdAt)),
  };
  // Ubuntu reconstructs history from the authenticated user's saved messages.
  if (!inlineHistory) return JSON.stringify(body);

  // The local preview needs inline history. Keep the newest complete
  // messages that fit its wire limit, including JSON escaping and UTF-8 bytes.
  const history: Pick<ChatMessage, "role" | "text">[] = [];
  const encoder = new TextEncoder();
  let remaining =
    32000 - encoder.encode(JSON.stringify({ ...body, history })).length;
  for (let i = index - 1; i >= 0 && history.length < 12; i--) {
    const { role, text, state } = messages[i];
    if (state === "waiting" || state === "failed") continue;
    const entry = { role, text };
    remaining -=
      encoder.encode(JSON.stringify(entry)).length + (history.length ? 1 : 0);
    if (remaining < 0) break;
    history.unshift(entry);
  }
  return JSON.stringify({ ...body, history });
}
