// The design's rules, what it waits for and the questions it leaves, shown above the pages on the board.

export const rules: { title: string; points: string[] }[] = [
  {
    title: 'What’s real on these pages',
    points: [
      'The app screens are the apps’ own, opened on an example library of 56 notes. Study AI’s answers and drafts in them were written for the picture, because no AI was called.',
      'The phone screens are the phone app’s code drawn in a browser, not on a phone. The built site should use captures from an iPhone and an Android phone.',
      'The days in “One note’s first year” come from the app’s scheduler, and the questions from its rules for what to ask, for a note rated Easy every time at the default settings.',
      'There are no testimonials, user counts or customer names.',
    ],
  },
  {
    title: 'Where the buttons go',
    points: [
      'On a computer the first button opens the web app. On a phone the two stores come first, because v2’s screens are built for a computer.',
      'Sign in opens the app’s own sign-in page. Today’s sign-in window on the website goes.',
      '“Try as a guest” and “no account needed” go. v2 has no guests.',
      'The store buttons become Apple’s and Google’s official badges when it’s built.',
    ],
  },
  {
    title: 'v1’s Chrome extension',
    points: [
      'It stays on offer. It saves to the same account, so its notes connect and come back in v2.',
      'Get Memory Lab says plainly that it still looks like the old Memory Lab, and that AI’s connections and the questions on them aren’t in it.',
    ],
  },
  {
    title: 'Recommended for the demos (#354)',
    points: [
      'Run two live demos on v2’s own components, the graph and the revision card, and use captures of the real apps for the rest. Then v1’s copy and the packages only it uses leave the website.',
      'This board already runs both without v2’s storage worker. The graph needs only a list of notes and connections. The revision session needs a small stand-in that hands it three notes.',
      'Two things to do in the build. First, take the revision card out of its session: the session listens for Space on the whole page, which would stop it scrolling, and brings the note editor and Study AI with it, about 370 KB of compressed JavaScript. The graph with React is about 90 KB.',
      'Second, lay both out for a phone’s width, which this board does with a few overrides.',
      'Note creation, the progress chart, the old spaced repetition slider and the flashcard and cloze demos become captures.',
    ],
  },
  {
    title: 'What the copy waits for',
    points: [
      'Notes connecting themselves: the knowledge graph is off in production until the switch (#385), and existing notes are connected in the switch (#377).',
      'Copilot asking before it adds a deck and tags on the web (#442), and the phone offering to merge a repeated note (#409).',
      'The App Store and Google Play listings (#78).',
      'So the site goes live with the switch (#196), not before it.',
    ],
  },
  {
    title: 'Docs and old addresses',
    points: [
      'S6 is written in full as the model. The other articles have a title and one line here, and their text is written in the build.',
      'Every old docs address keeps working. create-note goes to Notes, link-notes to [[Links]], revise to Revision, spaced-repetition to When notes come back, flashcards and cloze to Flashcards and cloze cards, revision-reminders to Reminders, topics, decks and tags to Decks, topics and tags, ai-companion to Asking your notes, and progress to the docs’ index. Connections keeps its address.',
      'The privacy policy and the terms keep their text. Both need reading against v2 before launch. The terms describe paid plans and don’t mention a phone app. The privacy policy describes passwords, which v2 doesn’t have, and says no cookies are used, while the website loads Google Analytics.',
    ],
  },
  {
    title: 'Look',
    points: [
      'The site uses v2’s colours, type, buttons and cards, so opening the app feels like the next page.',
      'It has light and dark, following the device, as both apps do. Today’s site has only light.',
      'The headline is the phone app’s sign-in line, and the text under it is onboarding’s, so the site, the stores and the apps say the same thing.',
    ],
  },
];

export const questions: string[] = [
  'Is v2 free at launch? The pages say “Free”, as today’s site does, but the terms describe paid plans.',
  'Today’s site says “Used by language learners, professionals, and students from” Microsoft, the University of Melbourne, RMIT and ACU, with their logos. I left it out because nothing in the repositories backs it. Should it stay out?',
  'Are two live demos and captures for the rest right for #354, as recommended below?',
];
