import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { installChrome } from '../test/fakeChrome';
import { fakeContentApi } from '../test/fakeContentApi';
import { read } from '../test/page';

let browser: ReturnType<typeof installChrome>;
let api: ReturnType<typeof fakeContentApi>;

const flashcard = { front: 'What is opportunity cost?', back: 'The next best alternative', hint: '' };

beforeEach(async () => {
  vi.stubEnv('VITE_WEB_APP_URL', 'https://app.example');
  vi.stubEnv('VITE_CONTENT_API_URL', 'https://api.example/api');
  document.body.innerHTML = '';
  getSelection()!.removeAllRanges();
  browser = installChrome();
  Object.assign(browser.tab, { title: 'Costs (explained)', url: 'https://www.example.com/cost_(economics)' });
  api = fakeContentApi('https://api.example/api');
  api.decks = [{ id: 'econ', title: 'Economics' }];
  api.rewrites = (kind) => (kind === 'pick' ? { flashcard } : {});
  browser.stored.set('session', api.signIn('ada@example.com'));
  browser.stored.set('agreed', true);
  vi.resetModules();
  await import('../background');
  browser.install();
});

const write = () => screen.findByRole('region', { name: 'Write a note' });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const type = (name: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const saved = () => screen.findByRole('article', { name: 'Saved note' });
const select = (words: string) => act(async () => void read(`<p>It is [${words}] you give up.</p>`));
const quote = (words: string) => screen.findByText(words, { selector: 'mark' });

async function openOnPage() {
  browser.pressIcon();
  render(<Home />);
  await write();
  await screen.findByText(/select.* on www\.example\.com/i);
}

describe('following the selection', () => {
  it('shows what is selected on the panel’s tab as a quote, and sends nothing until Save', async () => {
    await openOnPage();

    await select('the next best alternative');
    await quote('the next best alternative');
    expect(screen.getByText('Following what you select on www.example.com')).toBeVisible();

    await select('something else');
    await quote('something else');
    expect(screen.queryByText('the next best alternative', { selector: 'mark' })).toBeNull();
    expect(api.requests).toEqual([]);
  });

  it('leaves an empty note to type in when nothing is selected', async () => {
    await openOnPage();
    await select('the next best alternative');
    await quote('the next best alternative');

    act(() => getSelection()!.removeAllRanges());

    await waitFor(() => expect(document.querySelector('mark')).toBeNull());
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveValue('');
    expect(button('Save')).toBeDisabled();
  });

  it('keeps the quote once the person has written about it, until they take it off', async () => {
    await openOnPage();
    await select('the next best alternative');
    await quote('the next best alternative');
    type('Your own words (optional)', 'Mine');

    act(() => getSelection()!.removeAllRanges());
    await new Promise((resolve) => setTimeout(resolve, 300));
    await quote('the next best alternative');

    press('Remove the quote');
    expect(document.querySelector('mark')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveValue('Mine');
  });

  it('follows another tab once the icon is pressed there', async () => {
    const other = { id: 8, windowId: 1, title: 'Other', url: 'https://other.example/' };
    browser.openTab(other);
    await openOnPage();

    act(() => browser.activate(8));
    expect(screen.getByText(/on www\.example\.com/)).toBeVisible();
    act(() => browser.pressIcon(other));

    expect(await screen.findByText(/on other\.example/)).toBeVisible();
  });

  it.each([
    ['another page comes in the tab', () => browser.endPage(), /^Select text on www\.example\.com/],
    ['the tab closes', () => browser.endPage({ closed: true }), /^Press the Memory Lab icon/],
  ])('lets go of a quote nothing was written about when %s', async (_, leave, message) => {
    await openOnPage();
    await select('the next best alternative');
    await quote('the next best alternative');

    await act(async () => {
      getSelection()!.removeAllRanges();
      leave();
    });

    expect(await screen.findByText(message)).toBeVisible();
    expect(document.querySelector('mark')).toBeNull();
  });

  it('keeps the quote and its own page’s link when they have written about it and the page goes', async () => {
    await openOnPage();
    await select('the next best alternative');
    await quote('the next best alternative');
    type('Your own words (optional)', 'Mine');

    await act(async () => {
      getSelection()!.removeAllRanges();
      browser.tab.url = 'https://www.example.com/next';
      browser.endPage();
    });
    await screen.findByText(/Following what you select on/);
    press('Save');
    await saved();

    expect(api.notes()[0]!.content).toContain('(https://www.example.com/cost_%28economics%29)');
  });

  it('starts from what was already selected as the icon is pressed', async () => {
    await select('the next best alternative');

    await openOnPage();

    await quote('the next best alternative');
  });

  describe('a quote taken off, or saved', () => {
    const other = { id: 8, windowId: 1, title: 'Other', url: 'https://other.example/' };
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    async function selectAndRemove() {
      browser.openTab(other);
      await openOnPage();
      await select('the next best alternative');
      await quote('the next best alternative');
      press('Remove the quote');
      type('Note', 'A note of its own');
    }

    it('doesn’t come back as the person moves between tabs', async () => {
      await selectAndRemove();

      act(() => browser.activate(8));
      await settle();
      act(() => browser.activate(7));
      await settle();

      expect(document.querySelector('mark')).toBeNull();
      press('Save');
      await saved();
      expect(api.notes()).toEqual([expect.objectContaining({ content: 'A note of its own' })]);
    });

    it('doesn’t come back in the next note', async () => {
      browser.openTab(other);
      await openOnPage();
      await select('the next best alternative');
      await quote('the next best alternative');
      press('Save');
      await saved();
      press('Write a note');

      act(() => browser.activate(8));
      await settle();

      expect(document.querySelector('mark')).toBeNull();
    });

    it('doesn’t come back while every tab is followed, until something else is selected', async () => {
      browser.allows = true;
      await selectAndRemove();
      press('Follow every tab');
      await screen.findByRole('button', { name: 'Follow one tab' });
      act(() => browser.activate(8));
      await screen.findByText(/on other\.example/);

      act(() => browser.activate(7));
      await screen.findByText(/on www\.example\.com/);
      await settle();
      expect(document.querySelector('mark')).toBeNull();

      await select('something else');
      await quote('something else');
    });
  });

  it('says how to start where it can read no page', async () => {
    browser.unreadable = true;
    browser.pressIcon();
    render(<Home />);
    await write();

    expect(await screen.findByText(/Press the Memory Lab icon on a page/)).toBeVisible();
  });
});

describe('following every tab', () => {
  beforeEach(() => browser.openTab({ id: 8, windowId: 1, title: 'Other', url: 'https://other.example/' }));

  it('asks Chrome as it is turned on, then follows the tab in front', async () => {
    browser.allows = true;
    await openOnPage();
    expect(browser.asked).toEqual([]);

    press('Follow every tab');
    await screen.findByRole('button', { name: 'Follow one tab' });
    expect(browser.asked).toEqual([['https://*/*', 'http://*/*']]);

    act(() => browser.activate(8));
    expect(await screen.findByText(/on other\.example/)).toBeVisible();

    press('Follow one tab');
    expect(await screen.findByText(/on www\.example\.com/)).toBeVisible();
  });

  it('stays on the one tab when the person declines', async () => {
    await openOnPage();

    press('Follow every tab');
    await waitFor(() => expect(browser.asked).toHaveLength(1));
    act(() => browser.activate(8));
    await select('the next best alternative');

    await quote('the next best alternative');
    expect(screen.getByText('Following what you select on www.example.com')).toBeVisible();
    expect(button('Follow every tab')).toBeEnabled();
  });
});

describe('saving a note', () => {
  it('saves the quote, the person’s words and the link, in the deck they pick, then shows its drafted exercise', async () => {
    let answer = (_: object) => {};
    api.rewrites = () => new Promise((resolve) => (answer = resolve));
    await openOnPage();
    await select('the *next* best alternative');
    await quote('the *next* best alternative');
    type('Your own words (optional)', 'What I gave up.\nNot all of it.');
    press('Deck: Ungrouped');
    fireEvent.click(await screen.findByRole('option', { name: 'Economics' }));

    press('Save');

    const note = await saved();
    expect(within(note).getByText('the *next* best alternative', { selector: 'mark' })).toBeVisible();
    expect(screen.getByText('Saved to Economics')).toBeVisible();
    expect(screen.queryByText(/drafted for revision/)).toBeNull();
    expect(api.notes()).toEqual([
      expect.objectContaining({
        title: 'the *next* best alternative',
        content:
          '> the \\*next\\* best alternative\n\nWhat I gave up.  \nNot all of it.\n\nSource: [www.example.com](https://www.example.com/cost_%28economics%29)',
        topicId: 'econ',
      }),
    ]);
    expect(api.captures).toEqual([expect.objectContaining({ kind: 'pick', content: api.notes()[0]!.content })]);

    answer({ flashcard });
    expect(await screen.findByRole('button', { name: /^Flashcard drafted for revision/ })).toBeVisible();
    expect(api.notes()).toEqual([expect.objectContaining({ flashcard, draftedCard: { flashcard }, topicId: 'econ', captureMethod: 'written' })]);
  });

  it('saves a note typed with nothing selected, titled by how it starts', async () => {
    await openOnPage();
    type('Note', `${'Reviews spread apart '.repeat(6)}\nSecond line`);

    press('Save');
    await saved();

    expect(api.notes()[0]!.title).toMatch(/^Reviews spread apart .*…$/);
    expect(api.notes()[0]!.title.length).toBeLessThanOrEqual(81);
    expect(api.notes()[0]!.content).not.toContain('Source:');
  });

  describe('while its exercise is being drafted', () => {
    async function saveSlowly() {
      let answer = () => {};
      const draft = new Promise<void>((resolve) => (answer = resolve));
      api.rewrites = async () => (await draft, { flashcard });
      await openOnPage();
      type('Note', 'The spacing effect');
      press('Save');
      await saved();
      await waitFor(() => expect(api.captures).toHaveLength(1));
      return () => act(async () => (answer(), void (await new Promise((resolve) => setTimeout(resolve, 50)))));
    }

    it.each([
      ['rewritten', { content: 'Something else entirely, about snakes' }],
      ['archived', { isArchived: true }],
    ])('is left without it when it has been %s in another app', async (_, change) => {
      const answer = await saveSlowly();
      api.editElsewhere(api.notes()[0]!.id, change);

      await answer();

      expect(api.notes()[0]!.flashcard).toBeUndefined();
      expect(screen.queryByText(/drafted for revision/)).toBeNull();
    });

    it('takes it though another save is shown meanwhile, and drafts it once', async () => {
      const answer = await saveSlowly();
      await act(async () => browser.rightClick('Save to Memory Lab', 'Osmosis'));
      await screen.findByText('Osmosis', { selector: 'mark' });

      await answer();

      await waitFor(() => expect(api.notes()[0]!.flashcard).toEqual(flashcard));
      expect(api.captures).toHaveLength(1);
      press('Write a note');
      expect(await screen.findByRole('link', { name: /The spacing effect/ })).toHaveTextContent('The spacing effectFlashcard');
    });
  });

  it('isn’t given another exercise once the person has removed it', async () => {
    await openOnPage();
    type('Note', 'The spacing effect');
    press('Save');
    fireEvent.click(await screen.findByRole('button', { name: /^Flashcard drafted for revision/ }));
    press('Remove');
    await waitFor(() => expect(screen.queryByText(/drafted for revision/)).toBeNull());

    api.failing = true;
    await act(async () => browser.rightClick('Save to Memory Lab', 'Osmosis'));
    await screen.findByRole('button', { name: 'Retry' });
    await saved();

    expect(api.captures).toHaveLength(1);
    expect(api.notes()[0]!.flashcard).toBeUndefined();
  });

  it('keeps the note, and says nothing of it, when the exercise can’t be drafted', async () => {
    api.rewrites = () => Promise.reject(new TypeError('Failed to fetch'));
    await openOnPage();
    type('Note', 'The spacing effect');

    press('Save');
    await saved();

    expect(await screen.findByText(/you revise it by recalling the note/)).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.notes()).toHaveLength(1);
  });

  it('keeps what was written when the save fails, and saves it as changed since, once', async () => {
    api.lostReplies = 1;
    await openOnPage();
    type('Note', 'The spacing effect');
    press('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t save');

    type('Note', 'The spacing effect works');
    press('Save');
    await saved();

    expect(api.notes()).toEqual([expect.objectContaining({ content: 'The spacing effect works' })]);
  });

  describe('when only the answer was lost, and the note has been changed in another app since', () => {
    async function saveAgain(change: () => void, words = 'The spacing effect') {
      api.lostReplies = 1;
      await openOnPage();
      type('Note', 'The spacing effect');
      press('Save');
      await screen.findByRole('alert');
      change();
      type('Note', words);
      press('Save');
      await saved();
    }
    const first = () => api.notes()[0]!;

    it('leaves it as it was changed there', async () => {
      await saveAgain(() => api.editElsewhere(first().id, { title: 'My title', tags: ['memory'] }));

      expect(api.notes()).toEqual([expect.objectContaining({ title: 'My title', tags: ['memory'] })]);
    });

    it('saves what they have written since as a note of its own', async () => {
      await saveAgain(() => api.editElsewhere(first().id, { title: 'My title' }), 'The spacing effect works');

      expect(api.notes()).toEqual([
        expect.objectContaining({ title: 'My title', content: 'The spacing effect' }),
        expect.objectContaining({ content: 'The spacing effect works' }),
      ]);
    });

    it('saves it as a new note when it was deleted there', async () => {
      await saveAgain(() => api.editElsewhere(first().id, { _deleted: true }));

      expect(api.notes()).toEqual([expect.objectContaining({ _deleted: true }), expect.objectContaining({ content: 'The spacing effect', _deleted: false })]);
    });
  });

  it('starts the next note empty, in the same deck, until something else is selected', async () => {
    await openOnPage();
    await select('the next best alternative');
    await quote('the next best alternative');
    press('Save');
    await saved();

    press('Write a note');

    await write();
    expect(document.querySelector('mark')).toBeNull();
    await select('something else');
    await quote('something else');
  });

  it('keeps what is being written while a selection is saved', async () => {
    await openOnPage();
    type('Note', 'Half a thought');
    await act(async () => browser.rightClick('Save to Memory Lab', 'Osmosis'));
    await saved();

    press('Write a note');

    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveValue('Half a thought');
  });
});

describe('a card the person writes', () => {
  it('is a flashcard, saved exactly as written, with no draft', async () => {
    await openOnPage();
    type('Note', 'From the story of a snake-drawing contest.');
    press('Write the card myself');
    type('Front', '画蛇添足 ');
    expect(button('Save')).toBeDisabled();
    type('Back', 'To spoil something\nby overdoing it');
    type('Hint (optional)', 'huà shé tiān zú');

    press('Save');
    const note = await saved();

    expect(within(note).getByRole('button', { name: 'Edit flashcard' })).toBeVisible();
    expect(api.notes()).toEqual([
      expect.objectContaining({
        title: '画蛇添足',
        flashcard: { front: '画蛇添足 ', back: 'To spoil something\nby overdoing it', hint: 'huà shé tiān zú' },
      }),
    ]);
    expect(api.notes()[0]!.draftedCard).toBeUndefined();
    expect(api.captures).toEqual([]);
  });

  it('can be a cloze', async () => {
    await openOnPage();
    press('Write the card myself');
    press('Cloze');
    type('Cloze text', 'The {{spacing}} effect');

    press('Save');
    await saved();

    expect(api.notes()).toEqual([
      expect.objectContaining({ title: 'The spacing effect', cloze: { title: '', text: 'The {{spacing}} effect', answers: ['spacing'] } }),
    ]);
    expect(api.captures).toEqual([]);
  });

  it('is left to Memory Lab again when they change their mind', async () => {
    await openOnPage();
    type('Note', 'The spacing effect');
    press('Write the card myself');
    type('Front', 'Half a card');

    press('Let Memory Lab draft it');
    press('Save');
    await saved();

    expect(await screen.findByRole('button', { name: /^Flashcard drafted for revision/ })).toBeVisible();
  });
});

describe('recently saved', () => {
  const recent = () => within(screen.getByRole('region', { name: 'Recently saved' }));

  async function saveNotes(...notes: string[]) {
    for (const note of notes) {
      type('Note', note);
      press('Save');
      await screen.findByRole('button', { name: /^Flashcard drafted for revision/ });
      press('Write a note');
    }
  }

  it('lists the last three notes, newest first, each opening in the web app', async () => {
    await openOnPage();
    expect(screen.queryByRole('region', { name: 'Recently saved' })).toBeNull();

    await saveNotes('First note', 'Second note', 'Third note', 'Fourth note');

    await waitFor(() => expect(recent().getAllByRole('link').map((link) => link.textContent)).toEqual(['Fourth noteFlashcard', 'Third noteFlashcard', 'Second noteFlashcard']));
    expect(recent().getAllByRole('link')[0]).toHaveAttribute('href', `https://app.example/notes/${api.notes().at(-1)!.id}`);
  });

  it('lists each selection saved, whichever finishes first', async () => {
    await openOnPage();
    let answer = () => {};
    const slow = new Promise<void>((resolve) => (answer = resolve));
    api.drafts = (page) => ({ title: `About ${page.selection}`, explanation: '' });
    api.slow = (page) => (page.selection === 'the first' ? slow : undefined);
    await act(async () => browser.rightClick('Save to Memory Lab', 'the first'));
    await act(async () => browser.rightClick('Save to Memory Lab', 'the second'));
    await waitFor(() => expect(api.notes()).toHaveLength(1));

    await act(async () => answer());
    await saved();
    press('Write a note');

    await waitFor(() => expect(recent().getAllByRole('link').map((link) => link.textContent).toSorted()).toEqual(['About the first', 'About the second']));
  });

  it('is forgotten with the note shown, on signing out', async () => {
    await openOnPage();
    type('Note', 'The spacing effect');
    press('Save');
    await screen.findByRole('button', { name: /^Flashcard drafted for revision/ });

    press('Sign out');
    await screen.findByRole('button', { name: 'Agree and sign up to start saving' });
    await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn('ada@example.com') }));

    await write();
    expect(screen.queryByText(/The spacing effect/)).toBeNull();
    expect(browser.stored.has('recent')).toBe(false);
  });

  it('shows one account nothing of another’s', async () => {
    await openOnPage();
    await saveNotes('First note');
    await waitFor(() => recent());

    await act(() => chrome.storage.local.set({ agreed: true, session: api.signIn('grace@example.com') }));

    await screen.findByText('grace@example.com');
    expect(screen.queryByRole('region', { name: 'Recently saved' })).toBeNull();
  });
});
