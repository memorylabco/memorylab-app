// Every line of the new and changed onboarding screens, on both apps, so the copy reads and changes in one place.
// Lines drawn as built today keep theirs inline: W1 to W3, P1's heading and buttons, and P10's Study AI.

export type Mode = 'autopilot' | 'copilot';
type Feature = { icon: 'capture' | 'connect' | 'revise'; title: string; text: string };

const connectNew: Feature = {
  icon: 'connect',
  title: 'Notes that connect themselves',
  text: 'AI links each note to related ones, so what you know grows into a graph. [[Links]] you add are your own.',
};

const reviseNew: Feature = {
  icon: 'revise',
  title: 'Revision that sticks',
  text: 'Each note comes back just before you’d forget it. You recall it, explain it, or say how it connects to another.',
};

const connectExisting: Feature = {
  icon: 'connect',
  title: 'Your notes connect themselves',
  text: 'AI connects each of your notes to related ones, so what you know grows into a graph. See it in Connections. [[Links]] you made stay as they are.',
};

// The phone has no Connections screen.
const connectExistingPhone: Feature = {
  ...connectExisting,
  text: 'AI connects each of your notes to related ones, so what you know grows into a graph. Open a note to see its connections. [[Links]] you made stay as they are.',
};

const reviseExisting: Feature = {
  icon: 'revise',
  title: 'Revision asks more',
  text: 'As well as your flashcards, it asks you to recall a note, explain it, or say how it connects to another. Your due dates stay as they were.',
};

const capturePhone: Feature = {
  icon: 'capture',
  title: 'Capture from +',
  text: 'Tell Study AI what you want to remember, by typing or speaking, and it drafts the notes.',
};

export const copy = {
  email: 'alex@example.com',

  // The phone's sign-in line today is “Write notes, turn them into cards, and revise them at the right time.”
  phoneSignIn: 'Write down what you learn. Memory Lab connects it, and brings it back before you forget it.',
  skip: 'Skip setup',
  back: 'Back',

  phoneApp: { title: 'On your phone too.', text: 'Capture by voice and revise anywhere. Everything syncs.' },

  sync: {
    title: 'Getting your notes',
    count: '1,284',
    unit: 'items so far',
    phone: 'This happens once on each phone. Memory Lab opens once everything has arrived.',
  },

  welcome: {
    title: 'Welcome to Memory Lab',
    text: 'Write down what you learn. Memory Lab connects it to what you know, and brings it back before you forget it.',
    web: [
      {
        icon: 'capture',
        title: 'Capture in seconds',
        text: 'Write a note, or tell Study AI what you want to remember and it drafts the notes.',
      },
      connectNew,
      reviseNew,
    ] satisfies Feature[],
    phone: [capturePhone, connectNew, reviseNew] satisfies Feature[],
    button: 'Get started',
  },

  whatsNew: {
    title: 'Welcome to the new Memory Lab',
    text: 'Everything you had is here: 1,284 notes in 23 decks, with their tags and pages.',
    phoneText: 'Your 1,284 notes and 23 decks are on this phone, with their tags and pages.',
    web: [
      connectExisting,
      reviseExisting,
      {
        icon: 'capture',
        title: 'Study AI drafts notes for you',
        text: 'Tell it what you want to remember. Nothing is added to your notes until you save it.',
      },
    ] satisfies Feature[],
    phone: [connectExistingPhone, reviseExisting, capturePhone] satisfies Feature[],
    button: 'Continue',
  },

  mode: {
    title: 'How should AI file your new notes?',
    text: 'When you add a note, AI can choose its deck and add tags.',
    autopilot: { label: 'Autopilot', text: 'AI files your new notes in a deck and tags them for you.' },
    copilot: { label: 'Copilot', text: 'AI suggests a deck and tags for your new notes, and asks before adding them.' },
    example: {
      note: 'Present subjunctive',
      deck: 'Spanish verbs',
      tag: '#grammar',
      filed: 'Filed',
      add: 'Add',
      change: 'Change',
    },
    eitherWay: 'Either way, AI connects each new note to related ones, which is how your graph grows, and asks before merging two notes.',
    later: 'Your choice applies to notes you add from now on. You can change it in Settings at any time.',
    laterPhone: 'Your choice applies to notes you add from now on. You can change it in Profile at any time.',
    button: 'Continue',
  },

  decks: {
    title: 'What are you learning?',
    text: 'Each one becomes a deck for its notes. Pick a few, or add your own.',
    subjects: ['Languages', 'Biology', 'Medicine', 'History', 'Law', 'Programming', 'Maths', 'Psychology', 'Economics', 'Music'],
    picked: ['Spanish', 'Biology'],
    field: 'Add a subject',
    placeholder: 'Add your own, such as Organic chemistry',
    add: 'Add',
    button: (count: number) => (count === 0 ? 'Create decks' : `Create ${count} ${count === 1 ? 'deck' : 'decks'}`),
    later: 'I’ll add decks later',
  },

  reminder: {
    title: 'Revise a little every day',
    text: 'On days when notes are due, Memory Lab reminds you at the time you choose.',
    time: '8:00 am',
    notification: '12 notes are due for revision.',
    button: 'Remind me at 8:00 am',
    later: 'Not now',
    hint: 'You can change it in Profile at any time.',
  },

  // iOS writes these alerts. Only the microphone's second line is the app's own.
  system: {
    notifications: {
      title: '“Memory Lab” Would Like to Send You Notifications',
      text: 'Notifications may include alerts, sounds, and icon badges. These can be configured in Settings.',
      deny: 'Don’t Allow',
      allow: 'Allow',
    },
    microphone: {
      title: '“Memory Lab” Would Like to Access the Microphone',
      text: 'Memory Lab uses the microphone when you dictate a note.',
      deny: 'Don’t Allow',
      allow: 'Allow',
    },
  },
};
