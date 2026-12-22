// The design's rules and the questions it leaves, shown beside the screens on the board.

export const rules: { title: string; points: string[] }[] = [
  {
    title: 'Who sees what',
    points: [
      'Onboarding is kept per account, in the account’s settings document, so it syncs: its path, “new” or “existing”, and whether it is done. The reminder is kept per phone, as it is today.',
      'The path is decided once, when the first sync of an account with no onboarding record finishes, and kept in the record. An account with notes, decks or pages takes the existing path; one with none takes the new path, as does a v1 account that never held anything.',
      'An account whose onboarding is done sees nothing on another browser, and only the daily reminder (P6) on a phone that hasn’t asked yet.',
    ],
  },
  {
    title: 'Where it comes',
    points: [
      'Web: sign in, the first sync (W2), v1’s leftover notes where v1 left some (W3), then onboarding, then Home.',
      'Phone: sign in, the first sync (P2, new: the phone opens on an empty library today), then onboarding, then Home. Onboarding needs the synced account to know its path and whether it is done.',
      'The phone app reaches the App Store and Google Play with v2’s launch, so the web’s Welcome (W4) and What’s new (W7) link to both.',
    ],
  },
  {
    title: 'Skipping and leaving',
    points: [
      '“Skip setup” ends onboarding at once. What wasn’t chosen takes its default: Autopilot on a new account, Copilot on an existing one, no decks, no reminder.',
      'Each choice is saved when the person moves on. Onboarding is done after its last step or “Skip setup”. Someone who leaves part-way sees it again from the first step on their next open, with what they chose already picked.',
    ],
  },
  {
    title: 'Autopilot or Copilot',
    points: [
      'The choice covers a new note’s deck and tags only, and only notes made after it. The default for the path is picked when the screen opens.',
      'The screen says what never depends on it: AI always connects notes, and always asks before a merge.',
    ],
  },
  {
    title: 'Permissions',
    points: [
      'Notifications: asked only after “Remind me at 8:00 am” (P7). “Not now” asks nothing. Refused, the reminder stays off, and Profile shows its notice to allow them in Settings, as today.',
      'Microphone and speech recognition: not in onboarding. iOS asks on the first tap of the microphone (P10), with the app’s own lines. Android asks at the same moments, in its own dialogs.',
    ],
  },
];

export const questions: string[] = [
  'Should an account count as “from before v2” by what it holds after the first sync (notes, decks or pages), as drawn, or by its sign-up date being before the switch? By content, a v1 account with nothing in it gets the new path: Autopilot and first decks.',
  'Should Autopilot or Copilot start picked with the path’s default, as drawn, or start with neither picked, so each person has to choose?',
  'For a new account, is “What are you learning?” (first decks) the right first step, or should it write a first note instead? Decks give Autopilot somewhere to file the first notes.',
  'May the phone show “Getting your notes” until its first sync finishes (P2), like the web, rather than opening on a library that fills in?',
];
