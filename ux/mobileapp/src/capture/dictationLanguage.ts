import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { OnDeviceSpeech } from '../../modules/on-device-speech';

// The languages a phone recognises offline differ between phones, so the choice is kept on the phone, not synced.
const key = 'dictationLanguage';

export const defaultDictationLanguage = 'en-US';

const listeners = new Set<(language: string) => void>();
let writes = 0;

/** Rejects when the phone can't read its store, rather than fall back to a language the user may not have picked. */
export async function readDictationLanguage(): Promise<string> {
  const writesBefore = writes;
  const language = (await SecureStore.getItemAsync(key)) ?? defaultDictationLanguage;
  // A read that began before a choice was written would show the old language.
  if (writes === writesBefore) for (const listener of listeners) listener(language);
  return language;
}

export async function chooseDictationLanguage(language: string): Promise<void> {
  writes += 1;
  await SecureStore.setItemAsync(key, language);
  for (const listener of listeners) listener(language);
}

/** The dictation language: undefined while it is read, null if the phone couldn't read it. */
export function useDictationLanguage(): string | null | undefined {
  const [language, setLanguage] = useState<string | null>();
  useEffect(() => {
    const listener = (chosen: string) => setLanguage(chosen);
    listeners.add(listener);
    const read = () => readDictationLanguage().catch(() => setLanguage((chosen) => chosen ?? null));
    void read();
    // A store the phone couldn't read may be readable once the app is back in front.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
    });
    return () => {
      listeners.delete(listener);
      subscription.remove();
    };
  }, []);
  return language;
}

// expo-speech-recognition sends a language iOS can't recognise on the device to Apple's servers, though told not to.
export async function iosRecognisesOnDevice(language: string): Promise<boolean> {
  try {
    return (await OnDeviceSpeech?.supportsOnDeviceRecognition(language)) ?? false;
  } catch {
    return false;
  }
}

const parts = (tag: string) => tag.replace(/_/g, '-').split('-');

// Hermes may lack Intl.DisplayNames, so a phone without it shows the tag.
function displayName(code: string, type: 'language' | 'region'): string | undefined {
  try {
    return new Intl.DisplayNames(['en'], { type, style: 'short' }).of(code);
  } catch {
    return undefined;
  }
}

/** Names a language as Profile shows it, such as "English (US)". */
export function languageName(tag: string): string {
  const [language, ...rest] = parts(tag);
  const name = displayName(language, 'language');
  if (!name || name === language) return tag;
  const region = rest.find((part) => /^([A-Za-z]{2}|\d{3})$/.test(part));
  return region ? `${name} (${displayName(region.toUpperCase(), 'region') ?? region})` : name;
}

/** The short code the Dictate button shows, such as "EN". */
export const languageCode = (tag: string) => parts(tag)[0].toUpperCase();
