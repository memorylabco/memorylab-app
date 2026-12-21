// The board's screens and how they follow each other. Each screen's drawing is in frames.tsx.

export type Device = 'web' | 'phone';
/** Whether the screen ships today as drawn, ships today with a change, or is new. */
export type Status = 'as built' | 'changed' | 'new';

export type Screen = { id: string; label: string; device: Device; title: string; status: Status };

export const size: Record<Device, { width: number; height: number }> = {
  web: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
};

export const screens: Screen[] = [
  { id: 'web-sign-in', label: 'W1', device: 'web', title: 'Sign in', status: 'as built' },
  { id: 'web-first-sync', label: 'W2', device: 'web', title: 'Getting your notes', status: 'as built' },
  { id: 'web-leftovers', label: 'W3', device: 'web', title: 'Notes from the old Memory Lab', status: 'as built' },
  { id: 'web-welcome', label: 'W4', device: 'web', title: 'Welcome', status: 'new' },
  { id: 'web-mode-new', label: 'W5', device: 'web', title: 'Autopilot or Copilot · new account', status: 'new' },
  { id: 'web-decks', label: 'W6', device: 'web', title: 'First decks', status: 'new' },
  { id: 'web-whats-new', label: 'W7', device: 'web', title: 'What’s new', status: 'new' },
  { id: 'web-mode-existing', label: 'W8', device: 'web', title: 'Autopilot or Copilot · existing account', status: 'new' },
  { id: 'phone-sign-in', label: 'P1', device: 'phone', title: 'Sign in · new line, without cards', status: 'changed' },
  { id: 'phone-first-sync', label: 'P2', device: 'phone', title: 'Getting your notes', status: 'new' },
  { id: 'phone-welcome', label: 'P3', device: 'phone', title: 'Welcome', status: 'new' },
  { id: 'phone-mode-new', label: 'P4', device: 'phone', title: 'Autopilot or Copilot · new account', status: 'new' },
  { id: 'phone-decks', label: 'P5', device: 'phone', title: 'First decks', status: 'new' },
  { id: 'phone-reminder', label: 'P6', device: 'phone', title: 'Daily reminder', status: 'new' },
  { id: 'phone-notifications', label: 'P7', device: 'phone', title: 'iOS asks to send notifications', status: 'new' },
  { id: 'phone-whats-new', label: 'P8', device: 'phone', title: 'What’s new', status: 'new' },
  { id: 'phone-mode-existing', label: 'P9', device: 'phone', title: 'Autopilot or Copilot · existing account', status: 'new' },
  { id: 'phone-microphone', label: 'P10', device: 'phone', title: 'iOS asks for the microphone', status: 'new' },
];

export const screenById = new Map(screens.map((screen) => [screen.id, screen]));

/** A frame, a pointer to a frame drawn in another lane, or where the flow ends. */
export type Item =
  | { screen: string; when?: string }
  | { same: string; note: string }
  | { end: string };

export type Lane = { device: Device; title: string; when: string; items: Item[] };

export const lanes: Lane[] = [
  {
    device: 'web',
    title: 'Web · everyone',
    when: 'Signed out, opening v2 in a browser.',
    items: [
      { screen: 'web-sign-in' },
      { screen: 'web-first-sync' },
      { screen: 'web-leftovers', when: 'Only in a browser where v1 left notes that never reached the account.' },
      { end: 'Then one of the three web paths below, chosen when W2 finished.' },
    ],
  },
  {
    device: 'web',
    title: 'Web · new account',
    when: 'After W3, when the account had no onboarding record and no notes, decks or pages.',
    items: [
      { screen: 'web-welcome' },
      { screen: 'web-mode-new' },
      { screen: 'web-decks' },
      { end: 'Opens Home. With decks made, it shows them, and New note starts in the first.' },
    ],
  },
  {
    device: 'web',
    title: 'Web · account from before v2',
    when: 'After W3, when the account had no onboarding record but had notes, decks or pages.',
    items: [
      { screen: 'web-whats-new' },
      { screen: 'web-mode-existing' },
      { end: 'Opens Home, with everything they had.' },
    ],
  },
  {
    device: 'web',
    title: 'Web · already set up',
    when: 'After W3, when the account finished or skipped onboarding on the phone.',
    items: [{ end: 'Opens Home. The web has nothing of its own to ask.' }],
  },
  {
    device: 'phone',
    title: 'Phone · everyone',
    when: 'Signed out, opening the app.',
    items: [{ screen: 'phone-sign-in' }, { screen: 'phone-first-sync' }, { end: 'Then one of the three phone paths below.' }],
  },
  {
    device: 'phone',
    title: 'Phone · new account',
    when: 'After P2, when the account had no onboarding record and no notes, decks or pages.',
    items: [
      { screen: 'phone-welcome' },
      { screen: 'phone-mode-new' },
      { screen: 'phone-decks' },
      { screen: 'phone-reminder' },
      { screen: 'phone-notifications', when: 'Only after “Remind me at 8:00 am”. “Not now” asks nothing.' },
      { end: 'Opens Home, with the new decks.' },
    ],
  },
  {
    device: 'phone',
    title: 'Phone · account from before v2',
    when: 'After P2, when the account had no onboarding record but had notes, decks or pages.',
    items: [
      { screen: 'phone-whats-new' },
      { screen: 'phone-mode-existing' },
      { same: 'phone-reminder', note: 'P6 as step 3 of 3, then P7 after “Remind me”.' },
      { end: 'Opens Home, with everything they had.' },
    ],
  },
  {
    device: 'phone',
    title: 'Phone · already set up',
    when: 'After P2, when the account finished or skipped onboarding on the web or another phone, and this phone hasn’t asked about the reminder.',
    items: [
      { same: 'phone-reminder', note: 'P6 alone, with no step dots, then P7 after “Remind me”.' },
      { end: 'Opens Home.' },
    ],
  },
  {
    device: 'phone',
    title: 'Phone · later, outside onboarding',
    when: 'The first time the person taps the microphone, in + or in a note.',
    items: [{ screen: 'phone-microphone' }, { end: 'Then iOS asks for speech recognition: “Memory Lab turns what you dictate into text on this phone.”' }],
  },
];
