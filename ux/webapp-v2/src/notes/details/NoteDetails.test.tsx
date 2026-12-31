import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearKeptOutsideStorage } from '../../account/account';
import { revisionApp } from '../../revision/test/revisionApp';
import { fakeAi } from '../../suggestions/test/fakeCaptureSuggest';
import { putCaretAtEnd } from '../../test/caret';
import { typedText } from '../../update/typedText';

// What v1 stored for this input; the phone's capture test stores it too.
const fixtures = resolve(__dirname, '../../../../core/fixtures/captured-note');
const input = JSON.parse(readFileSync(resolve(fixtures, 'input.json'), 'utf8'));
const webStored = JSON.parse(readFileSync(resolve(fixtures, 'stored.json'), 'utf8'));

// Saves wait for a pause in typing, so a check for one waits longer than Testing Library's default second.
const saved = { timeout: 4000 };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function noteApp() {
  const app = revisionApp();
  return {
    ...app,
    /** Seeds the note the tests open, n1, in no deck and with one tag. */
    mitochondria: (fields: Record<string, unknown> = {}) =>
      app.note({ id: 'n1', title: 'Mitochondria', content: 'ser', tags: ['organelles'], ...fields }),
  };
}

async function details() {
  const panel = await screen.findByRole('complementary', { name: 'Note details' });
  await within(panel).findByRole('heading', { name: 'Details' });
  return panel;
}

async function typeInNote(user: ReturnType<typeof userEvent.setup>, text: string) {
  const body = await screen.findByRole('textbox', { name: 'Note' });
  await user.click(body);
  putCaretAtEnd(body.lastElementChild ?? body);
  await user.keyboard(text);
}

async function chooseDeck(user: ReturnType<typeof userEvent.setup>, current: string, name: RegExp | string) {
  await user.click(within(await details()).getByRole('button', { name: `Deck: ${current}` }));
  const picker = await screen.findByRole('dialog', { name: 'Deck' });
  await user.click(within(picker).getByRole('option', { name }));
}

async function openTagPicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(await details()).getByRole('button', { name: 'Add tag' }));
  return screen.findByRole('dialog', { name: 'Add tag' });
}

async function addTag(user: ReturnType<typeof userEvent.setup>, typed: string) {
  const picker = await openTagPicker(user);
  await user.type(within(picker).getByRole('combobox', { name: 'Tag' }), typed);
  return picker;
}

describe('the deck', () => {
  it('is picked from your decks, each with its topic path and colour, or Ungrouped', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const biology = app.topic('Biology');
    const cells = app.deck('Cell Biology', { topicId: biology, customization: { color: '#9CC3A3' } });
    app.deck('Spanish');
    app.mitochondria({ topicId: cells });
    app.open('/notes/n1');

    await user.click(within(await details()).getByRole('button', { name: 'Deck: Cell Biology' }));

    const picker = await screen.findByRole('dialog', { name: 'Deck' });
    const options = within(picker).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Ungrouped', 'Cell BiologyBiology', 'Spanish']);
    expect(options[1]!.querySelector('.note-deck-swatch')).toHaveStyle({ backgroundColor: '#9CC3A3' });
  });

  it('is shown as archived for a note in an archived deck, which is not offered to move to', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const old = app.deck('Old deck', { isArchived: true });
    app.deck('Spanish');
    app.mitochondria({ topicId: old });
    app.open('/notes/n1');

    await user.click(await within(await details()).findByRole('button', { name: 'Deck: Old deck (archived)' }));

    const picker = await screen.findByRole('dialog', { name: 'Deck' });
    expect(within(picker).getAllByRole('option').map((option) => option.textContent)).toEqual(['Ungrouped', 'Spanish']);
  });

  it('moves the note to the deck chosen', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const cells = app.deck('Cell Biology');
    app.mitochondria();
    app.open('/notes/n1');

    await chooseDeck(user, 'Ungrouped', 'Cell Biology');

    await waitFor(() => expect(app.stored('n1')?.topicId).toBe(cells));
    expect(within(await details()).getByRole('button', { name: 'Deck: Cell Biology' })).toBeInTheDocument();
  });

  it('moves the note out of its deck when Ungrouped is chosen', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const cells = app.deck('Cell Biology');
    app.mitochondria({ topicId: cells });
    app.open('/notes/n1');

    await chooseDeck(user, 'Cell Biology', 'Ungrouped');

    await waitFor(() => expect(app.stored('n1')?.topicId).toBeNull());
  });
});

describe('the tags', () => {
  it('add one of your tags when it is picked', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.note({ tags: ['energy'] });
    app.mitochondria();
    app.open('/notes/n1');

    const picker = await openTagPicker(user);
    await user.click(within(picker).getByRole('option', { name: 'energy' }));

    await waitFor(() => expect(app.stored('n1')?.tags).toEqual(['organelles', 'energy']));
  });

  it('add a new tag as typed, trimmed', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');

    const picker = await addTag(user, '  Krebs Cycle ');
    await user.click(within(picker).getByRole('option', { name: 'Create tag “Krebs Cycle”' }));

    await waitFor(() => expect(app.stored('n1')?.tags).toEqual(['organelles', 'Krebs Cycle']));
  });

  it('remove the tag whose × is clicked', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ tags: ['organelles', 'energy'] });
    app.open('/notes/n1');

    await user.click(within(await details()).getByRole('button', { name: 'Remove tag organelles' }));

    await waitFor(() => expect(app.stored('n1')?.tags).toEqual(['energy']));
  });

  it('treat a tag typed in another case as the tag you have', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.note({ tags: ['Biology'] });
    app.mitochondria();
    app.open('/notes/n1');

    const picker = await addTag(user, 'biology');

    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Biology']);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(app.stored('n1')?.tags).toEqual(['organelles', 'Biology']));
  });

  it('offer nothing to add for a tag the note has in another case', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ tags: ['Biology'] });
    app.open('/notes/n1');

    const picker = await addTag(user, 'BIOLOGY');

    expect(within(picker).queryAllByRole('option')).toEqual([]);
  });

  it('offer once a tag your notes spell in two cases', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.note({ tags: ['Biology'] });
    app.note({ tags: ['biology'] });
    app.mitochondria();
    app.open('/notes/n1');

    const picker = await openTagPicker(user);

    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => option.textContent?.toLowerCase()),
    ).toEqual(['biology']);
  });

  it('keep both of two tags added before the first is saved', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ tags: [] });
    app.open('/notes/n1');
    const release = app.hold();

    let picker = await addTag(user, 'energy');
    await user.keyboard('{Enter}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(picker).not.toBeInTheDocument());
    picker = await addTag(user, 'membranes');
    await user.keyboard('{Enter}');
    release();

    await waitFor(() => expect(app.stored('n1')?.tags).toEqual(['energy', 'membranes']));
  });
});

describe('the details and the text', () => {
  it('are both kept when the text is saved before the deck', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const cells = app.deck('Cell Biology');
    app.mitochondria();
    app.open('/notes/n1');
    const release = app.hold();

    await typeInNote(user, '!');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await chooseDeck(user, 'Ungrouped', 'Cell Biology');
    release();

    await waitFor(() => expect(app.stored('n1')).toMatchObject({ content: 'ser!', topicId: cells }), saved);
  });

  it('are both kept when the deck is saved before the text', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const cells = app.deck('Cell Biology');
    app.mitochondria();
    app.open('/notes/n1');
    const release = app.hold();

    await chooseDeck(user, 'Ungrouped', 'Cell Biology');
    await typeInNote(user, '!');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    release();

    await waitFor(() => expect(app.stored('n1')).toMatchObject({ content: 'ser!', topicId: cells }), saved);
  });
});

describe('the cards', () => {
  it('are stored in the shape v1 and the phone store', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.deck(input.deck.title, { id: input.deck.id });
    app.note({ tags: [input.tags[0]] });
    app.mitochondria({ title: input.title, content: input.content, tags: [] });
    app.open('/notes/n1');

    await chooseDeck(user, 'Ungrouped', input.deck.title);
    await user.click(within(await openTagPicker(user)).getByRole('option', { name: input.tags[0] }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await addTag(user, input.tags[1]);
    await user.keyboard('{Enter}');
    await user.keyboard('{Escape}');
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), input.flashcard.front);
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), input.flashcard.back);
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));
    await user.click(await within(panel).findByRole('button', { name: 'Add cloze' }));
    await user.click(within(panel).getByRole('textbox', { name: 'Cloze text' }));
    await user.paste(input.cloze.text);
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));

    await waitFor(() => expect(app.stored('n1')?.cloze).toBeDefined());
    const { tags, topicId, flashcard, cloze } = app.stored('n1')!;
    expect({ tags, topicId, flashcard, cloze }).toEqual({
      tags: webStored.tags,
      topicId: webStored.topicId,
      flashcard: webStored.flashcard,
      cloze: webStored.cloze,
    });
  });

  it('edit a note the phone stored, changing only the card edited', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const { id: _id, userId: _userId, ...fields } = webStored;
    app.note({ ...fields, id: 'n1' });
    const before = app.stored('n1')!;
    app.open('/notes/n1');
    const panel = await details();
    expect(within(panel).getByRole('heading', { name: 'Cards · 2' })).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Edit flashcard' }));
    const back = within(panel).getByRole('textbox', { name: 'Back' });
    expect(back).toHaveValue(webStored.flashcard.back);
    await user.clear(back);
    await user.type(back, 'More room for ATP synthase');
    await user.click(within(panel).getByRole('button', { name: 'Save card' }));

    await waitFor(() => expect(app.stored('n1')?.flashcard?.back).toBe('More room for ATP synthase'));
    expect(app.stored('n1')).toEqual({
      ...before,
      flashcard: { ...webStored.flashcard, back: 'More room for ATP synthase' },
      updatedAt: app.stored('n1')!.updatedAt,
    });
  });

  it('read as they do in revision, and are edited as typed', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const back = '$H = 1 - \\frac{1}{R_0}$, so **93%** for measles';
    app.note({
      id: 'n1',
      flashcard: { front: 'How many must be *immune*?', back, hint: '' },
      cloze: { title: '', text: 'Measles has an $R_0$ of about {{**15**}}', answers: ['**15**'] },
    });
    app.open('/notes/n1');
    const panel = await details();

    await waitFor(() => expect(within(panel).getAllByRole('math')).toHaveLength(2));
    expect(within(panel).getByText('93%').tagName).toBe('STRONG');
    expect(within(panel).getByText('immune').tagName).toBe('EM');
    expect(within(panel).getByText('15').closest('mark')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Edit flashcard' }));
    expect(within(panel).getByRole('textbox', { name: 'Back' })).toHaveValue(back);
  });

  it('give a cloze the answers between its braces, and make a blank of the words selected', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    const text = within(panel).getByRole('textbox', { name: 'Cloze text' }) as HTMLTextAreaElement;
    await user.click(text);
    await user.paste('The {{matrix}} holds the Krebs cycle');
    text.setSelectionRange('The {{matrix}} holds the '.length, text.value.length);
    await user.click(within(panel).getByRole('button', { name: 'Make blank' }));
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));

    await waitFor(() =>
      expect(app.stored('n1')?.cloze).toEqual({
        title: '',
        text: 'The {{matrix}} holds the {{Krebs cycle}}',
        answers: ['matrix', 'Krebs cycle'],
      }),
    );
  });

  it('make a blank of a formula with braces in it, and show it as the formula', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    const text = within(panel).getByRole('textbox', { name: 'Cloze text' }) as HTMLTextAreaElement;
    const formula = '$x = \\frac{-b}{2a}$';
    await user.click(text);
    await user.paste(`The roots are ${formula}`);
    text.setSelectionRange('The roots are '.length, text.value.length);
    await user.click(within(panel).getByRole('button', { name: 'Make blank' }));

    expect(within(panel).getByText(/1 blank so far/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));

    await waitFor(() => expect(app.stored('n1')?.cloze).toEqual({ title: '', text: `The roots are {{${formula}}}`, answers: [formula] }));
    const card = within(panel).getByText(/The roots are/);
    expect(await within(card).findByRole('math')).toBeInTheDocument();
    expect(within(card).getByRole('math').closest('mark')).toBeInTheDocument();
    expect(card).not.toHaveTextContent('{{');
  });

  it('can be added only once a flashcard has a front and a back, or a cloze has a blank', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');
    expect(within(panel).getByRole('button', { name: 'Add card' })).toBeDisabled();
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), 'The inner membrane');
    expect(within(panel).getByRole('button', { name: 'Add card' })).toBeEnabled();
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));

    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Cloze text' }), 'The matrix');
    expect(within(panel).getByRole('button', { name: 'Add card' })).toBeDisabled();
  });

  it('keep the card written when it could not be saved, to save again', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();
    app.refuseNext('updateDocument');

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), 'The inner membrane');
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent('couldn’t save');
    expect(within(panel).getByRole('textbox', { name: 'Front' })).toHaveValue('What folds into cristae?');
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));
    await waitFor(() =>
      expect(app.stored('n1')?.flashcard).toEqual({
        front: 'What folds into cristae?',
        back: 'The inner membrane',
        hint: '',
      }),
    );
  });

  it('hold the card written still until its save lands', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();
    const release = app.hold();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), 'The inner membrane');
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));

    expect(within(panel).getByRole('textbox', { name: 'Back' })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    release();
    await waitFor(() => expect(within(panel).queryByRole('textbox', { name: 'Back' })).not.toBeInTheDocument());
    expect(app.stored('n1')?.flashcard?.back).toBe('The inner membrane');
  });

  it('offer no other card to write while one is being written', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ cloze: webStored.cloze });
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));

    expect(within(panel).getByRole('button', { name: 'Edit cloze' })).toBeDisabled();
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    await user.click(within(panel).getByRole('button', { name: 'Edit cloze' }));
    expect(within(panel).getByRole('button', { name: 'Add flashcard' })).toBeDisabled();
  });

  it('count what is typed as kept, as a reload brings it back, unless the browser refuses to keep it', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();
    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));

    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'What folds');
    expect(typedText()).toBe('interrupted');

    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), ' into cristae?');
    expect(typedText()).toBe('note-lost');

    refuse.mockRestore();
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(typedText()).toBe('interrupted');
  });

  it('leave the note as it was when cancelled', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), 'The inner membrane');
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));

    expect(within(panel).getByRole('button', { name: 'Add flashcard' })).toBeInTheDocument();
    expect(app.stored('n1')).not.toHaveProperty('flashcard');
  });

  it('leave the note when removed, keeping the other card', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ flashcard: webStored.flashcard, cloze: webStored.cloze });
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Edit flashcard' }));
    await user.click(within(panel).getByRole('button', { name: 'Remove card' }));

    await waitFor(() => expect(app.stored('n1')).not.toHaveProperty('flashcard'));
    expect(app.stored('n1')?.cloze).toEqual(webStored.cloze);
    expect(within(panel).getByRole('heading', { name: 'Cards · 1' })).toBeInTheDocument();
  });

  it('open empty to be written by hand, the AI drafting none, on a note it could draft from', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ content: 'Mitochondria have two membranes, and the inner one folds into cristae.' });
    const ai = fakeAi(app.firebase, {
      flashcard: () => ({ front: 'What folds into cristae?', back: 'The inner membrane', hint: '' }),
      cloze: () => ({ title: '', text: 'The inner membrane folds into {{cristae}}.', answers: ['cristae'] }),
    });
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    let form = await within(panel).findByRole('form', { name: 'New flashcard' });
    expect(within(form).getByRole('textbox', { name: 'Front' })).toHaveValue('');
    expect(within(form).getByRole('textbox', { name: 'Back' })).toHaveValue('');
    expect(within(form).queryByRole('button', { name: 'Redraft' })).toBeNull();
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await user.click(within(panel).getByRole('button', { name: 'Add cloze' }));
    form = await within(panel).findByRole('form', { name: 'New cloze' });
    expect(within(form).getByRole('textbox', { name: 'Cloze text' })).toHaveValue('');
    expect(within(form).queryByRole('button', { name: 'Redraft' })).toBeNull();

    expect(ai.sent).toEqual([]);
  });

  it('offer no AI draft when edited', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({
      content: 'Mitochondria have two membranes, and the inner one folds into cristae.',
      flashcard: webStored.flashcard,
    });
    const ai = fakeAi(app.firebase, {
      flashcard: () => ({ front: 'What folds into cristae?', back: 'The inner membrane', hint: '' }),
    });
    app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Edit flashcard' }));
    const form = await within(panel).findByRole('form', { name: 'Edit flashcard' });

    expect(within(form).getByRole('textbox', { name: 'Front' })).toHaveValue(webStored.flashcard.front);
    expect(within(form).queryByRole('button', { name: 'Redraft' })).toBeNull();
    expect(ai.sent).toEqual([]);
  });

  it('come up in revision once added', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    const { router } = app.open('/notes/n1');
    const panel = await details();

    await user.click(within(panel).getByRole('button', { name: 'Add flashcard' }));
    await user.type(within(panel).getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');
    await user.type(within(panel).getByRole('textbox', { name: 'Back' }), 'The inner membrane');
    await user.click(within(panel).getByRole('button', { name: 'Add card' }));
    await waitFor(() => expect(app.stored('n1')?.flashcard).toBeDefined());
    await act(() => router.navigate('/revision/session?notes=n1'));

    const card = await screen.findByRole('article', { name: 'Flashcard' });
    expect(within(card).getByText('What folds into cristae?')).toBeInTheDocument();
  });
});

describe('the next review', () => {
  /** A local time `days` days from today. */
  const inDays = (days: number, hours = 9) => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hours).toISOString();
  };
  const cards = async () => {
    const panel = await details();
    return within(panel).getByRole('heading', { name: /^Cards/ }).closest('section')!;
  };

  it.each([
    ['today, for a note overdue', inDays(-3), 'Next review today'],
    ['today, for a note due later today', inDays(0, 23), 'Next review today'],
    ['tomorrow', inDays(1), 'Next review tomorrow'],
    ['in days, within a month', inDays(12), 'Next review in 12 days'],
  ])('is shown beside the cards heading: %s', async (_, nextReviewDate, said) => {
    const app = noteApp();
    app.mitochondria({ reviewData: { repetitions: 2, nextReviewDate } });
    app.open('/notes/n1');

    expect(await within(await cards()).findByText(said)).toBeInTheDocument();
  });

  it('is shown as a date beyond a month', async () => {
    const app = noteApp();
    const later = new Date(inDays(60));
    app.mitochondria({ reviewData: { repetitions: 6, nextReviewDate: later.toISOString() } });
    app.open('/notes/n1');

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    expect(await within(await cards()).findByText(new RegExp(`^Next review ${later.getDate()} ${months[later.getMonth()]}`))).toBeInTheDocument();
  });

  it('is not shown for a note out of revision', async () => {
    const app = noteApp();
    app.mitochondria({ reviewData: { repetitions: 2 } });
    app.open('/notes/n1');

    expect(within(await cards()).queryByText(/Next review/)).not.toBeInTheDocument();
  });

  it('says a note in an archived deck is not revised', async () => {
    const app = noteApp();
    const old = app.deck('Old deck', { isArchived: true });
    app.mitochondria({ topicId: old, reviewData: { repetitions: 2, nextReviewDate: inDays(-1) } });
    app.open('/notes/n1');

    expect(await within(await cards()).findByText('Not in revision while its deck is archived')).toBeInTheDocument();
    expect(within(await cards()).queryByText(/Next review/)).not.toBeInTheDocument();
  });

  it('says an archived note is not revised', async () => {
    const app = noteApp();
    app.mitochondria({ isArchived: true, reviewData: { repetitions: 2, nextReviewDate: inDays(-1) } });
    app.open('/notes/n1');

    expect(await within(await cards()).findByText('Not in revision while archived')).toBeInTheDocument();
    expect(within(await cards()).queryByText(/Next review/)).not.toBeInTheDocument();
  });

  it('follows the note when it is reviewed elsewhere', async () => {
    const app = noteApp();
    app.mitochondria({ reviewData: { repetitions: 2, nextReviewDate: inDays(-1) } });
    app.open('/notes/n1');
    expect(await within(await cards()).findByText('Next review today')).toBeInTheDocument();

    await act(() => app.storage.write('updateDocument', app.userId, 'n1', { reviewData: { repetitions: 3, nextReviewDate: inDays(4) } }));

    expect(await within(await cards()).findByText('Next review in 4 days')).toBeInTheDocument();
  });

  it('is shown for a new note once it is created', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.open('/notes/new');
    expect(within(await cards()).queryByText(/Next review/)).not.toBeInTheDocument();

    await typeInNote(user, 'Krebs');

    expect(await within(await cards()).findByText(/^Next review/, {}, saved)).toBeInTheDocument();
  });
});

describe('a card being written', () => {
  type App = ReturnType<typeof noteApp>;
  type Opened = ReturnType<App['open']>;

  /** Goes to Home and back, as the sidebar and the browser's Back button do. */
  async function leaveAndComeBack(user: ReturnType<typeof userEvent.setup>, { router }: Opened) {
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Note details' })).not.toBeInTheDocument());
    await act(() => router.navigate(-1));
    return details();
  }

  it('is there when you come back to the note, and on the note only once you add it', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Add cloze' }));
    await user.type(screen.getByRole('textbox', { name: 'Title (optional)' }), 'Yield');
    await user.type(screen.getByRole('textbox', { name: 'Cloze text' }), '{{{{ATP}} yields');

    const panel = await leaveAndComeBack(user, opened);

    const form = await within(panel).findByRole('form', { name: 'New cloze' });
    expect(within(form).getByRole('textbox', { name: 'Title (optional)' })).toHaveValue('Yield');
    expect(within(form).getByRole('textbox', { name: 'Cloze text' })).toHaveValue('{{ATP}} yields');
    expect(form).not.toContainElement(document.activeElement as HTMLElement);
    expect(app.stored('n1')).not.toHaveProperty('cloze');
    await user.click(within(form).getByRole('button', { name: 'Add card' }));
    await waitFor(() => expect(app.stored('n1')?.cloze).toMatchObject({ title: 'Yield', text: '{{ATP}} yields' }));
  });

  it('is there, over the card it edits, when you come back to the note', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ flashcard: { front: 'What folds?', back: 'The membrane', hint: '' } });
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Edit flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Back' }), ' inside');

    const panel = await leaveAndComeBack(user, opened);

    const form = await within(panel).findByRole('form', { name: 'Edit flashcard' });
    expect(within(form).getByRole('textbox', { name: 'Front' })).toHaveValue('What folds?');
    expect(within(form).getByRole('textbox', { name: 'Back' })).toHaveValue('The membrane inside');
    expect(app.stored('n1')?.flashcard?.back).toBe('The membrane');
  });

  it('is gone when you come back to the note once cancelled', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Add flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Front' }), 'What folds?');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    const panel = await leaveAndComeBack(user, opened);

    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(within(panel).queryByRole('form')).not.toBeInTheDocument();
  });

  it('is gone when you come back to the note once added, though the card has changed on another device since', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Add flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Front' }), 'What folds?');
    await user.type(screen.getByRole('textbox', { name: 'Back' }), 'The membrane');
    await user.click(screen.getByRole('button', { name: 'Add card' }));
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());
    const newer = { front: 'What folds?', back: 'The inner membrane', hint: '' };
    await act(() => app.storage.write('updateDocument', app.userId, 'n1', { flashcard: newer }));

    const panel = await leaveAndComeBack(user, opened);

    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(within(panel).queryByRole('form')).not.toBeInTheDocument();
    expect(within(panel).getByText('The inner membrane')).toBeInTheDocument();
  });

  it('is there, as last typed, when you come back to the note though the browser has no room to store it', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Add flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Front' }), 'What');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    await user.type(screen.getByRole('textbox', { name: 'Front' }), ' folds?');

    const panel = await leaveAndComeBack(user, opened);

    const form = await within(panel).findByRole('form', { name: 'New flashcard' });
    expect(within(form).getByRole('textbox', { name: 'Front' })).toHaveValue('What folds?');
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
  });

  it('is not reopened when it says only what the note’s card does', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria({ flashcard: { front: 'What folds?', back: 'The membrane', hint: '' } });
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Edit flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Back' }), 's{Backspace}');

    const panel = await leaveAndComeBack(user, opened);

    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(within(panel).queryByRole('form')).not.toBeInTheDocument();
  });

  it('is gone once the browser forgets the account', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    const opened = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Add flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');
    clearKeptOutsideStorage(app.userId);

    const panel = await leaveAndComeBack(user, opened);

    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(within(panel).queryByRole('form')).not.toBeInTheDocument();
  });

  it('is not shown on another note', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    app.mitochondria();
    app.note({ id: 'n2', title: 'Ribosomes' });
    const { router } = app.open('/notes/n1');
    await user.click(within(await details()).getByRole('button', { name: 'Add flashcard' }));
    await user.type(screen.getByRole('textbox', { name: 'Front' }), 'What folds into cristae?');

    await act(() => router.navigate('/notes/n2'));

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Ribosomes'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(within(await details()).queryByRole('form')).not.toBeInTheDocument();
  });
});

describe('offline', () => {
  it('says AI is paused, and Quiz me says it needs a connection', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const app = noteApp();
    app.mitochondria();
    app.open('/notes/n1');

    expect(await within(await details()).findByText(/AI suggestions are paused/)).toBeInTheDocument();
    const quiz = screen.getByRole('button', { name: 'Quiz me' });
    expect(quiz).toBeDisabled();
    expect(quiz).toHaveAccessibleDescription('Quiz me needs a connection.');
  });

  it('keeps the details and cards working', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    const app = noteApp();
    const cells = app.deck('Cell Biology');
    app.mitochondria();
    app.open('/notes/n1');

    await chooseDeck(user, 'Ungrouped', 'Cell Biology');

    await waitFor(() => expect(app.stored('n1')?.topicId).toBe(cells));
  });
});

describe('a new note', () => {
  it('takes a deck once it holds text', async () => {
    const user = userEvent.setup();
    const app = noteApp();
    const cells = app.deck('Cell Biology');
    const { router } = app.open('/notes/new');
    const panel = await details();
    expect(within(panel).getByRole('button', { name: 'Deck: Ungrouped' })).toBeDisabled();

    await typeInNote(user, 'Krebs');
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Deck: Ungrouped' })).toBeEnabled());
    await chooseDeck(user, 'Ungrouped', 'Cell Biology');

    const id = router.state.location.pathname.split('/').pop()!;
    await waitFor(() => expect(app.stored(id)).toMatchObject({ content: 'Krebs', topicId: cells }), saved);
  });
});
