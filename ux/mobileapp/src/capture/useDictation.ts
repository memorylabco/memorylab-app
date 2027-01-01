import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useIsFocused } from 'expo-router';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

import { deviceName } from '@/deviceName';
import {
  defaultDictationLanguage,
  iosRecognisesOnDevice,
  languageName,
  readDictationLanguage,
  useDictationLanguage,
} from './dictationLanguage';

const messages = {
  denied: 'Memory Lab can’t hear you. Allow the microphone and speech recognition for Memory Lab in Settings.',
  noOnDevice: () => `This ${deviceName()} can’t recognise speech offline, so dictation is off.`,
  languageOffDevice: (language: string) =>
    `This ${deviceName()} can’t recognise ${languageName(language)} offline, so dictation is off. Pick another language in Profile, under Dictation language.`,
  notDownloaded: (language: string) =>
    `This ${deviceName()} hasn’t downloaded ${languageName(language)} for dictation yet. Pick it again in Profile, under Dictation language, to download it.`,
  failed: 'Dictation stopped. Try again.',
  busy: 'Dictation is still finishing. Try again.',
  unread: () => `Memory Lab couldn’t read the dictation language on this ${deviceName()}. Try again.`,
};

// Errors that only mean the user said nothing, or stopped.
const quietEndings = new Set(['aborted', 'no-speech', 'speech-timeout']);

type Word = { bare: string; end: number };

// Compared bare, so a phrase punctuated or capitalised differently still matches.
const wordsOf = (text: string): Word[] =>
  [...text.matchAll(/\S+/g)]
    .map((match) => ({ bare: match[0].toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), end: match.index + match[0].length }))
    .filter((word) => word.bare);

const startsWith = (words: Word[], start: Word[]) =>
  start.length <= words.length && start.every((word, i) => word.bare === words[i].bare);

/** The new words in iOS's final result once stopped, which repeats the last phrase, or every phrase, its pauses settled. */
function unwritten(final: string, written: string[], unsettled: string): string {
  const heard = wordsOf(final);
  const speaking = wordsOf(unsettled);
  if (speaking.length > 0 && heard.length === speaking.length && startsWith(heard, speaking)) return final;
  for (let i = 0; i < written.length; i++) {
    const repeated = wordsOf(written.slice(i).join(' '));
    if (repeated.length === 0 || !startsWith(heard, repeated)) continue;
    const rest = heard[repeated.length];
    if (!rest && speaking.length === 0) return '';
    if (rest && rest.bare === speaking[0]?.bare) return final.slice(heard[repeated.length - 1].end).trim();
  }
  return final;
}

/**
 * The phone's one recognizer. A screen under another can be dictating as well, so the hook that started it takes its
 * events until it ends, and a start elsewhere waits for that end.
 */
const recognizer = { owner: null as object | null, ended: Promise.resolve(), release: () => {} };
let watchingEnds = false;

function claimRecognizer(owner: object) {
  if (!watchingEnds) {
    watchingEnds = true;
    // After the owner's own end handler, which settles the last words, even once its screen has gone.
    ExpoSpeechRecognitionModule.addListener('end', () => void Promise.resolve().then(() => recognizer.release()));
  }
  recognizer.owner = owner;
  recognizer.ended = new Promise((resolve) => {
    recognizer.release = () => {
      recognizer.owner = null;
      resolve();
    };
  });
}

const LONGEST_END = 3000;

/** Waits for the recognizer to end, and says whether it did in time. */
async function recognizerFree() {
  const deadline = Date.now() + LONGEST_END;
  while (recognizer.owner && Date.now() < deadline) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([recognizer.ended, new Promise((resolve) => (timer = setTimeout(resolve, deadline - Date.now())))]);
    clearTimeout(timer);
  }
  return !recognizer.owner;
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
  /** Stops listening, and waits for the last words to be handed on. */
  finish(): Promise<void>;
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
  const self = useRef({}).current;
  const written = useRef<string[]>([]);
  const stopping = useRef(false);
  // Moves on with each stop, so a start still asking for permission or a language doesn't go on to listen.
  const starts = useRef(0);

  const settle = (text: string) => {
    unsettled.current = '';
    setHeard('');
    if (!text.trim()) return;
    written.current.push(text.trim());
    onHeardRef.current(text.trim());
  };

  const owns = () => recognizer.owner === self;

  useSpeechRecognitionEvent('start', () => {
    if (owns()) setListening(true);
  });
  useSpeechRecognitionEvent('result', (event) => {
    if (!owns()) return;
    const transcript = event.results[0]?.transcript ?? '';
    if (event.isFinal) {
      const repeats = stopping.current && Platform.OS === 'ios';
      settle(repeats ? unwritten(transcript, written.current, unsettled.current) : transcript);
    } else {
      unsettled.current = transcript;
      setHeard(transcript);
    }
  });
  useSpeechRecognitionEvent('error', (event) => {
    if (!owns() || quietEndings.has(event.error)) return;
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
    if (!owns()) return;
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
    const run = ++starts.current;
    const current = () => mounted.current && run === starts.current;
    setProblem(null);
    const ios = Platform.OS === 'ios';
    // On iOS this asks about the phone's own language, not the one dictated in.
    if (!ios && !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      setProblem(messages.noOnDevice());
      return;
    }
    const askPermission = () => ExpoSpeechRecognitionModule.requestPermissionsAsync();
    // Asking iOS first would show its prompt for a language dictation can't use.
    const [earlyPermission, language] = await Promise.all([
      ios ? undefined : askPermission(),
      readDictationLanguage().catch(() => null),
    ]);
    if (!current()) return;
    if (language === null) {
      setProblem(messages.unread());
      return;
    }
    if (ios) {
      const onDevice = await iosRecognisesOnDevice(language);
      if (!current()) return;
      if (!onDevice) {
        setProblem(messages.languageOffDevice(language));
        return;
      }
    }
    const { granted } = earlyPermission ?? (await askPermission());
    if (!current()) return;
    if (!granted) {
      setProblem(messages.denied);
      return;
    }
    const free = await recognizerFree();
    if (!current()) return;
    // Taking the recognizer from a screen still listening would leave that screen listening for good.
    if (!free) {
      setProblem(messages.busy);
      return;
    }
    claimRecognizer(self);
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

  /** Stops listening, or a start still on its way. */
  const stop = useCallback(() => {
    starts.current++;
    if (!active.current) return;
    stopping.current = true;
    ExpoSpeechRecognitionModule.stop();
  }, []);

  const finish = useCallback(async () => {
    stop();
    if (owns()) await recognizerFree();
  }, []);

  // A screen opened over this one may dictate too.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) stop();
  }, [focused]);

  return { listening, language: chosenLanguage ?? undefined, heard, problem, start, stop, finish };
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
