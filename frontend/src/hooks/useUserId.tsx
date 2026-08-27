/**
 * src/hooks/useUserId.tsx
 * -----------------------
 * There's no auth in this system — every job, WS connection, and query is
 * scoped by a free-text `user_id` the caller supplies. This context holds
 * "who the dashboard is currently acting as," persisted to localStorage so
 * a reload doesn't silently switch identities. One provider, mounted once
 * in main.tsx, so the top-bar switcher and every data hook agree.
 */

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { DEFAULT_USER_ID, USER_ID_STORAGE_KEY } from "../lib/config";

interface UserIdContextValue {
  userId: string;
  setUserId: (next: string) => void;
}

const UserIdContext = createContext<UserIdContextValue | null>(null);

function readInitialUserId(): string {
  try {
    return window.localStorage.getItem(USER_ID_STORAGE_KEY) || DEFAULT_USER_ID;
  } catch {
    return DEFAULT_USER_ID;
  }
}

export function UserIdProvider({ children }: { children: ReactNode }) {
  const [userId, setUserIdState] = useState<string>(readInitialUserId);

  const setUserId = useCallback((next: string) => {
    const trimmed = next.trim();
    if (!trimmed) return;
    setUserIdState(trimmed);
    try {
      window.localStorage.setItem(USER_ID_STORAGE_KEY, trimmed);
    } catch {
      // localStorage unavailable (private mode / disabled) — in-memory only.
    }
  }, []);

  const value = useMemo(() => ({ userId, setUserId }), [userId, setUserId]);

  return <UserIdContext.Provider value={value}>{children}</UserIdContext.Provider>;
}

export function useUserId(): UserIdContextValue {
  const ctx = useContext(UserIdContext);
  if (!ctx) throw new Error("useUserId must be used within a UserIdProvider");
  return ctx;
}
