import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

import {
  defaultDictationLanguage,
  iosRecognisesOnDevice,
  languageName,
  readDictationLanguage,
  useDictationLanguage,
} from './dictationLanguage';

const messages = {
  denied: 'Memory Lab can’t hear you. Allow the microphone and speech recognition for Memory Lab in Settings.',
  noOnDevice: 'This phone can’t recognise speech offline, so dictation is off.',
  languageOffDevice: (language: string) =>
    `This phone can’t recognise ${languageName(language)} offline, so dictation is off. Pick another language in Profile, under Dictation language.`,
  notDownloaded: (language: string) =>
    `This phone hasn’t downloaded ${languageName(language)} for dictation yet. Pick it again in Profile, under Dictation language, to download it.`,
  failed: 'Dictation stopped. Try again.',
  unread: 'Memory Lab couldn’t read the dictation language on this phone. Try again.',
};

// Errors that only mean the user said nothing, or stopped.
const quietEndings = new Set(['aborted', 'no-speech', 'speech-timeout']);

// Compared as words, so a phrase punctuated or capitalised differently still matches.
const words = (text: string) =>
  text
    .split(/\s+/)
    .map((word) => word.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .join(' ');

/** Whether `text` is only the last phrase, or phrases, of `written`. */
function repeats(text: string, written: string[]) {
  const heard = words(text);
  return written.some((_, i) => words(written.slice(i).join(' ')) === heard);
}

export type Dictation = {
  listening: boolean;
  /** The language dictation listens in, as a BCP-47 tag, once read from the phone. */
  language: string | undefined;
  /** What the recognizer has heard so far and not yet settled. */
  heard: string;
  problem: string | null;
  start(): Promise<void>;
  stop(): void;
};

/** Dictates on the device only, handing each settled phrase to `onHeard`. */
export function useDictation(onHeard: (text: string) => void): Dictation {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const onHeardRef = useRef(onHeard);
  onHeardRef.current = onHeard;
  const chosenLanguage = useDictationLanguage();
  const listeningIn = useRef(defaultDictationLanguage);
  const unsettled = useRef('');
  const active = useRef(false);
  const written = useRef<string[]>([]);
  const stopping = useRef(false);

  const settle = (text: string) => {
    // iOS 18 and later settle a phrase at each pause, then send it again once stopped.
    const repeat = stopping.current && !unsettled.current.trim() && repeats(text, written.current);
    unsettled.current = '';
    setHeard('');
    if (!text.trim() || repeat) return;
    written.current.push(text.trim());
    onHeardRef.current(text.trim());
  };

  useSpeechRecognitionEvent('start', () => {
    active.current = true;
    setListening(true);
  });
  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript ?? '';
    if (event.isFinal) {
      settle(transcript);
    } else {
      unsettled.current = transcript;
      setHeard(transcript);
    }
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (quietEndings.has(event.error)) return;
    setProblem(
      event.error === 'not-allowed'
        ? messages.denied
        : event.error === 'language-not-supported'
          ? messages.notDownloaded(listeningIn.current)
          : messages.failed,
    );
  });
  // A recognizer can end without a final result for the last words.
  useSpeechRecognitionEvent('end', () => {
    active.current = false;
    settle(unsettled.current);
    setListening(false);
  });

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (active.current) ExpoSpeechRecognitionModule.abort();
    };
  }, []);

  const start = useCallback(async () => {
    setProblem(null);
    const ios = Platform.OS === 'ios';
    // On iOS this asks about the phone's own language, not the one dictated in.
    if (!ios && !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      setProblem(messages.noOnDevice);
      return;
    }
    const askPermission = () => ExpoSpeechRecognitionModule.requestPermissionsAsync();
    // Asking iOS first would show its prompt for a language dictation can't use.
    const [earlyPermission, language] = await Promise.all([
      ios ? undefined : askPermission(),
      readDictationLanguage().catch(() => null),
    ]);
    if (!mounted.current) return;
    if (language === null) {
      setProblem(messages.unread);
      return;
    }
    if (ios) {
      const onDevice = await iosRecognisesOnDevice(language);
      if (!mounted.current) return;
      if (!onDevice) {
        setProblem(messages.languageOffDevice(language));
        return;
      }
    }
    const { granted } = earlyPermission ?? (await askPermission());
    if (!mounted.current) return;
    if (!granted) {
      setProblem(messages.denied);
      return;
    }
    // Set before the start event arrives, so closing the screen in between still aborts.
    active.current = true;
    listeningIn.current = language;
    written.current = [];
    stopping.current = false;
    ExpoSpeechRecognitionModule.start({
      lang: language,
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      addsPunctuation: true,
    });
  }, []);

  const stop = useCallback(() => {
    stopping.current = true;
    ExpoSpeechRecognitionModule.stop();
  }, []);

  return { listening, language: chosenLanguage ?? undefined, heard, problem, start, stop };
}

/** Dictation for a `CardEditor`, which takes what is heard while it is open; `onHeard` takes it otherwise. */
export function useCardDictation(onHeard?: (text: string) => void) {
  const card = useRef<((text: string) => void) | null>(null);
  const dictation = useDictation((text) => (card.current ?? onHeard)?.(text));
  const onDictationTarget = useCallback((target: ((text: string) => void) | null) => {
    card.current = target;
  }, []);
  return { dictation, onDictationTarget };
}
