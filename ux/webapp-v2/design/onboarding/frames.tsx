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
  'web-mode': WebMode,
  'web-decks': WebDecks,
  'web-whats-new': WebWhatsNew,
  'phone-sign-in': PhoneSignIn,
  'phone-first-sync': PhoneFirstSync,
  'phone-welcome': PhoneWelcome,
  'phone-mode': PhoneMode,
  'phone-decks': PhoneDecks,
  'phone-reminder': () => <PhoneReminder />,
  'phone-reminder-alone': () => <PhoneReminder alone />,
  'phone-notifications': PhoneNotificationsPrompt,
  'phone-whats-new': PhoneWhatsNew,
  'phone-microphone': PhoneMicrophonePrompt,
};
