import { createDocument, createNote, getDocument, storePull, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { WRITE_TOOLS } from '../agent/tools';
import extensionThread from '../agent/test/extensionThread.json';
import { completionReply, fakeAiEndpoint, finishingReply, generatingReply, streamReply } from '../agent/test/fakeAiEndpoint';
import { AuthProvider } from '../auth/AuthProvider';
import { ToastProvider } from '../components/Toast';
import { contentApiUrl } from '../auth/config';
import { routes } from '../routes';
import { StorageProvider } from '../storage/StorageProvider';
import { FakeFirebase } from '../test/fakeFirebase';
import { testAuthServices } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

const STREAM = '/ai/completion/stream';
const COMPLETION = '/ai/completion';

let ai: ReturnType<typeof fakeAiEndpoint>;

// The panel and the agent load when the panel first opens; compiling them once here keeps that out of each test's time.
beforeAll(async () => {
  await Promise.all([import('./StudyAiPanel'), import('./session')]);
}, 60_000);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function signedInId(firebase: FakeFirebase): string {
  let id = '';
  firebase.onUserChanged((user) => (id = user?.id ?? ''))();
  return id;
}

function openApp(path: string, seed: (db: Database, userId: string) => void = () => {}) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  const userId = signedInId(firebase);
  ai = fakeAiEndpoint(contentApiUrl, (token) => firebase.verifyIdToken(token)?.id === userId);
  const { db, storage, hold, holdReads, refuseNext } = testStorage();
  seed(db, userId);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <StrictMode>
      <StorageProvider storage={storage}>
        <ToastProvider>
          <AuthProvider services={testAuthServices(firebase)}>
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </StorageProvider>
    </StrictMode>,
  );
  return { db, userId, router, hold, holdReads, refuseNext };
}

const panel = () => screen.getByRole('complementary', { name: 'Study AI' });

async function openStudyAi(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Open Study AI' }));
  await screen.findByRole('textbox', { name: 'Ask Study AI' });
  return panel();
}

async function ask(user: ReturnType<typeof userEvent.setup>, question: string) {
  const box = within(panel()).getByRole('textbox', { name: 'Ask Study AI' });
  // The agent loads when the panel first opens, and the first load compiles LangChain.
  await waitFor(() => expect(box).toBeEnabled(), { timeout: 15_000 });
  await user.type(box, question);
  await user.click(within(panel()).getByRole('button', { name: 'Send' }));
}

const lastSent = () => ai.sent.filter((request) => request.path === STREAM).at(-1)!;
const lastUserMessage = () => lastSent().body.messages.filter((message) => message.role === 'user').at(-1)!.content!;

function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
}

function selectText(element: Element, text: string) {
  const node = [...element.querySelectorAll('*'), element]
    .flatMap((el) => [...el.childNodes])
    .find((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.includes(text))!;
  const start = node.textContent!.indexOf(text);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + text.length);
  act(() => {
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
}

describe('asking about what is on screen', () => {
  it('sends the note as the editor shows it, before the edit is saved', async () => {
    openApp('/notes/mito', (db, userId) => {
      createNote(db, userId, 'etc', { title: 'Electron transport chain', content: 'Pumps protons.', tags: [], topicId: null });
      createNote(db, userId, 'mito', { title: 'Mitochondria', content: 'Cristae fold.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    await within(editor).findByText('Cristae fold.');

    ai.reply(STREAM, streamReply({ content: 'Noted.' }));
    await user.click(editor);
    // jsdom lays out no text, so the caret is put at the end of the note as a click there would.
    getSelection()!.selectAllChildren(editor.lastElementChild ?? editor);
    getSelection()!.collapseToEnd();
    await user.keyboard(' Matrix holds DNA.');
    await ask(user, 'What does the matrix hold?');

    await within(panel()).findByText('Noted.');
    expect(lastUserMessage()).toContain('Cristae fold. Matrix holds DNA.');
  });

  it('sends the open note and the notes it links to with the question, and shows the answer', async () => {
    openApp('/notes/mito', (db, userId) => {
      createNote(db, userId, 'etc', { title: 'Electron transport chain', content: 'Pumps protons.', tags: [], topicId: null });
      createNote(db, userId, 'mito', {
        title: 'Mitochondria — structure',
        content: 'The inner membrane folds into cristae. See [[etc|the chain]].',
        tags: [],
        topicId: null,
      });
    });
    const user = userEvent.setup();
    await openStudyAi(user);

    expect(await within(panel()).findByText(/and 1 linked note/)).toHaveTextContent('Reading Mitochondria — structure and 1 linked note');
    ai.reply(STREAM, streamReply({ content: ['More membrane ', 'holds more chains.'] }));
    await ask(user, 'Why do cristae matter?');

    expect(await within(panel()).findByText('More membrane holds more chains.')).toBeInTheDocument();
    expect(within(screen.getByRole('log', { name: 'Conversation' })).getByText('Why do cristae matter?')).toBeInTheDocument();
    const sent = lastUserMessage();
    expect(sent).toMatch(/^Why do cristae matter\?/);
    expect(sent).toContain('[Mitochondria — structure] (note, id: mito)');
    expect(sent).toContain('The inner membrane folds into cristae.');
    expect(sent).toContain('[Electron transport chain] (note, id: etc)');
    expect(sent).toContain('Pumps protons.');
  });

  it('sends the open deck by its name and id', async () => {
    openApp('/decks/bio', (db, userId) => {
      createDocument(db, { id: 'bio', userId, contentType: 'deck', title: 'Cell Biology' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    expect(await within(panel()).findByText(/Reading/)).toHaveTextContent('Reading Cell Biology');

    ai.reply(STREAM, streamReply({ content: 'It has 3 notes.' }));
    await ask(user, 'What is in this deck?');

    await within(panel()).findByText('It has 3 notes.');
    expect(lastUserMessage()).toContain('[Cell Biology] (deck, id: bio)');
  });

  it('sends the page as its editor shows it, line breaks kept, before the edit is saved', async () => {
    openApp('/pages/verbs', (db, userId) => {
      createDocument(db, {
        id: 'verbs',
        userId,
        contentType: 'page',
        title: 'Verbs',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ser' }, { type: 'hardBreak' }, { type: 'text', text: 'estar' }] }],
        },
      });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Page' });
    await within(editor).findByText(/estar/);

    ai.reply(STREAM, streamReply({ content: 'Both mean to be.' }));
    await user.click(editor);
    // jsdom lays out no text, so the caret is put at the end of the page as a click there would.
    getSelection()!.selectAllChildren(editor.lastElementChild ?? editor);
    getSelection()!.collapseToEnd();
    await user.keyboard(' y haber');
    await ask(user, 'What do these mean?');

    await within(panel()).findByText('Both mean to be.');
    expect(lastUserMessage()).toContain('ser\nestar y haber');
  });

  it("sends the open page's text", async () => {
    openApp('/pages/week3', (db, userId) => {
      createDocument(db, {
        id: 'week3',
        userId,
        contentType: 'page',
        title: 'Week 3 — Energy',
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ATP synthase spins.' }] }] },
      });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    expect(await within(panel()).findByText(/Reading/)).toHaveTextContent('Reading Week 3 — Energy');

    ai.reply(STREAM, streamReply({ content: 'It turns like a rotor.' }));
    await ask(user, 'How does it make ATP?');

    await within(panel()).findByText('It turns like a rotor.');
    expect(lastUserMessage()).toContain('[Week 3 — Energy] (page, id: week3)');
    expect(lastUserMessage()).toContain('ATP synthase spins.');
  });

  it('sends no context from a screen that shows no note, deck or page', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);

    ai.reply(STREAM, streamReply({ content: 'Hello.' }));
    await ask(user, 'Hi');

    await within(panel()).findByText('Hello.');
    expect(lastUserMessage()).toBe('Hi');
    expect(within(panel()).queryByText(/Reading/)).not.toBeInTheDocument();
  });
});

describe('explaining a selection', () => {
  it('forgets a selection once another screen opens', async () => {
    const { router } = openApp('/notes/energy', (db, userId) => {
      createNote(db, userId, 'energy', { title: 'Week 3 — Energy', content: 'ATP synthase spins.', tags: [], topicId: null });
      createDocument(db, { id: 'bio', userId, contentType: 'deck', title: 'Cell Biology' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    await within(editor).findByText(/ATP synthase/);
    selectText(editor, 'synthase spins');
    expect(await within(panel()).findByRole('button', { name: 'Explain the selection' })).toBeInTheDocument();

    await act(() => router.navigate('/decks/bio'));

    expect(await within(panel()).findByText(/Reading/)).toHaveTextContent('Reading Cell Biology');
    expect(within(panel()).queryByRole('button', { name: 'Explain the selection' })).not.toBeInTheDocument();
  });

  it('leaves the open thread as it was when an explanation is stopped before its thread is made', async () => {
    const { hold } = openApp('/notes/energy', (db, userId) => {
      createNote(db, userId, 'energy', { title: 'Week 3 — Energy', content: 'ATP synthase spins.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'Hello.' }));
    await ask(user, 'Hi');
    await within(panel()).findByText('Hello.');
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    selectText(editor, 'synthase spins');

    const release = hold();
    await user.click(await within(panel()).findByRole('button', { name: 'Explain the selection' }));
    await user.click(within(panel()).getByRole('button', { name: 'Stop' }));
    release();

    await within(panel()).findByRole('button', { name: 'Send' });
    expect(within(panel()).getByText('Hello.')).toBeInTheDocument();
    expect(within(panel()).queryByRole('radiogroup', { name: 'Explanation level' })).not.toBeInTheDocument();
  });

  it('explains the text selected in the note, and explains it again more simply', async () => {
    openApp('/notes/energy', (db, userId) => {
      createNote(db, userId, 'energy', {
        title: 'Week 3 — Energy',
        content: 'ATP synthase lets them flow back and uses that flow to make ATP.',
        tags: [],
        topicId: null,
      });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    await within(editor).findByText(/ATP synthase/);
    selectText(editor, 'uses that flow to make ATP');

    ai.reply(STREAM, streamReply({ content: 'Protons flow back through it.' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Explain the selection' }));

    const quote = within(panel()).getByRole('figure');
    expect(quote).toHaveTextContent('Selected in Week 3 — Energy');
    expect(quote).toHaveTextContent('uses that flow to make ATP');
    await within(panel()).findByText('Protons flow back through it.');
    expect(lastUserMessage()).toContain('uses that flow to make ATP');
    expect(lastUserMessage()).toContain('[Week 3 — Energy] (note, id: energy)');
    expect(within(panel()).getByRole('radio', { name: 'Standard' })).toBeChecked();

    ai.reply(STREAM, streamReply({ content: 'Think of a dam.' }));
    await user.click(within(panel()).getByRole('radio', { name: 'Simpler' }));

    await within(panel()).findByText('Think of a dam.');
    expect(lastUserMessage()).toMatch(/simpl/i);
    expect(within(panel()).getByRole('radio', { name: 'Simpler' })).toBeChecked();
  });
});

describe('while it works', () => {
  it('shows each step and the answer as it is written, and Stop keeps what is written', async () => {
    openApp('/', (db, userId) => {
      createNote(db, userId, 'krebs', { title: 'Krebs cycle', content: 'In the matrix.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);

    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'search_notes', arguments: '{"query":"krebs"}' }] }));
    ai.reply(STREAM, generatingReply('They are two stages'));
    await ask(user, 'Krebs cycle or the chain?');

    expect(await within(panel()).findByText('They are two stages')).toBeInTheDocument();
    const working = within(panel()).getByRole('status');
    expect(working).toHaveTextContent('Searched your notes');
    expect(working).toHaveTextContent('Writing the answer');
    expect(within(panel()).getByRole('textbox', { name: 'Ask Study AI' })).toBeInTheDocument();
    expect(within(panel()).getByText('Stop keeps what’s written so far.')).toBeInTheDocument();

    await user.click(within(panel()).getByRole('button', { name: 'Stop' }));

    await waitFor(() => expect(lastSent().signal?.aborted).toBe(true));
    expect(within(panel()).getByText('They are two stages')).toBeInTheDocument();
    expect(within(panel()).queryByRole('status')).not.toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });
});

describe('answers', () => {
  it('shows a web link in an answer as plain text, without its address', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);

    ai.reply(STREAM, streamReply({ content: 'See [the MDN guide](https://developer.mozilla.org/en-US/) or https://example.com/atp for **more**.' }));
    await ask(user, 'Where can I read more?');

    const answer = (await within(panel()).findByText(/the MDN guide/)).closest('p')!;
    expect(answer).toHaveTextContent('See the MDN guide or for more.');
    expect(within(panel()).queryAllByRole('link').filter((link) => /^https?:/.test(link.getAttribute('href') ?? ''))).toEqual([]);
    expect(panel()).not.toHaveTextContent('example.com');
    expect(panel()).not.toHaveTextContent('developer.mozilla.org');
    expect(within(answer).getByText('more').tagName).toBe('STRONG');
  });
});

describe('code in an answer', () => {
  it('keeps its indentation', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);

    ai.reply(STREAM, streamReply({ content: 'Like this:\n\n```python\nif ready:\n    if  done:\n        stop()\n```' }));
    await ask(user, 'Show me nested ifs');

    const code = await within(panel()).findByText(/if ready/);
    expect(code.textContent).toBe('if ready:\n    if  done:\n        stop()\n');
  });
});

describe('while a question is on its way', () => {
  it('takes no second question until the first is sent', async () => {
    const { hold } = openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    const release = hold();

    ai.reply(STREAM, streamReply({ content: 'First answer.' }));
    await ask(user, 'First');

    expect(within(panel()).queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
    await user.type(within(panel()).getByRole('textbox', { name: 'Ask Study AI' }), 'Second{Enter}');
    release();

    await within(panel()).findByText('First answer.');
    expect(ai.sent.filter((request) => request.path === STREAM)).toHaveLength(1);
  });

  it('starts no thread for a question cancelled while the screen was being read', async () => {
    const { holdReads } = openApp('/notes/mito', (db, userId) => {
      createNote(db, userId, 'mito', { title: 'Mitochondria', content: 'Cristae.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    await within(panel()).findByText(/Reading/);
    const release = holdReads('getDocument');
    await ask(user, 'First');

    await user.click(within(panel()).getByRole('button', { name: 'Stop' }));
    release();

    await within(panel()).findByRole('button', { name: 'Send' });
    await user.click(within(panel()).getByRole('button', { name: 'New thread', expanded: false }));
    expect(await screen.findByRole('menuitem', { name: 'No earlier threads' })).toBeInTheDocument();
    expect(ai.sent.filter((request) => request.path === STREAM)).toHaveLength(0);
  });

  it('still shows the question it asked when a message sent instead is stopped before it goes', async () => {
    const { holdReads } = openApp('/notes/mito', (db, userId) => {
      createNote(db, userId, 'mito', { title: 'Mitochondria', content: 'Cristae.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    await ask(user, 'File my note');
    await within(panel()).findByText('Which deck?');

    const release = holdReads('getDocument');
    await ask(user, 'Never mind');
    await user.click(within(panel()).getByRole('button', { name: 'Stop' }));
    release();

    await within(panel()).findByRole('button', { name: 'Send' });
    expect(within(panel()).getByText('Which deck?')).toBeInTheDocument();
    expect(within(panel()).getByRole('textbox', { name: 'Your answer' })).toBeEnabled();
  });

  it("keeps a message typed before a cancelled one has finished, and sends it once it has", async () => {
    const { hold } = openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    const release = hold();
    await ask(user, 'First');
    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));

    const box = within(panel()).getByRole('textbox', { name: 'Ask Study AI' });
    await user.type(box, 'Second{Enter}');
    expect(box).toHaveValue('Second');
    release();

    ai.reply(STREAM, streamReply({ content: 'Second answer.' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Send' }));
    await within(panel()).findByText('Second answer.');
    expect(lastSent().body.messages).toEqual([{ role: 'user', content: 'Second' }]);
  });

  it('starts no thread for a question cancelled while its thread was being made', async () => {
    const { hold } = openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    const release = hold();
    await ask(user, 'First');

    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));
    release();

    expect(within(panel()).queryByText('First')).not.toBeInTheDocument();
    await user.click(await within(panel()).findByRole('button', { name: 'New thread', expanded: false }));
    expect(await screen.findByRole('menuitem', { name: 'No earlier threads' })).toBeInTheDocument();
    expect(ai.sent.filter((request) => request.path === STREAM)).toHaveLength(0);
  });

  it('shows an answer once when Stop is pressed after it was finished and saved', async () => {
    const { holdReads } = openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    const { reply, finish } = finishingReply('Final answer.');
    ai.reply(STREAM, reply);
    await ask(user, 'Question');
    await within(panel()).findByText('Final answer.');

    // On a screen with nothing to read, the thread's history is the next document read once the answer is saved.
    const release = holdReads('getDocument');
    finish();
    await waitFor(() => expect(release.waiting()).toBeGreaterThan(0));
    await user.click(within(panel()).getByRole('button', { name: 'Stop' }));
    release();

    await within(panel()).findByRole('button', { name: 'Send' });
    expect(within(panel()).getAllByText('Final answer.')).toHaveLength(1);
  });

  it('stops the answer it was writing when the panel closes', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, generatingReply('Mitochondria make'));
    await ask(user, 'What do mitochondria do?');
    await within(panel()).findByText('Mitochondria make');

    await user.click(within(panel()).getByRole('button', { name: 'Close Study AI' }));

    await waitFor(() => expect(lastSent().signal?.aborted).toBe(true));
  });
});

describe('a quiz in the panel', () => {
  it("keeps each answer's feedback, with the right answer, once the next question is asked", async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    const question = (text: string) => completionReply(JSON.stringify({ question: text, choices: ['ATP', 'DNA'], correctAnswer: 'ATP' }));
    ai.reply(COMPLETION, completionReply('Quiz'));
    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'start_quiz', arguments: '{"topic":"Cells","total":2}' }] }));
    ai.reply(COMPLETION, question('What do mitochondria make?'));
    await ask(user, 'Quiz me on cells');

    await within(panel()).findByText('What do mitochondria make?');
    ai.reply(STREAM, streamReply({ content: 'Incorrect. They make ATP.' }));
    ai.reply(COMPLETION, question('What powers the cell?'));
    await user.click(within(panel()).getByRole('button', { name: 'DNA' }));

    await within(panel()).findByText('What powers the cell?');
    const log = screen.getByRole('log', { name: 'Conversation' });
    expect(within(log).getByText('Incorrect. They make ATP.')).toBeInTheDocument();
    expect(log).toHaveTextContent(/What do mitochondria make\?.*DNA.*ATP/);

    ai.reply(STREAM, streamReply({ content: 'Correct!' }));
    ai.reply(STREAM, streamReply({ content: 'You got 1 out of 2.' }));
    await user.click(within(panel()).getByRole('button', { name: 'ATP' }));

    await within(panel()).findByText('You got 1 out of 2.');
    const finished = screen.getByRole('log', { name: 'Conversation' });
    expect(within(finished).getByText('Incorrect. They make ATP.')).toBeInTheDocument();
    expect(within(finished).getAllByText('Correct!')).toHaveLength(1);
    expect(finished).toHaveTextContent(/Correct!.*You got 1 out of 2\./);
  });
});

describe('a question it asks', () => {
  it('shows the question, and carries on with the answer', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);

    ai.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'ask_user', arguments: '{"question":"Which deck?"}' }] }));
    await ask(user, 'File my note');

    expect(await within(panel()).findByText('Which deck?')).toBeInTheDocument();
    ai.reply(STREAM, streamReply({ content: 'Filed in Cell Biology.' }));
    await user.type(within(panel()).getByRole('textbox', { name: 'Your answer' }), 'Cell Biology');
    await user.click(within(panel()).getByRole('button', { name: 'Answer' }));

    expect(await within(panel()).findByText('Filed in Cell Biology.')).toBeInTheDocument();
    expect(lastSent().body.messages).toContainEqual({ role: 'user', content: '[Clarification: "Which deck?" → "Cell Biology"]' });
  });
});

describe('threads', () => {
  it('names a new thread from its first message, and opens earlier threads from the thread title', async () => {
    openApp('/', (db, userId) => {
      storePull(db, userId, [{ ...extensionThread, userId, _deleted: false, serverEtag: '"1"' }], { token: 'save-1' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);

    ai.reply(COMPLETION, completionReply('Cristae and ATP'));
    ai.reply(STREAM, streamReply({ content: 'More membrane.' }));
    await ask(user, 'Why do cristae matter?');
    await within(panel()).findByText('More membrane.');
    const title = await within(panel()).findByRole('button', { name: 'Cristae and ATP' });

    await user.click(title);
    const threads = await screen.findByRole('menu');
    expect(within(threads).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Cristae and ATP'),
      expect.stringContaining('Azure chat'),
    ]);
    await user.click(within(threads).getByRole('menuitem', { name: /Azure chat/ }));

    expect(await within(panel()).findByText('Azure VMs are virtual machines.')).toBeInTheDocument();
    expect(within(panel()).getByText('What are Azure VMs?')).toBeInTheDocument();
    expect(within(panel()).queryByText('More membrane.')).not.toBeInTheDocument();

    ai.reply(STREAM, streamReply({ content: 'They run in Azure.' }));
    await ask(user, 'Where do they run?');
    await within(panel()).findByText('They run in Azure.');
    expect(lastSent().body.messages.map((message) => message.content)).toContain('Azure VMs are virtual machines.');
  });

  it('starts a new thread', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'Hello.' }));
    await ask(user, 'Hi');
    await within(panel()).findByText('Hello.');

    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));

    expect(within(panel()).queryByText('Hello.')).not.toBeInTheDocument();
    ai.reply(STREAM, streamReply({ content: 'Fresh.' }));
    await ask(user, 'Again');
    await within(panel()).findByText('Fresh.');
    expect(lastSent().body.messages).toEqual([{ role: 'user', content: 'Again' }]);
  });
});

describe('offline', () => {
  it('is off while offline, and still opens earlier threads to read', async () => {
    openApp('/', (db, userId) => {
      storePull(db, userId, [{ ...extensionThread, userId, _deleted: false, serverEtag: '"1"' }], { token: 'save-1' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);

    goOffline();

    expect(within(panel()).getByRole('heading', { name: 'Study AI needs a connection' })).toBeInTheDocument();
    const box = within(panel()).getByRole('textbox', { name: 'Ask Study AI' });
    expect(box).toBeDisabled();
    expect(box).toHaveAttribute('placeholder', 'Study AI is offline');
    expect(within(panel()).getByRole('button', { name: 'Send' })).toBeDisabled();

    await user.click(await within(panel()).findByRole('button', { name: /Azure chat/ }));
    expect(await within(panel()).findByText('Azure VMs are virtual machines.')).toBeInTheDocument();
    expect(within(panel()).getByRole('textbox', { name: 'Ask Study AI' })).toBeDisabled();
  });

  it('ends a request in flight cleanly when the connection drops, keeping what was written', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, generatingReply('Mitochondria make'));
    await ask(user, 'What do mitochondria do?');
    await within(panel()).findByText('Mitochondria make');

    goOffline();

    await waitFor(() => expect(lastSent().signal?.aborted).toBe(true));
    expect(within(panel()).queryByRole('status')).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(panel()).getByText('Mitochondria make')).toBeInTheDocument();
    expect(within(panel()).getByRole('heading', { name: 'Study AI needs a connection' })).toBeInTheDocument();
  });
});

describe('changes it proposes', () => {
  const toolCalls = (...calls: [string, Record<string, unknown>][]) =>
    streamReply({ toolCalls: calls.map(([name, args], i) => ({ id: `call_${i + 1}`, name, arguments: JSON.stringify(args) })) });

  const seedSleep = (db: Database, userId: string) => {
    createDocument(db, { id: 'rest', userId, contentType: 'deck', title: 'Rest' });
    createNote(db, userId, 'sleep', { title: 'Sleep', content: 'Stages of sleep.', tags: ['brain'], topicId: null, isArchived: false });
    createNote(db, userId, 'naps', { title: 'Naps', content: 'Short sleep.', tags: [], topicId: null, isArchived: false });
  };

  const card = (name: string | RegExp) => within(panel()).findByRole('group', { name });
  const toolAnswers = () => lastSent().body.messages.filter((message) => message.role === 'tool').map((message) => message.content);
  const notesTitled = (db: Database, userId: string, title: string) =>
    db
      .select()
      .from(content)
      .all()
      .filter((row) => row.userId === userId && row.document.title === title && !row.deleted);

  it("shows the turn's changes in one card, changes nothing until Apply, then applies them all", async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['move_note', { noteIds: ['sleep'], deckId: 'rest' }], ['update_note', { id: 'naps', addTags: ['rest'] }]));
    await ask(user, 'Tidy up my sleep notes');

    const review = await card('2 changes to review');
    expect(review).toHaveTextContent('Move 1 note to Rest');
    expect(review).toHaveTextContent('Edit Naps');
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ topicId: null });

    ai.reply(STREAM, streamReply({ content: 'Done.' }));
    await user.click(within(review).getByRole('button', { name: 'Apply 2 changes' }));

    await within(panel()).findByText('Done.');
    expect(await card('2 changes applied')).toBeInTheDocument();
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ topicId: 'rest' });
    expect(getDocument(db, userId, 'naps')).toMatchObject({ tags: ['rest'] });
  });

  it('applies only the changes left ticked, with the new note as edited', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.' }], ['archive_note', { id: 'naps' }]));
    await ask(user, 'Add a note on spindles and archive naps');
    const review = await card('2 changes to review');

    await user.click(within(review).getByRole('button', { name: 'Edit' }));
    await user.click(within(review).getByRole('checkbox', { name: 'Archive Naps' }));
    const title = within(review).getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Sleep spindles');
    ai.reply(STREAM, streamReply({ content: 'Added.' }));
    await user.click(within(review).getByRole('button', { name: 'Apply 1 change' }));

    await within(panel()).findByText('Added.');
    expect(notesTitled(db, userId, 'Sleep spindles')).toHaveLength(1);
    expect(notesTitled(db, userId, 'Spindles')).toHaveLength(0);
    expect(toolAnswers()).toEqual([expect.stringContaining('Sleep spindles'), 'User declined.']);
    expect(getDocument(db, userId, 'naps')).toMatchObject({ isArchived: false });
  });

  it('applies nothing on Cancel, and tells Study AI each change was declined', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['archive_note', { id: 'sleep' }], ['archive_note', { id: 'naps' }]));
    await ask(user, 'Archive my sleep notes');
    const review = await card('2 changes to review');

    ai.reply(STREAM, streamReply({ content: 'Left as they are.' }));
    await user.click(within(review).getByRole('button', { name: 'Cancel' }));

    await within(panel()).findByText('Left as they are.');
    expect(await card('Changes cancelled')).toBeInTheDocument();
    expect(toolAnswers()).toEqual(['User declined.', 'User declined.']);
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ isArchived: false });
  });

  it('applies a change once when Apply is clicked twice', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.' }]));
    await ask(user, 'Add a note on spindles');
    const review = await card('1 change to review');

    ai.reply(STREAM, streamReply({ content: 'Added.' }));
    await user.dblClick(within(review).getByRole('button', { name: 'Apply 1 change' }));

    await within(panel()).findByText('Added.');
    expect(notesTitled(db, userId, 'Spindles')).toHaveLength(1);
  });

  it('undoes the whole batch with Undo', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['move_note', { noteIds: ['sleep'], deckId: 'rest' }], ['update_note', { id: 'naps', title: 'Power naps' }]));
    await ask(user, 'Tidy up my sleep notes');
    ai.reply(STREAM, streamReply({ content: 'Done.' }));
    await user.click(within(await card('2 changes to review')).getByRole('button', { name: 'Apply 2 changes' }));
    const applied = await card('2 changes applied');

    await user.click(within(applied).getByRole('button', { name: 'Undo' }));

    expect(await card('Changes undone')).toBeInTheDocument();
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ topicId: null });
    expect(getDocument(db, userId, 'naps')).toMatchObject({ title: 'Naps' });
  });

  it('leaves an edit made since in place on Undo, and says so', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(
      STREAM,
      toolCalls(['update_note', { id: 'sleep', title: 'Sleep stages', addTags: ['rest'] }], ['update_note', { id: 'naps', title: 'Power naps' }]),
    );
    await ask(user, 'Rename my sleep notes');
    ai.reply(STREAM, streamReply({ content: 'Done.' }));
    await user.click(within(await card('2 changes to review')).getByRole('button', { name: 'Apply 2 changes' }));
    const applied = await card('2 changes applied');
    // As another tab would.
    updateDocument(db, userId, 'sleep', { title: 'Sleep, renamed by hand' });

    await user.click(within(applied).getByRole('button', { name: 'Undo' }));

    expect(await card('Changes undone')).toHaveTextContent('1 item changed since');
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ title: 'Sleep, renamed by hand', tags: ['brain'] });
    expect(getDocument(db, userId, 'naps')).toMatchObject({ title: 'Naps' });
  });

  it("says when an approved change wasn't made", async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: 'rest' }], ['archive_note', { id: 'naps' }]));
    await ask(user, 'Add a note on spindles and archive naps');
    const review = await card('2 changes to review');
    // As another tab would.
    updateDocument(db, userId, 'rest', { _deleted: true });

    ai.reply(STREAM, streamReply({ content: 'The deck is gone.' }));
    await user.click(within(review).getByRole('button', { name: 'Apply 2 changes' }));

    const applied = await card('1 change applied');
    expect(applied).toHaveTextContent('1 change wasn’t made.');
    expect(applied).toHaveTextContent('Archive Naps');
    expect(applied).not.toHaveTextContent('Create note Spindles');
  });

  it('says nothing was changed when the changes could not be saved', async () => {
    const { db, userId, refuseNext } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['archive_note', { id: 'sleep' }]));
    await ask(user, 'Archive sleep');
    refuseNext('applyStudyAiChanges');

    ai.reply(STREAM, streamReply({ content: 'That failed.' }));
    await user.click(within(await card('1 change to review')).getByRole('button', { name: 'Apply 1 change' }));

    expect(await card('Changes not applied')).toHaveTextContent('Nothing was changed.');
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ isArchived: false });
  });

  it('shows a card for each write tool it offers Study AI', async () => {
    openApp('/', (db, userId) => {
      seedSleep(db, userId);
      createDocument(db, { id: 'health', userId, contentType: 'topic', title: 'Health' });
    });
    const examples: Record<string, [Record<string, unknown>, string]> = {
      create_note: [{ title: 'Spindles', content: 'Bursts.', deckId: 'rest' }, 'Create note Spindles in Rest'],
      update_note: [{ id: 'sleep', title: 'Sleep stages' }, 'Edit SleepRename to “Sleep stages”'],
      move_note: [{ noteIds: ['sleep'], deckId: 'rest' }, 'Move 1 note to Rest'],
      bulk_update_notes: [{ noteIds: ['sleep', 'naps'], addTags: ['rest'] }, 'Change 2 notes: add #rest'],
      archive_note: [{ id: 'sleep' }, 'Archive Sleep'],
      delete_note: [{ id: 'sleep' }, 'Delete Sleep'],
      create_topic: [{ title: 'Health' }, 'Create topic Health'],
      create_deck: [{ title: 'Naps', topicId: 'health' }, 'Create deck Naps in Health'],
    };
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'Hello.' }));
    await ask(user, 'Hi');
    await within(panel()).findByText('Hello.');
    const offered = lastSent().body.tools!.map((tool) => tool.name).filter((name) => WRITE_TOOLS.has(name));
    expect(offered).not.toEqual([]);

    for (const name of offered) {
      expect(examples, `no example for ${name}`).toHaveProperty(name);
      const [args, line] = examples[name]!;
      await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));
      ai.reply(STREAM, toolCalls([name, args]));
      await ask(user, `Try ${name}`);
      expect(await card('1 change to review')).toHaveTextContent(line);
    }
  }, 30_000);
});
