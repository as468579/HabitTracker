import { createContext, useContext, useState, type ReactNode } from "react";
import { type Frequency, type Store, readStore } from "./domain";
import { httpTransport } from "./cloud-store";
import { useCloudStore } from "./useCloudStore";
import { useExpenseSession } from "./ExpenseChat";
const taskTransport = httpTransport<Store>("tasks", readStore);
const emptyTasks: Store = { version: 1, tasks: [], demo: false };

function useSessionState() {
  const expenses = useExpenseSession();
  const cloud = useCloudStore(taskTransport, emptyTasks);
  const [homeFrequency, setHomeFrequency] = useState<Frequency>("daily");
  return { expenses, cloud, homeFrequency, setHomeFrequency };
}
const Session = createContext<ReturnType<typeof useSessionState> | null>(null);
export function TrackerSessionProvider({ children }: { children: ReactNode }) {
  const session = useSessionState();
  return <Session.Provider value={session}>{children}</Session.Provider>;
}
export function useTrackerSession() {
  const session = useContext(Session);
  if (!session) throw new Error("TrackerSessionProvider missing");
  return session;
}
