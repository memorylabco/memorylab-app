import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import { read } from '../test/page';

const contentApi = 'https://api.example/api';
const saveItem = 'Save to Memory Lab';

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

const flashcard = { front: 'What is opportunity cost?', back: 'The next best alternative you give up', hint: 'What you sacrifice' };
const cloze = { title: '', text: 'Opportunity cost is the next best {{alternative}}', answers: ['alternative'] };

beforeEach(async () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  vi.stubEnv('VITE_CONTENT_API_URL', contentApi);
  document.body.innerHTML = '';
  browser = installChrome();
  Object.assign(browser.tab, { title: 'Opportunity cost explained', url: 'https://www.example.com/cost?page=2' });
  api = fakeContentApi(contentApi);
  api.decks = [
    { id: 'econ', title: 'Economics' },
    { id: 'cells', title: 'Cell biology' },
  ];
  api.drafts = () => ({ title: 'Opportunity cost', explanation: 'What you give up by choosing.', flashcard, deckId: 'econ' });
  signIn();
  vi.resetModules();
  await import('../background');
  browser.install();
});

function signIn() {
  browser.stored.set('session', api.signIn('ada@example.com'));
  browser.stored.set('agreed', true);
}

const selectWords = (words = 'the next best alternative') => read(`<p>It is [${words}] you give up.</p>`);

function rightClick() {
  browser.rightClick(saveItem, String(getSelection()) || undefined);
  // The panel would show what is still selected as the start of a note, too.
  getSelection()!.removeAllRanges();
}

async function save(words?: string) {
  selectWords(words);
  rightClick();
  render(<Home />);
  return screen.findByRole('article', { name: 'Saved note' });
}

const line = (kind = 'Flashcard') => screen.findByRole('button', { name: new RegExp(`^${kind} drafted for revision`) });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const note = () => api.notes()[0]!;

describe('what is sent', () => {
  it.each([
    ['the menu', rightClick],
    ['the keyboard shortcut', () => browser.press('save-selection')],
  ])('opens the panel and sends the selection, the paragraph around it, the title and the link, from %s', async (_, start) => {
    read(`
      <h1>Far above</h1>
      <p>${'Long ago. '.repeat(30)}</p>
      <p>Every choice has a cost. It is <b>[the next</b> best alternative] you give up.<script>track()</script></p>
      <p hidden>Not shown</p>
      <p>${'Another paragraph. '.repeat(20)}</p>
      <p>Far below</p>
    `);

    start();
    render(<Home />);
    await screen.findByRole('article', { name: 'Saved note' });

    expect(browser.openedPanels).toEqual([1]);
    expect(api.selections).toEqual([
      {
        selection: 'the next best alternative',
        before: `${'Long ago. '.repeat(30).trim()}\nEvery choice has a cost. It is`,
        after: `you give up.\n${'Another paragraph. '.repeat(20).trim()}`,
        pageTitle: 'Opportunity cost explained',
        url: 'https://www.example.com/cost?page=2',
      },
    ]);
  });

  it.each([
    ['both sides are long', 4000, 4000, 750, 750],
    ['one side is short', 10, 4000, 10, 1490],
  ])('caps the text around the selection at 1,500 characters, nearest first, where %s', async (_, before, after, sentBefore, sentAfter) => {
    read(`<p>${'b'.repeat(before - 1)}B[chosen]A${'a'.repeat(after - 1)}</p>`);

    rightClick();
    render(<Home />);
    await screen.findByRole('article', { name: 'Saved note' });

    const [sent] = api.selections;
    expect(sent!.before).toMatch(/B$/);
    expect(sent!.before).toHaveLength(sentBefore);
    expect(sent!.after).toMatch(/^A/);
    expect(sent!.after).toHaveLength(sentAfter);
  });

  it('sends what Chrome says is selected on a page it can’t read, without the address of a file', async () => {
    browser.unreadable = true;
    Object.assign(browser.tab, { title: 'paper.pdf', url: 'file:///Users/ada/paper.pdf' });

    browser.rightClick(saveItem, 'Osmosis');
    render(<Home />);
    await screen.findByRole('article', { name: 'Saved note' });

    expect(api.selections).toEqual([{ selection: 'Osmosis', before: '', after: '', pageTitle: 'paper.pdf' }]);
  });

  it.each([
    ['has gone to another page', () => Object.assign(browser.tab, { title: 'Another page', url: 'https://www.example.com/another' })],
    ['has closed', () => Object.assign(browser.tab, { id: 99 })],
  ])('sends the title and link of the page it was selected on when the tab %s since', async (_, leave) => {
    browser.afterRead = leave;
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByRole('article', { name: 'Saved note' });

    expect(api.selections).toEqual([
      expect.objectContaining({ pageTitle: 'Opportunity cost explained', url: 'https://www.example.com/cost?page=2' }),
    ]);
  });

  it('asks for a shorter selection, and sends nothing, past 8,000 characters', async () => {
    selectWords('x'.repeat(8001));
    rightClick();
    render(<Home />);

    expect(await screen.findByText(/too long for one note/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(api.selections).toEqual([]);

    press('Dismiss');
    await waitFor(() => expect(screen.queryByText(/too long for one note/)).toBeNull());
  });

  it('asks for some text when the shortcut is pressed with none selected', async () => {
    getSelection()!.removeAllRanges();
    browser.press('save-selection');
    render(<Home />);

    expect(await screen.findByText(/found no selected text/)).toBeVisible();
    expect(api.selections).toEqual([]);
  });
});

describe('the saved note', () => {
  it('shows the quote, title, explanation, where it is from, its deck and one line for the exercise', async () => {
    const saved = await save();

    expect(within(saved).getByText('the next best alternative')).toBeVisible();
    expect(within(saved).getByRole('heading', { name: 'Opportunity cost' })).toBeVisible();
    expect(within(saved).getByText('What you give up by choosing.')).toBeVisible();
    expect(within(saved).getByRole('button', { name: 'Deck: Economics' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Saved to EconomicsFrom www.example.com');
    expect(within(saved).getByRole('button', { name: /drafted for revision/ })).toHaveTextContent('Flashcard drafted for revisionSee it');
    expect(within(saved).queryByText(flashcard.front)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', `https://app.example/notes/${note().id}`);
  });

  it.each(['autopilot', 'copilot'])('keeps its link and its exercise for revision, untouched, on %s', async (mode) => {
    api.aiMode = mode;
    await save();

    expect(api.notes()).toEqual([
      expect.objectContaining({
        contentType: 'note',
        captureMethod: 'selection',
        userId: 'ada@example.com',
        title: 'Opportunity cost',
        content: '> the next best alternative\n\nWhat you give up by choosing.\n\nSource: [www.example.com](https://www.example.com/cost?page=2)',
        topicId: 'econ',
        flashcard,
        draftedCard: { flashcard },
        reviewData: expect.objectContaining({ repetitions: 0, nextReviewDate: expect.any(String) }),
        _deleted: false,
      }),
    ]);
  });

  it('is in no deck, with no exercise, when none fits', async () => {
    api.drafts = () => ({ title: 'sprezzatura', explanation: '' });
    const saved = await save('sprezzatura');

    expect(screen.getByRole('status')).toHaveTextContent(/^SavedFrom/);
    expect(within(saved).getByRole('button', { name: 'Deck: Ungrouped' })).toBeVisible();
    expect(screen.queryByText(/drafted for revision/)).toBeNull();
    expect(note()).toMatchObject({ topicId: null, title: 'sprezzatura' });
    expect(note().flashcard ?? note().cloze).toBeUndefined();
  });

  it('moves to the deck the person picks', async () => {
    await save();

    press('Deck: Economics');
    fireEvent.click(await screen.findByRole('option', { name: 'Cell biology' }));

    expect(await screen.findByRole('button', { name: 'Deck: Cell biology' })).toBeVisible();
    await waitFor(() => expect(note()).toMatchObject({ topicId: 'cells', flashcard }));
    expect(screen.getByRole('status')).toHaveTextContent('Saved to Cell biology');
  });

  it('stays in its deck, and says so, when a move fails', async () => {
    await save();
    press('Deck: Economics');
    const choice = await screen.findByRole('option', { name: 'Cell biology' });
    api.offline = true;

    fireEvent.click(choice);

    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t save that change');
    expect(screen.getByRole('button', { name: 'Deck: Economics' })).toBeVisible();
    expect(note().topicId).toBe('econ');
  });
});

describe('the exercise', () => {
  it('opens from its line, and can be edited', async () => {
    await save();
    fireEvent.click(await line());
    expect(screen.getByText(flashcard.front)).toBeVisible();

    press('Edit');
    fireEvent.change(screen.getByRole('textbox', { name: 'Back' }), { target: { value: 'What I gave up' } });
    press('Save card');

    await screen.findByRole('button', { name: 'Edit flashcard' });
    expect(screen.getByText('What I gave up')).toBeVisible();
    expect(screen.queryByText(/drafted for revision/)).toBeNull();
    expect(note()).toMatchObject({ flashcard: { ...flashcard, back: 'What I gave up' }, topicId: 'econ' });
  });

  it('is replaced by Rewrite', async () => {
    await save();
    fireEvent.click(await line());
    api.rewrites = (kind) => (kind === 'flashcard' ? { flashcard: { ...flashcard, front: 'What does choosing cost?' } } : {});

    press('Rewrite');

    expect(await screen.findByText('What does choosing cost?')).toBeVisible();
    await line();
    expect(note().flashcard.front).toBe('What does choosing cost?');
  });

  it('counts each Rewrite and change of kind on its note, with any made in another app', async () => {
    await save();
    fireEvent.click(await line());
    expect(note().exerciseRewrites).toBeUndefined();
    api.rewrites = (kind) => (kind === 'flashcard' ? { flashcard: { ...flashcard, front: 'What does choosing cost?' } } : { cloze });

    press('Rewrite');
    await screen.findByText('What does choosing cost?');
    expect(note().exerciseRewrites).toBe(1);

    const theirs = { ...flashcard, front: 'What did you give up?' };
    api.editElsewhere(note().id, { flashcard: theirs, draftedCard: { flashcard: theirs }, exerciseRewrites: 2 });
    press('Make it a cloze');
    await screen.findByText('What did you give up?');
    expect(note().exerciseRewrites).toBe(2);

    press('Make it a cloze');
    await line('Cloze');
    expect(note().exerciseRewrites).toBe(3);
  });

  it('counts on from the note’s own count when another app’s rewrites left the same card', async () => {
    await save();
    fireEvent.click(await line());
    api.editElsewhere(note().id, { exerciseRewrites: 2 });
    api.rewrites = () => ({ flashcard: { ...flashcard, front: 'What does choosing cost?' } });

    press('Rewrite');

    await screen.findByText('What does choosing cost?');
    expect(note().exerciseRewrites).toBe(3);
  });

  it('counts no rewrite when the person edits it', async () => {
    await save();
    fireEvent.click(await line());
    press('Edit');
    fireEvent.change(screen.getByRole('textbox', { name: 'Back' }), { target: { value: 'What I gave up' } });
    press('Save card');

    await screen.findByRole('button', { name: 'Edit flashcard' });
    expect(note()).toMatchObject({ captureMethod: 'selection', draftedCard: { flashcard } });
    expect(note().exerciseRewrites).toBeUndefined();
  });

  it('changes kind', async () => {
    await save();
    fireEvent.click(await line());
    api.rewrites = (kind) => (kind === 'cloze' ? { cloze } : {});

    press('Make it a cloze');

    await line('Cloze');
    expect(note()).toMatchObject({ cloze: { text: cloze.text, answers: ['alternative'] } });
    expect(note().flashcard).toBeUndefined();
  });

  it('can be removed, which leaves a plain note', async () => {
    await save();
    fireEvent.click(await line());

    press('Remove');

    await waitFor(() => expect(screen.queryByText(/drafted for revision/)).toBeNull());
    expect(note().flashcard).toBeUndefined();
    expect(note().title).toBe('Opportunity cost');
  });

  it('is never replaced once the person has changed it in another app', async () => {
    await save();
    fireEvent.click(await line());
    const theirs = { ...flashcard, front: 'Mine' };
    api.editElsewhere(note().id, { flashcard: theirs, title: 'My title' });
    api.rewrites = () => ({ flashcard: { ...flashcard, front: 'Another draft' } });

    press('Rewrite');

    expect(await screen.findByRole('alert')).toHaveTextContent('changed in another app');
    expect(screen.getByText('Mine')).toBeVisible();
    expect(note().flashcard).toEqual(theirs);
  });

  it('is saved by trying again, as last written, when only the answer was lost', async () => {
    await save();
    fireEvent.click(await line());
    press('Edit');
    const back = () => screen.getByRole('textbox', { name: 'Back' });
    fireEvent.change(back(), { target: { value: 'What I gave up' } });
    api.lostWrites = 1;
    press('Save card');
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t save that change');
    expect(note().flashcard.back).toBe('What I gave up');

    fireEvent.change(back(), { target: { value: 'What I passed up' } });
    press('Save card');

    await screen.findByRole('button', { name: 'Edit flashcard' });
    expect(screen.getByText('What I passed up')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(note().flashcard.back).toBe('What I passed up');
  });

  it('is removed by trying again when only the answer was lost', async () => {
    await save();
    fireEvent.click(await line());
    api.lostWrites = 1;
    press('Remove');
    await screen.findByRole('alert');

    press('Remove');

    await waitFor(() => expect(screen.queryByText(/drafted for revision/)).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is one exercise still, rewritten after a change of kind whose answer was lost', async () => {
    await save();
    fireEvent.click(await line());
    api.rewrites = (kind) => (kind === 'cloze' ? { cloze } : { flashcard: { ...flashcard, front: 'What does choosing cost?' } });
    api.lostWrites = 1;
    press('Make it a cloze');
    await screen.findByText(/couldn’t rewrite it/);
    expect(note().cloze).toBeDefined();

    press('Rewrite');

    expect(await screen.findByText('What does choosing cost?')).toBeVisible();
    expect(note().cloze).toBeUndefined();
  });

  it('shows a change whose answer was lost once another is saved', async () => {
    await save();
    fireEvent.click(await line());
    press('Edit');
    fireEvent.change(screen.getByRole('textbox', { name: 'Back' }), { target: { value: 'What I gave up' } });
    api.lostWrites = 1;
    press('Save card');
    await screen.findByRole('alert');
    press('Cancel');

    press('Deck: Economics');
    fireEvent.click(await screen.findByRole('option', { name: 'Cell biology' }));

    expect(await screen.findByText('What I gave up')).toBeVisible();
    expect(note()).toMatchObject({ topicId: 'cells', flashcard: { back: 'What I gave up' } });
  });

  describe('changed in another app while it is being edited', () => {
    const back = () => screen.getByRole('textbox', { name: 'Back' });

    async function editWhileChanged(change: object) {
      await save();
      fireEvent.click(await line());
      press('Edit');
      fireEvent.change(back(), { target: { value: 'My edit' } });
      api.editElsewhere(note().id, change);
    }

    it.each([
      ['on saving it', async () => press('Save card')],
      [
        'on moving the note',
        async () => {
          press('Deck: Economics');
          fireEvent.click(await screen.findByRole('option', { name: 'Cell biology' }));
        },
      ],
    ])('shows what it says now beside the edit, %s, before the edit can replace it', async (_, act) => {
      await editWhileChanged({ flashcard: { ...flashcard, back: 'Theirs', hint: 'Their hint' } });

      await act();

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('has changed since you opened it');
      expect(within(alert).getByText('Theirs')).toBeVisible();
      expect(within(alert).getByText('Hint: Their hint')).toBeVisible();
      expect(back()).toHaveValue('My edit');
      expect(note().flashcard.back).toBe('Theirs');

      press('Save card');
      await screen.findByRole('button', { name: 'Edit flashcard' });
      expect(note().flashcard.back).toBe('My edit');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('is still shown before the edit replaces it when the answer to moving the note was lost', async () => {
      await editWhileChanged({ flashcard: { ...flashcard, back: 'Theirs' }, cloze });
      press('Deck: Economics');
      const choice = await screen.findByRole('option', { name: 'Cell biology' });
      api.lostWrites = 1;
      fireEvent.click(choice);
      expect(await screen.findByText(/couldn’t save that change/)).toBeVisible();

      press('Save card');

      const alert = await screen.findByText(/has changed since you opened it/);
      expect(within(alert.parentElement!).getByText('Theirs')).toBeVisible();
      expect(note()).toMatchObject({ flashcard: { back: 'Theirs' }, cloze: { text: cloze.text } });
    });

    it('shows theirs in its place once the edit is cancelled', async () => {
      await editWhileChanged({ flashcard: { ...flashcard, back: 'Theirs' } });
      press('Save card');
      await screen.findByRole('alert');

      press('Cancel');

      expect(screen.getByText('Theirs')).toBeVisible();
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.queryByText('My edit')).toBeNull();
    });

    it('says so when it was removed there, and keeps the edit', async () => {
      await editWhileChanged({ flashcard: undefined });

      press('Save card');

      expect(await screen.findByRole('alert')).toHaveTextContent('has been removed since you opened it');
      expect(back()).toHaveValue('My edit');
    });
  });

  it('says so when the note was deleted in another app', async () => {
    await save();
    fireEvent.click(await line());
    api.editElsewhere(note().id, { _deleted: true });

    press('Remove');

    expect(await screen.findByRole('alert')).toHaveTextContent('deleted in another app');
    expect(note()).toMatchObject({ _deleted: true, flashcard });
  });

  it('can be removed without undoing an edit made to the note in another app', async () => {
    await save();
    fireEvent.click(await line());
    api.editElsewhere(note().id, { title: 'My title' });

    press('Remove');

    await waitFor(() => expect(note().flashcard).toBeUndefined());
    expect(note().title).toBe('My title');
  });
});

describe('a save that fails', () => {
  const failed = () => screen.findByRole('button', { name: 'Retry' });

  it.each([
    ['offline', () => (api.offline = true), () => (api.offline = false)],
    ['when the AI’s reply can’t be used', () => (api.failing = true), () => (api.failing = false)],
  ])('keeps the selection with Retry, %s', async (_, fail, recover) => {
    fail();
    selectWords();
    rightClick();
    render(<Home />);

    await failed();
    expect(screen.getByText('the next best alternative')).toBeVisible();
    expect(api.notes()).toEqual([]);

    recover();
    press('Retry');
    await screen.findByRole('article', { name: 'Saved note' });
    expect(api.notes()).toHaveLength(1);
  });

  it('makes one note, drafted once, when only the answer to the save was lost', async () => {
    api.lostReplies = 1;
    selectWords();
    rightClick();
    render(<Home />);

    await failed();
    press('Retry');
    await screen.findByRole('article', { name: 'Saved note' });

    expect(api.notes()).toHaveLength(1);
    expect(api.selections).toHaveLength(1);
  });

  it('is still there, and not tried again by itself, when the panel is opened again', async () => {
    api.offline = true;
    selectWords();
    rightClick();
    render(<Home />);
    await failed();
    cleanup();
    api.offline = false;

    render(<Home />);
    await failed();

    expect(api.selections).toEqual([]);
    press('Dismiss');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
  });

  it('stays below the next one that is saved, and takes its place once it is saved by Retry', async () => {
    api.offline = true;
    selectWords('the first words');
    rightClick();
    render(<Home />);
    await failed();
    api.offline = false;

    selectWords('the second words');
    await act(async () => rightClick());

    const saved = await screen.findByRole('article', { name: 'Saved note' });
    expect(within(saved).getByText('the second words')).toBeVisible();
    expect(screen.getByText('the first words')).toBeVisible();

    fireEvent.click(await failed());

    await waitFor(() => expect(within(screen.getByRole('article', { name: 'Saved note' })).getByText('the first words')).toBeVisible());
  });
});

describe('whose account it is saved to', () => {
  const signInAs = (account: string, email?: string | null) => act(() => chrome.storage.local.set({ agreed: true, session: api.signIn(account, email) }));

  it('saves nothing to the next person’s account when the AI answers after the first has signed out', async () => {
    const answer = api.hold();
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByText(/Writing the note/);
    press('Sign out');
    await screen.findByRole('button', { name: 'Agree and sign up to start saving' });
    await signInAs('grace@example.com');

    await act(async () => answer());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(screen.queryByText('Opportunity cost')).toBeNull();
    expect(api.notes()).toEqual([]);
  });

  it('keeps one whose session ended for that person, and shows it to no one else', async () => {
    api.offline = true;
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByRole('button', { name: 'Retry' });
    api.offline = false;
    await act(() => chrome.storage.local.remove(['session']));

    await signInAs('grace@example.com');
    await screen.findByText('grace@example.com');
    expect(screen.queryByText('the next best alternative')).toBeNull();

    await signInAs('ada@example.com');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByRole('article', { name: 'Saved note' });
    expect(api.notes()).toEqual([expect.objectContaining({ userId: 'ada@example.com' })]);
  });

  it('tells people apart by their account, not their email address', async () => {
    browser.stored.set('session', api.signIn('ada', null));
    api.offline = true;
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByRole('button', { name: 'Retry' });
    await act(() => chrome.storage.local.remove(['session']));

    await signInAs('another', null);
    await screen.findByText('Signed in');
    expect(screen.queryByText('the next best alternative')).toBeNull();

    await signInAs('ada', null);
    await screen.findByRole('button', { name: 'Retry' });
  });

  it('shows the next person no saved note of the last one’s', async () => {
    await save();

    await signInAs('grace@example.com');

    await screen.findByText('grace@example.com');
    expect(screen.queryByText('Opportunity cost')).toBeNull();
  });
});

describe('a slow change', () => {
  async function rewriteSlowly() {
    await save();
    fireEvent.click(await line());
    let answer = () => {};
    const draft = new Promise<void>((resolve) => (answer = resolve));
    api.rewrites = async () => (await draft, { flashcard: { ...flashcard, front: 'What does choosing cost?' } });
    press('Rewrite');
    await screen.findByText('Rewriting…');
    return () => act(async () => (answer(), void (await new Promise((resolve) => setTimeout(resolve, 50)))));
  }

  it('leaves a move made meanwhile', async () => {
    const answer = await rewriteSlowly();
    press('Deck: Economics');
    fireEvent.click(await screen.findByRole('option', { name: 'Cell biology' }));
    await screen.findByRole('button', { name: 'Deck: Cell biology' });

    await answer();

    expect(await screen.findByText('What does choosing cost?')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Deck: Cell biology' })).toBeVisible();
    expect(note()).toMatchObject({ topicId: 'cells', flashcard: { front: 'What does choosing cost?' } });
  });

  it('doesn’t bring back a note the person is done with', async () => {
    await save();
    press('Deck: Economics');
    const choice = await screen.findByRole('option', { name: 'Cell biology' });
    const answer = api.hold();
    fireEvent.click(choice);
    press('Write a note');

    await act(async () => (answer(), void (await new Promise((resolve) => setTimeout(resolve, 50)))));

    expect(note().topicId).toBe('cells');
    expect(screen.queryByRole('article', { name: 'Saved note' })).toBeNull();
  });
});

describe('where it is saved from', () => {
  it('finishes a save whose panel was closed', async () => {
    api.silent = true;
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByText(/Writing the note/);
    cleanup();
    api.silent = false;
    vi.resetModules();
    const reopened = await import('../home/Home');

    render(<reopened.Home />);

    await screen.findByRole('article', { name: 'Saved note' });
    expect(api.notes()).toHaveLength(1);
  });

  it('shows in the panel of its own window only', async () => {
    browser.window = 2;
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByText('ada@example.com');

    await act(async () => {});

    expect(screen.queryByText('the next best alternative')).toBeNull();
    expect(api.selections).toEqual([]);
  });

  it('waits for someone signed out to sign in', async () => {
    browser.stored.delete('session');
    selectWords();
    rightClick();
    render(<Home />);
    expect(await screen.findByRole('heading', { name: 'Sign up or sign in to save this' })).toBeVisible();
    expect(screen.getByText(/^Keep this panel open while you sign in/)).toBeVisible();
    expect(screen.getByText('the next best alternative')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Agree and sign up to start saving' })).toBeVisible();
    expect(api.requests).toEqual([]);

    await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn('ada@example.com') }));

    await screen.findByRole('article', { name: 'Saved note' });
    expect(api.notes()).toHaveLength(1);
  });

  it('can be dismissed by someone signed out, and isn’t saved once they sign in', async () => {
    browser.stored.delete('session');
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByText('the next best alternative');

    press('Dismiss');

    expect(await screen.findByRole('heading', { name: 'Sign up to remember what you save' })).toBeVisible();
    await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn('ada@example.com') }));
    await screen.findByText('ada@example.com');
    expect(api.requests).toEqual([]);
  });

  it('says to someone signed out too why a selection can’t be saved', async () => {
    browser.stored.delete('session');
    browser.press('save-selection');
    render(<Home />);

    expect(await screen.findByText(/found no selected text/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Sign up to remember what you save' })).toBeVisible();
  });

  it('is forgotten on signing out, so it isn’t saved to the next person’s account', async () => {
    api.offline = true;
    selectWords();
    rightClick();
    render(<Home />);
    await screen.findByRole('button', { name: 'Retry' });
    api.offline = false;

    press('Sign out');
    await screen.findByRole('button', { name: 'Agree and sign up to start saving' });
    await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn('grace@example.com') }));

    await screen.findByText('grace@example.com');
    expect(screen.queryByText('the next best alternative')).toBeNull();
  });
});
