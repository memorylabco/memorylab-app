// The design's rules and the questions it leaves, shown beside the screens on the board.

export const rules: { title: string; points: string[] }[] = [
  {
    title: 'Who sees it',
    points: [
      'One flag in the account’s synced settings says onboarding is completed. Everyone whose account lacks it sees onboarding on their first open of v2, on the web or the phone, new and existing accounts alike.',
      'Finishing the last step or “Skip setup” sets the flag. After that, no browser or phone shows onboarding again for that account.',
      'The daily reminder is a notification on one phone, so each phone keeps its own “reminder offered” marker, apart from the flag. A phone that hasn’t offered it shows the reminder step (P7), even on an account that completed onboarding elsewhere, where the step stands alone (P9). Either answer, or “Skip setup” on the phone, sets the marker.',
    ],
  },
  {
    title: 'One flow, with steps that show only when they apply',
    points: [
      'Notes from the old Memory Lab (W3): only in a browser where v1 left notes that never reached the account.',
      'Welcome (W4, P3) if the account has no notes; What’s changed in v2 (W5, P4) if it has. Never both.',
      'What are you learning? (W7, P6): only if the account is empty, with no notes, decks or pages.',
      'Daily reminder (P7, P9): on the phone only, once per phone.',
      'The step dots count only the steps this person sees. The board draws each frame once, so its dots are an example: W4, W6 and W7 and P3, P5, P6 and P7 count an empty account’s steps, and W5 and P4 an account with notes. P8 keeps the dots of the screen under it, or none under P9.',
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
    title: 'Going back',
    points: [
      'Every step after the first has “Back”, which opens the step before it with what was picked, added or typed there still in place. On the web, the browser’s Back and Forward move between the steps in the same way. On Android, so does the phone’s own back.',
      'From the first step, the browser’s Back and Android’s back leave Memory Lab. After onboarding is completed, neither opens it again. A reload starts again at the first step.',
      'Going back undoes nothing already saved. On the phone, going back from the reminder (P7) shows the decks just made (P6) as picked and fixed: more can be picked, and with none picked “Continue” moves on.',
      'The step dots sit in the middle of their row, so they stay still as “Back” and “Skip setup” come and go.',
    ],
  },
  {
    title: 'What are you learning?',
    points: [
      'A subject still in the field counts as added: the button counts it, and its deck is made (W7, P6).',
      'A long subject’s chip grows to show all of it.',
    ],
  },
  {
    title: 'Skipping and leaving',
    points: [
      '“Skip setup” completes onboarding at once. It keeps a mode the person already saved; with none saved, it saves Autopilot. No decks are made, and the reminder stays off.',
      'Each choice is saved when the person moves on from its screen. Someone who leaves before the end sees onboarding again on their next open, from its first step, with what they saved already picked.',
    ],
  },
  {
    title: 'Autopilot or Copilot',
    points: [
      'The screen opens with the mode saved on an earlier pass through onboarding that wasn’t finished; otherwise with Autopilot, for every account. The choice covers a new note’s deck and tags only, and only notes made after it: the screen says so.',
      'Onboarding always saves the mode, Autopilot included, because an account with no mode saved reads as Copilot, as the content API reads it today.',
      'The screen also says what never depends on it: AI always connects notes, and always asks before a merge.',
    ],
  },
  {
    title: 'Permissions',
    points: [
      'Notifications: asked only after “Remind me at 8:00 am” (P8). “Not now” asks nothing. Refused, the reminder stays off and Profile shows it off. Profile’s notice to allow notifications in Settings shows once the person turns the reminder on there, as today.',
      'Microphone and speech recognition: not in onboarding. iOS asks on the first tap of the microphone (P10), with the app’s own lines. Android asks at the same moments, in its own dialogs.',
      'The phone app reaches the App Store and Google Play with v2’s launch, so Welcome (W4) and What’s changed (W5) on the web link to both.',
    ],
  },
];

export const questions: string[] = [
  'Skipping gives Autopilot to every account without a saved mode, from new accounts to those from before v2. That was pm’s call under your “go with our judgment”, and it replaces your earlier “existing users who skip get Copilot”. Confirm it when you test.',
];
