import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';

import { reminderSet } from './dailyReminder';

// The reminder is a notification on this phone, so the phone offers it once, whichever account is signed in.
const key = 'reminderOffered';

export async function markReminderOffered(): Promise<void> {
  await SecureStore.setItemAsync(key, 'true', { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

// A reminder set in Profile before the phone offered it, on or off, counts as an answer. A phone that can't read
// either counts as having offered it, so the offer never stands between someone and the app.
async function readReminderOffered(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(key)) === 'true' || (await reminderSet());
  } catch {
    return true;
  }
}

type Store = {
  offered: () => boolean | undefined;
  subscribe: (listener: () => void) => () => void;
  mark: () => void;
};

function createStore(): Store & { read: () => void } {
  let offered: boolean | undefined;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());
  return {
    offered: () => offered,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    mark() {
      offered = true;
      tell();
      // Unsaved, the phone offers it again at its next launch.
      markReminderOffered().catch(() => {});
    },
    read() {
      void readReminderOffered().then((read) => {
        offered = offered || read;
        tell();
      });
    },
  };
}

const Context = createContext<Store | undefined>(undefined);

export const ReminderOfferProvider = Context.Provider;

/**
 * Reads, once a launch, whether this phone has offered the daily reminder, for `ReminderOfferProvider`. Answering it
 * is a store update rather than React state, so it renders with the write that completes onboarding, not after it.
 */
export function useReminderOfferStore(): Store {
  const [store] = useState(createStore);
  useEffect(() => store.read(), [store]);
  return store;
}

/** Undefined while it is read. */
export function useOfferedIn(store: Store): boolean | undefined {
  return useSyncExternalStore(store.subscribe, store.offered);
}

function useStore(): Store {
  const store = useContext(Context);
  if (!store) throw new Error('The reminder offer is read only under a ReminderOfferProvider');
  return store;
}

export const useReminderOffered = () => useOfferedIn(useStore());

export const useMarkReminderOffered = () => useStore().mark;
