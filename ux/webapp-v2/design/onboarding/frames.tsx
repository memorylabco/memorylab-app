import type { ComponentType } from 'react';
import {
  PhoneDecks,
  PhoneFirstSync,
  PhoneMicrophonePrompt,
  PhoneMode,
  PhoneNotificationsPrompt,
  PhoneReminder,
  PhoneSignIn,
  PhoneWelcome,
  PhoneWhatsNew,
} from './phone';
import { WebDecks, WebFirstSync, WebLeftovers, WebMode, WebSignIn, WebWelcome, WebWhatsNew } from './web';

/** Each screen's drawing, by its id in screens.ts. */
export const frames: Record<string, ComponentType> = {
  'web-sign-in': WebSignIn,
  'web-first-sync': WebFirstSync,
  'web-leftovers': WebLeftovers,
  'web-welcome': WebWelcome,
  'web-mode-new': () => <WebMode path="new" />,
  'web-decks': WebDecks,
  'web-whats-new': WebWhatsNew,
  'web-mode-existing': () => <WebMode path="existing" />,
  'phone-sign-in': PhoneSignIn,
  'phone-first-sync': PhoneFirstSync,
  'phone-welcome': PhoneWelcome,
  'phone-mode-new': () => <PhoneMode path="new" />,
  'phone-decks': PhoneDecks,
  'phone-reminder': () => <PhoneReminder />,
  'phone-notifications': PhoneNotificationsPrompt,
  'phone-whats-new': PhoneWhatsNew,
  'phone-mode-existing': () => <PhoneMode path="existing" />,
  'phone-microphone': PhoneMicrophonePrompt,
};
