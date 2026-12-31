// The design's rules and the questions it leaves, shown beside the screens on the board.

export const rules: { title: string; points: string[] }[] = [
  {
    title: 'Who sees it',
    points: [
      'One flag in the account’s synced settings says onboarding is completed. Everyone whose account lacks it sees onboarding on their first open of v2, on the web or the phone, new and existing accounts alike.',
      'Finishing the last step or “Skip setup” sets the flag. After that, no browser or phone shows onboarding again for that account.',
    ],
  },
  {
    title: 'One flow, with steps that show only when they apply',
    points: [
      'Notes from the old Memory Lab (W3): only in a browser where v1 left notes that never reached the account.',
      'Welcome (W4, P3) if the account has no notes; What’s changed in v2 (W5, P4) if it has. Never both.',
      'What are you learning? (W7, P6): only if the account is empty, with no notes, decks or pages.',
      'Daily reminder (P7): on the phone only. The step dots count only the steps this account sees.',
    ],
  },
  {
    title: 'Where it comes',
    points: [
      'Web: sign in, the first sync (W2), the leftover notes where they apply (W3), then onboarding, then Home.',
      'Phone: sign in, the first sync (P2, new: the phone opens on an empty library today), then onboarding, then Home. Onboarding needs the synced settings to know whether it is completed, and the synced notes to know which steps apply.',
    ],
  },
  {
    title: 'Skipping and leaving',
    points: [
      '“Skip setup” completes onboarding at once. Without a choice of mode, the account gets Autopilot. No decks are made, and the reminder stays off.',
      'Each choice is saved when the person moves on. Someone who leaves before the end sees onboarding again on their next open, from its first step, with what they chose already picked.',
    ],
  },
  {
    title: 'Autopilot or Copilot',
    points: [
      'Autopilot is picked when the screen opens, for everyone. The choice covers a new note’s deck and tags only, and only notes made after it: the screen says so.',
      'The screen also says what never depends on it: AI always connects notes, and always asks before a merge.',
    ],
  },
  {
    title: 'Permissions',
    points: [
      'Notifications: asked only after “Remind me at 8:00 am” (P8). “Not now” asks nothing. Refused, the reminder stays off, and Profile shows its notice to allow them in Settings, as today.',
      'Microphone and speech recognition: not in onboarding. iOS asks on the first tap of the microphone (P9), with the app’s own lines. Android asks at the same moments, in its own dialogs.',
      'The phone app reaches the App Store and Google Play with v2’s launch, so Welcome (W4) and What’s changed (W5) on the web link to both.',
    ],
  },
];

export const questions: string[] = [
  'May the phone show “Getting your notes” until its first sync finishes (P2), like the web, rather than opening on a library that fills in? Onboarding needs that sync to know whether to show and which steps apply.',
  'Someone who completes onboarding on the web never sees the daily reminder step on their phone; they find it in Profile. Is that right, or should each phone offer the reminder once on its own?',
  'An account with notes sees What’s changed in place of Welcome, as drawn, not after it. Is that right?',
  'P1 changes the phone’s sign-in line, which promises cards, to “Write down what you learn. Memory Lab connects it, and brings it back before you forget it.” Is the new line right?',
];
