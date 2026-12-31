import * as SecureStore from 'expo-secure-store';

// The reminder is a notification on this phone, so the phone offers it once, whichever account is signed in.
const key = 'reminderOffered';

export async function markReminderOffered(): Promise<void> {
  await SecureStore.setItemAsync(key, 'true');
}
