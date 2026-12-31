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
  { id: 'web-whats-new', label: 'W5', device: 'web', title: 'What’s changed in v2', status: 'new' },
  { id: 'web-mode', label: 'W6', device: 'web', title: 'Autopilot or Copilot', status: 'new' },
  { id: 'web-decks', label: 'W7', device: 'web', title: 'What are you learning?', status: 'new' },
  { id: 'phone-sign-in', label: 'P1', device: 'phone', title: 'Sign in · new line', status: 'changed' },
  { id: 'phone-first-sync', label: 'P2', device: 'phone', title: 'Getting your notes', status: 'new' },
  { id: 'phone-welcome', label: 'P3', device: 'phone', title: 'Welcome', status: 'new' },
  { id: 'phone-whats-new', label: 'P4', device: 'phone', title: 'What’s changed in v2', status: 'new' },
  { id: 'phone-mode', label: 'P5', device: 'phone', title: 'Autopilot or Copilot', status: 'new' },
  { id: 'phone-decks', label: 'P6', device: 'phone', title: 'What are you learning?', status: 'new' },
  { id: 'phone-reminder', label: 'P7', device: 'phone', title: 'Daily reminder', status: 'new' },
  { id: 'phone-notifications', label: 'P8', device: 'phone', title: 'iOS asks to send notifications', status: 'new' },
  { id: 'phone-reminder-alone', label: 'P9', device: 'phone', title: 'Daily reminder, on its own', status: 'new' },
  { id: 'phone-microphone', label: 'P10', device: 'phone', title: 'iOS asks for the microphone', status: 'new' },
];

export const screenById = new Map(screens.map((screen) => [screen.id, screen]));

type Step = { screen: string; when?: string };

/** A frame, a choice of frames of which one shows, or where the flow ends. */
export type Item = Step | { either: Step[] } | { end: string };

export type Lane = { device: Device; title: string; when: string; items: Item[] };

const welcome = (device: Device): Item => ({
  either: [
    { screen: `${device}-welcome`, when: 'If the account has no notes.' },
    { screen: `${device}-whats-new`, when: 'If the account has notes.' },
  ],
});

const decks = (device: Device): Item => ({
  screen: `${device}-decks`,
  when: 'Only if the account is empty: no notes, decks or pages.',
});

export const lanes: Lane[] = [
  {
    device: 'web',
    title: 'Web',
    when: 'Signing in to v2 in a browser. With onboarding completed on the account, W2 or W3 opens Home.',
    items: [
      { screen: 'web-sign-in' },
      { screen: 'web-first-sync' },
      { screen: 'web-leftovers', when: 'Only if v1 left notes in this browser that never reached the account.' },
      welcome('web'),
      { screen: 'web-mode' },
      decks('web'),
      { end: 'Onboarding is completed. Opens Home, showing any decks just made.' },
    ],
  },
  {
    device: 'phone',
    title: 'Phone',
    when: 'Signing in to the app, on an account that hasn’t completed onboarding.',
    items: [
      { screen: 'phone-sign-in' },
      { screen: 'phone-first-sync' },
      welcome('phone'),
      { screen: 'phone-mode' },
      decks('phone'),
      { screen: 'phone-reminder', when: 'Only if this phone hasn’t offered the reminder before.' },
      { screen: 'phone-notifications', when: 'Only after “Remind me at 8:00 am”. “Not now” asks nothing.' },
      { end: 'Onboarding is completed, and this phone has offered the reminder. Opens Home.' },
    ],
  },
  {
    device: 'phone',
    title: 'Phone · onboarding completed elsewhere',
    when: 'Signing in to the app, on an account that completed onboarding on the web or another phone.',
    items: [
      { screen: 'phone-sign-in' },
      { screen: 'phone-first-sync' },
      { screen: 'phone-reminder-alone', when: 'Only if this phone hasn’t offered the reminder before.' },
      { screen: 'phone-notifications', when: 'Only after “Remind me at 8:00 am”.' },
      { end: 'Opens Home. A phone that has offered the reminder opens Home after P2.' },
    ],
  },
  {
    device: 'phone',
    title: 'Phone · later, outside onboarding',
    when: 'The first time the person taps the microphone, in + or in a note.',
    items: [
      { screen: 'phone-microphone' },
      { end: 'Then iOS asks for speech recognition: “Memory Lab turns what you dictate into text on this phone.”' },
    ],
  },
];
