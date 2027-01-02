// Every line of the new website, so the copy reads and changes in one place. The policy's text is the one online today.

const promise = 'Write down what you learn. Memory Lab connects it to what you know, and brings it back before you forget it.';

export const copy = {
  nav: { how: 'How it works', chats: 'Claude and ChatGPT', docs: 'Docs', signIn: 'Sign in', get: 'Get Memory Lab', menu: 'Menu' },
  get: { web: 'Open in your browser', ios: 'App Store', android: 'Google Play' },

  footer: {
    line: 'Capture it once. Remember it for good.',
    groups: [
      { title: 'Memory Lab', links: ['Get Memory Lab', 'What’s new', 'Docs', 'Sign in'] },
      { title: 'Save from anywhere', links: ['Chrome extension', 'Claude and ChatGPT'] },
      { title: 'Company', links: ['Contact us', 'Privacy policy', 'Terms of use'] },
    ],
    legal: '© 2026 Memory Lab',
  },

  home: {
    title: ['Capture it once.', 'Remember it for good.'],
    text: promise,
    hint: 'Free. Sign in with Apple, Google or an email link.',
    phoneHint: 'Free. On a computer, open memorylab.co in your browser.',

    year: {
      title: (times: string) => `One note comes back ${times} times in its first year`,
      text: 'The gap grows each time you remember it. These are the days the app picks for a note you rate Easy every time. Rate it Hard, and it comes back sooner.',
      written: { day: 'Day 0', kind: 'You write it', text: 'The Krebs cycle runs in the mitochondrial matrix and turns twice per glucose.' },
      kinds: { recall: 'Recall it', explain: 'Explain it', relate: 'Connect it', flashcard: 'Flashcard', cloze: 'Fill the blank' },
      asks: { recall: (title: string) => `${title}. What did you write?`, explain: (title: string) => `${title}. Explain it in your own words.` },
    },

    connect: {
      title: 'Your notes find each other',
      text: 'Soon after you save a note, AI compares it with the ones you already have and connects those that belong together. What you know grows into a graph, across subjects as well as within them.',
      points: [
        { title: 'Every connection says why', text: 'Choose a line in the graph to read what joins two notes.' },
        { title: '[[Links]] are your own', text: 'Type [[ in a note to link another yourself. AI never changes a link you made.' },
        { title: 'Remove one and it stays removed', text: 'AI won’t connect those two notes again. You still can.' },
      ],
      hint: 'This is the app’s own graph. Drag it, zoom it, or choose a line.',
    },

    revise: {
      title: 'Questions, not rereading',
      text: 'Revision asks for a note in a different way each time, so you practise finding the idea and not the wording.',
      points: [
        { title: 'Recall', text: 'Say what you wrote, then check.' },
        { title: 'Explain', text: 'Put it in your own words, aloud or in your head, then compare.' },
        { title: 'Connect', text: 'Once you know a note well, find it from another one it’s connected to.' },
      ],
      more: 'Flashcards and fill-the-blank cards you write are asked too. The schedule is FSRS, an open algorithm, and you choose how much you want to remember, from 80% to 95%.',
      hint: 'Try it. These are three example notes, and nothing is saved.',
    },

    ask: {
      title: 'Ask your own notes',
      text: 'Study AI answers from what you’ve written, and shows the notes it used.',
      points: [
        { title: 'It drafts, you decide', text: 'Tell it what you want to remember, and it writes the note. Nothing is added until you save it.' },
        { title: 'It can quiz you', text: 'Ask for a quiz on a note, a deck or a passage you’ve selected.' },
        { title: 'It tidies up when you ask', text: 'It lists every change first, and you can undo them after.' },
      ],
    },

    mode: {
      title: 'You choose how much AI does by itself',
      text: 'When you add a note, AI can choose its deck and add tags. You can switch at any time.',
      autopilot: { title: 'Autopilot', text: 'AI files your new notes in a deck and tags them for you.' },
      copilot: { title: 'Copilot', text: 'AI suggests a deck and tags for your new notes, and asks before adding them.' },
      either: 'Either way, AI connects each new note to related ones, and asks before merging two notes that say the same thing.',
    },

    together: {
      title: 'One library, at your desk and in your pocket',
      text: 'The web app and the phone app share one account. Write on one, revise on the other.',
      web: {
        title: 'On the web',
        points: ['Keep pages of longer notes, and draw notes out of them', 'See your whole graph, or one deck of it', 'Find anything with ⌘K', 'Keep Study AI open beside what you’re reading'],
      },
      phone: {
        title: 'On your phone',
        points: ['Say a note out loud, and your phone turns it into text', 'Write and revise with no connection. AI waits until you’re back', 'Get a reminder at the time you choose, on days when notes are due'],
      },
    },

    save: {
      title: 'Save it where you find it',
      text: 'A note saved from any of these lands in the same library, connects to the rest, and comes back like any other.',
      items: [
        { title: 'Chrome extension', text: 'Select text on a page, right-click and choose Save to MemoryLab. The side panel opens with a note drafted from it.', link: 'Get the extension' },
        { title: 'Claude', text: 'Say “add this to Memory Lab” in a chat. Ask what you’ve saved, and Claude finds it.', link: 'Add it to Claude' },
        { title: 'ChatGPT', text: 'The same, in ChatGPT. Add Memory Lab once and it’s there in your chats.', link: 'Add it to ChatGPT' },
      ],
    },

    questions: {
      title: 'Before you start',
      items: [
        { q: 'I already use Memory Lab. What happens to my notes?', a: 'They’re all there when you sign in, with their decks, tags, pages and due dates.', link: 'See what’s new' },
        { q: 'Do I have to make flashcards?', a: 'No. Every note can be asked as it is. Write cards when you want an exact question.' },
        { q: 'Does it work offline?', a: 'The phone app does: you can write and revise with no connection, and it syncs when you’re back. On the web you need a connection to open Memory Lab. If it drops while you’re working, your changes are kept and sent later. AI always needs a connection.' },
        { q: 'Who can see my notes?', a: 'We don’t sell personal information, and we don’t use your notes to train AI models. If you delete your account in Settings, your notes are deleted with it.', link: 'Read the privacy policy' },
      ],
    },

    close: { title: 'Start with one thing you learned today', text: 'It comes back tomorrow.' },
  },

  getPage: {
    title: 'Get Memory Lab',
    text: 'One account for all of it. Start on any of these, and your notes are on the others.',
    apps: [
      { id: 'web', title: 'On your computer', text: 'Nothing to install. Open memorylab.co in your browser and sign in.', button: 'Open in your browser' },
      { id: 'ios', title: 'iPhone and iPad', text: 'Dictate notes, revise offline and get a daily reminder.', button: 'App Store' },
      { id: 'android', title: 'Android', text: 'Dictate notes, revise offline and get a daily reminder.', button: 'Google Play' },
    ],
    signIn: 'Sign in with Apple, Google or an email link. If you’re new, that creates your account. There’s no password.',
    extension: {
      title: 'Add the Chrome extension',
      text: 'Save what you’re reading without leaving the page.',
      steps: [
        { title: 'Add it to Chrome', text: 'Then open its side panel and sign in with the account you use here.' },
        { title: 'Select what’s worth keeping', text: 'Right-click it and choose Save to MemoryLab.' },
        { title: 'Check the note and save it', text: 'AI drafts it in the side panel from the text you selected.' },
      ],
      fit: {
        title: 'How it fits with the new Memory Lab',
        text: 'The extension saves to the same account, so its notes connect and come back in the web and phone apps. It still has the look of the old Memory Lab. Connections made by AI, and questions about them, are in the apps and not in the extension.',
      },
      button: 'Add to Chrome',
    },
    chats: { title: 'Add it to Claude or ChatGPT', text: 'Save notes from a chat, and find what you’ve saved.', button: 'See how' },
  },

  connectors: {
    title: 'Use Memory Lab in Claude and ChatGPT',
    text: 'Say “add this to Memory Lab” and the chat saves a note to your library. Ask what you’ve saved, and it finds your notes.',
    address: { label: 'Memory Lab’s connector address', value: 'https://sync.memorylab.co/api/mcp', button: 'Copy address', hint: 'Add it once in each app, and sign in with your Memory Lab account.' },
    steps: {
      title: 'Add it in a few minutes',
      tabs: ['Claude', 'ChatGPT'],
      note: 'On a Team or Enterprise plan, an owner adds it first.',
      items: [
        { title: 'Open Plugins', text: 'In Claude, go to Settings, then Plugins.' },
        { title: 'Add a custom connector', text: 'Choose Add, then Add custom connector.' },
        { title: 'Paste the address', text: 'Paste the Memory Lab address from the top of this page.' },
        { title: 'Sign in to Memory Lab', text: 'If Claude asks, sign in with Apple, Google or an email link. If you’re new, this creates your account.' },
        { title: 'Start talking', text: 'Open a new chat and say “add this to Memory Lab”.' },
      ],
    },
    say: {
      title: 'Things to say',
      groups: [
        { title: 'To save', lines: ['Add this to Memory Lab.', 'Save the three main points as separate notes in Memory Lab.', 'Add this to my Biology deck in Memory Lab, with the link.'] },
        { title: 'To find', lines: ['What have I saved in Memory Lab about photosynthesis?', 'Find my Memory Lab notes on French verbs and quiz me.', 'Have I already saved something like this in Memory Lab?'] },
      ],
    },
    after: { title: 'What happens to a saved note', text: 'It’s a note like any other. AI connects it to what you already know, and it comes back for revision on the web and your phone.' },
    sees: {
      title: 'What the chat can see',
      text: 'When Claude or ChatGPT searches Memory Lab, up to 10 matching notes are sent to it: each one’s title, a short excerpt and its link. It can add notes, but it can’t change or delete the ones you have.',
      link: 'Read the privacy policy',
    },
  },

  whatsNew: {
    title: 'Memory Lab is a new app',
    text: 'We rebuilt it for the web and the phone together. Sign in with the same email address, and everything you had is there.',
    button: 'Open Memory Lab',
    same: {
      title: 'What stays the same',
      items: ['Your notes, decks, tags and pages', 'The date each note is next due', 'The [[links]] you made', 'Flashcards and fill-the-blank cards', 'The Chrome extension, and Claude and ChatGPT'],
    },
    fresh: {
      title: 'What’s new',
      items: [
        { title: 'Notes connect themselves', text: 'AI connects your notes to each other, the ones you already had included, and says why. See them all in Connections.' },
        { title: 'Revision asks more', text: 'It asks you to recall a note, explain it, or find it from another one it’s connected to, as well as asking your cards.' },
        { title: 'Study AI drafts notes', text: 'Tell it what you want to remember. Nothing is added to your notes until you save it.' },
        { title: 'Autopilot or Copilot', text: 'Choose whether AI files your new notes for you, or asks first.' },
        { title: 'A phone app', text: 'For iPhone, iPad and Android. Dictate notes, and revise with no connection.' },
      ],
    },
    moved: {
      title: 'What moved',
      rows: [
        { was: 'Discover', now: 'Home' },
        { was: 'AI Companion', now: 'Study AI, on every screen' },
        { was: 'Using Memory Lab as a guest', now: 'You sign in. Notes you wrote as a guest are offered to your account the first time you sign in on that browser.' },
      ],
    },
  },

  docs: {
    title: 'Docs',
    text: 'How each part of Memory Lab works, on the web and the phone.',
    groups: [
      {
        title: 'Start',
        items: [
          { title: 'Your first note', text: 'Write one, and see what happens to it.' },
          { title: 'Autopilot and Copilot', text: 'Choose how AI files your new notes.' },
          { title: 'Coming from the old Memory Lab', text: 'What stays, what’s new and what moved.' },
        ],
      },
      {
        title: 'Write',
        items: [
          { title: 'Notes', text: 'Titles, formatting, and writing by voice on the phone.' },
          { title: 'Pages', text: 'Keep longer writing, and draw notes out of it.' },
          { title: 'Decks, topics and tags', text: 'Group notes for revision, and find them again.' },
          { title: 'Flashcards and cloze cards', text: 'Ask an exact question, or blank out a word.' },
        ],
      },
      {
        title: 'Connect',
        items: [
          { title: 'Connections', text: 'How AI connects notes, and how to read the graph.' },
          { title: '[[Links]]', text: 'Link notes yourself, even to one you haven’t written.' },
          { title: 'Merging notes', text: 'What happens when two notes say the same thing.' },
        ],
      },
      {
        title: 'Revise',
        items: [
          { title: 'Revision', text: 'What a session asks, and how to rate your answer.' },
          { title: 'When notes come back', text: 'How the schedule works, and how to change it.' },
          { title: 'Reminders', text: 'By email from the web, or a notification on your phone.' },
        ],
      },
      {
        title: 'Study AI',
        items: [
          { title: 'Asking your notes', text: 'What it reads, and how it shows its sources.' },
          { title: 'Drafts and changes', text: 'Review what it writes before it’s saved.' },
          { title: 'Quizzes', text: 'Test yourself on a note, a deck or a selection.' },
        ],
      },
      {
        title: 'Save from anywhere',
        items: [
          { title: 'Chrome extension', text: 'Save from the page you’re reading.' },
          { title: 'Claude and ChatGPT', text: 'Save from a chat, and find what you’ve saved.' },
        ],
      },
    ],
  },

  article: {
    title: 'Revision',
    text: 'Revision brings each note back just before you’d forget it, asks you for it, and uses your answer to choose the next date.',
    start: {
      title: 'Start a session',
      text: 'Open Revise and pick the decks to include, or leave them all in. A session holds 10 notes unless you change it in Settings, and the rest wait for your next one.',
    },
    asks: {
      title: 'What it asks',
      text: 'Each note is asked one way per session, and the way it hasn’t been asked for longest comes first.',
      rows: [
        { kind: 'Note', text: 'You see the title. Recall what you wrote, then show it.' },
        { kind: 'Explain', text: 'You see the title. Explain it in your own words, aloud or in your head, then compare.' },
        { kind: 'Relate', text: 'You see another note and a question. The answer is the note that’s due. This comes once you’ve rated a note Easy twice in a row and it has a connection.' },
        { kind: 'Flashcard', text: 'You see the front of a card you wrote.' },
        { kind: 'Cloze', text: 'You see a sentence with words blanked out.' },
      ],
    },
    try: { title: 'Try one', text: 'This is the app’s own revision screen, on three example notes. Nothing is saved.' },
    rate: {
      title: 'Rate your answer',
      text: 'Each button shows when the note comes back if you press it.',
      items: [
        { name: 'Easy', text: 'You had it. The next gap is longer.' },
        { name: 'Hard', text: 'You had part of it, or it took a while. It comes back sooner.' },
        { name: 'Forgot', text: 'It comes back tomorrow. This button is off until you turn it on in Settings.' },
      ],
    },
    stop: { title: 'Take a note out', text: 'Open the card’s menu and choose Stop revising. The note stays in your library and its connections stay with it.' },
    keys: {
      title: 'Keys on the web',
      rows: [
        { key: 'Space', text: 'Show the answer' },
        { key: '1', text: 'Hard' },
        { key: '2', text: 'Easy' },
        { key: 'E', text: 'Edit the note' },
      ],
    },
    next: 'Next: When notes come back',
  },

  policy: {
    title: 'Privacy Policy',
    dates: 'Effective: November 14, 2025. Last updated: December 30, 2026.',
    intro: 'This Privacy Policy describes how Memory Lab ("Memory Lab", "we", "us", or "our") collects, uses, and protects personal information when you use our website, browser extensions, applications, and related services ("Services"), including Sowie.',
    contents: ['Information We Collect', 'How We Use Your Information', 'How We Share Personal Information', 'Data Storage and Security', 'Your Rights', 'Data Retention', 'Children’s Privacy', 'Sowie', 'Changes to This Policy', 'Contact Us'],
    section: {
      title: '1. Information We Collect',
      part: '1.1. Personal Information You Provide',
      account: {
        title: 'Account Information',
        text: 'When you create an account, we collect:',
        items: ['Email address (used for account login and revision reminders)', 'Display name (used solely for in-app personalisation)'],
        after: 'We use Google Firebase Authentication for both social login and email/password accounts. We do not store or have access to your password.',
      },
      content: {
        title: 'User Content',
        text: 'Content you add to the Service (notes, flashcards, cloze items, or other study materials) may include Personal Information if you choose to include it. This content is stored to provide the Service. This includes notes you save from Claude or ChatGPT (see Section 3.5).',
      },
    },
  },
};
