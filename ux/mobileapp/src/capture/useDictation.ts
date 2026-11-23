import { useCallback, useEffect, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export const dictationLanguage = 'en-US';

const messages = {
  denied: 'Memory Lab can’t hear you. Allow the microphone and speech recognition for Memory Lab in Settings.',
  noOnDevice: 'This phone can’t recognise speech offline, so dictation is off.',
  language: 'This phone has no offline speech model for English yet. Download one in its speech settings.',
  failed: 'Dictation stopped. Try again.',
};

// Errors that only mean the user said nothing, or stopped.
const quietEndings = new Set(['aborted', 'no-speech', 'speech-timeout']);

export type Dictation = {
  listening: boolean;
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
  const unsettled = useRef('');
  const active = useRef(false);

  const settle = (text: string) => {
    unsettled.current = '';
    setHeard('');
    if (text.trim()) onHeardRef.current(text.trim());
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
          ? messages.language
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
    if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      setProblem(messages.noOnDevice);
      return;
    }
    const { granted } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!mounted.current) return;
    if (!granted) {
      setProblem(messages.denied);
      return;
    }
    // Set before the start event arrives, so closing the screen in between still aborts.
    active.current = true;
    ExpoSpeechRecognitionModule.start({
      lang: dictationLanguage,
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      addsPunctuation: true,
    });
  }, []);

  const stop = useCallback(() => ExpoSpeechRecognitionModule.stop(), []);

  return { listening, heard, problem, start, stop };
}
