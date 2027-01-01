import type { ContentDocument } from '@memorylab/core';
import { createDocument, getDocument } from '@memorylab/storage';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { putCaretAtEnd } from '../test/caret';
import { FakeFirebase } from '../test/fakeFirebase';
import { closeApps, openApp } from '../test/renderApp';
import { testStorage } from '../test/testStorage';

// Saves wait for a pause in typing.
const saved = { timeout: 4000 };

beforeEach(() => {
  localStorage.clear();
});

afterEach(closeApps);

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (value = '') => (value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' });
const item = (value = '') => ({ type: 'listItem', content: [paragraph(value)] });
const bullets = (...values: string[]) => ({ type: 'bulletList', content: values.map(item) });
const doc = (...blocks: unknown[]) => ({ type: 'doc', content: blocks });

function openPage(content: unknown) {
  const firebase = new FakeFirebase({ signedInAs: 'ada@example.com', restoredBeforeSubscribing: true });
  let userId = '';
  firebase.onUserChanged((user) => (userId = user?.id ?? ''))();
  const { db, storage } = testStorage();
  createDocument(db, { id: 'p1', userId, contentType: 'page', title: 'Week 3', content: content as ContentDocument['content'] });
  openApp('/pages/p1', firebase, storage);
  const blocks = () => (getDocument(db, userId, 'p1')?.content as unknown as { content: unknown[] }).content;
  return { blocks };
}

const editor = () => screen.findByRole('textbox', { name: 'Page' });

/** Types at the end of the page's last line, or of the one `line` finds. */
async function type(keys: string, line: (body: HTMLElement) => Element | null = (body) => body.lastElementChild) {
  const user = userEvent.setup();
  const body = await editor();
  await user.click(body);
  putCaretAtEnd(line(body) ?? body);
  await user.keyboard(keys);
  return user;
}

const menu = () => screen.findByRole('listbox', { name: 'Format this line' });
const noMenu = () => expect(screen.queryByRole('listbox', { name: 'Format this line' })).not.toBeInTheDocument();
const options = async () => within(await menu()).getAllByRole('option').map((option) => option.getAttribute('aria-label'));
const highlighted = async () => within(await menu()).getByRole('option', { selected: true }).getAttribute('aria-label');

describe('typing / on an empty line of a page', () => {
  it('offers headings, lists and code', async () => {
    openPage(doc(paragraph('Rome.'), paragraph()));

    await type('/');

    expect(await options()).toEqual(['Heading 1', 'Heading 2', 'Heading 3', 'Bulleted list', 'Numbered list', 'Code']);
  });

  it.each([
    ['Heading 1', { type: 'heading', attrs: { level: 1 }, content: [text('Wars')] }],
    ['Heading 2', { type: 'heading', attrs: { level: 2 }, content: [text('Wars')] }],
    ['Heading 3', { type: 'heading', attrs: { level: 3 }, content: [text('Wars')] }],
    ['Bulleted list', bullets('Wars')],
    ['Numbered list', { type: 'orderedList', attrs: { start: 1, type: null }, content: [item('Wars')] }],
    ['Code', { type: 'codeBlock', attrs: { language: null }, content: [text('Wars')] }],
  ])('makes the line a %s when it is picked, without the /, and typing goes on in it', async (name, block) => {
    const app = openPage(doc(paragraph('Rome.'), paragraph()));
    const user = await type('/');

    await user.click(within(await menu()).getByRole('option', { name }));
    noMenu();
    await user.keyboard('Wars');

    await waitFor(() => expect(app.blocks().slice(0, 2)).toEqual([paragraph('Rome.'), block]), saved);
  });

  it('moves the highlight with Down and Up, wrapping round, and picks the one highlighted with Enter', async () => {
    const app = openPage(doc(paragraph()));

    const user = await type('/');
    expect(await highlighted()).toBe('Heading 1');
    await user.keyboard('{ArrowUp}');
    expect(await highlighted()).toBe('Code');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(await highlighted()).toBe('Heading 2');
    await user.keyboard('{Enter}Wars');

    await waitFor(() => expect(app.blocks()[0]).toEqual({ type: 'heading', attrs: { level: 2 }, content: [text('Wars')] }), saved);
  });

  it.each([
    ['list', ['Bulleted list', 'Numbered list']],
    ['HEAD', ['Heading 1', 'Heading 2', 'Heading 3']],
    ['h2', ['Heading 2']],
    ['numbered l', ['Numbered list']],
  ])('narrows to what is typed after it, as with %s', async (typed, left) => {
    openPage(doc(paragraph()));

    await type(`/${typed}`);

    expect(await options()).toEqual(left);
  });

  it('takes away what was typed after the / as well', async () => {
    const app = openPage(doc(paragraph()));

    await type('/num{Enter}Wars');

    await waitFor(() => expect(app.blocks()[0]).toMatchObject({ type: 'orderedList', content: [item('Wars')] }), saved);
  });

  it('closes on Escape, keeping the / as text', async () => {
    const app = openPage(doc(paragraph()));

    const user = await type('/');
    await menu();
    await user.keyboard('{Escape}');
    noMenu();
    await user.keyboard('h');
    noMenu();

    await waitFor(() => expect(app.blocks()[0]).toEqual(paragraph('/h')), saved);
  });

  it('leaves a path as text, and Enter starts the next line', async () => {
    const app = openPage(doc(paragraph()));

    await type('/usr/bin');
    noMenu();
    await userEvent.setup().keyboard('{Enter}holds programs');

    await waitFor(() => expect(app.blocks()).toEqual([paragraph('/usr/bin'), paragraph('holds programs')]), saved);
  });

  it('gives the / back on Undo, and the line its format as it was', async () => {
    const app = openPage(doc(paragraph('Rome.'), paragraph()));

    const user = await type('/');
    await user.click(within(await menu()).getByRole('option', { name: 'Code' }));
    await user.keyboard('{Control>}z{/Control}');

    await waitFor(() => expect(app.blocks()).toEqual([paragraph('Rome.'), paragraph('/')]), saved);
  });

  it('formats only that line of a list', async () => {
    const app = openPage(doc(bullets('Carthage', '', 'Gaul')));

    const user = await type('/', (body) => body.querySelectorAll('li p')[1]!);
    await user.click(within(await menu()).getByRole('option', { name: 'Numbered list' }));
    await user.keyboard('Sicily');

    await waitFor(
      () => expect(app.blocks().slice(0, 3)).toMatchObject([bullets('Carthage'), { type: 'orderedList', content: [item('Sicily')] }, bullets('Gaul')]),
      saved,
    );
  });

  it('keeps a list’s line in it when the same kind of list is picked', async () => {
    const app = openPage(doc(bullets('Carthage', '')));

    const user = await type('/', (body) => body.querySelectorAll('li p')[1]!);
    await user.click(within(await menu()).getByRole('option', { name: 'Bulleted list' }));
    await user.keyboard('Sicily');

    await waitFor(() => expect(app.blocks()[0]).toEqual(bullets('Carthage', 'Sicily')), saved);
  });
});

describe('typing / elsewhere in a page', () => {
  it.each([
    ['after text', doc(paragraph('either')), undefined],
    ['in code', doc({ type: 'codeBlock', attrs: { language: null } }), (body: HTMLElement) => body.querySelector('pre code')],
    [
      'in a table’s cell',
      doc({ type: 'codeBlock', attrs: { language: 'markdown' }, content: [text('| War | |\n| --- | --- |\n| First | |')] }),
      (body: HTMLElement) => [...body.querySelectorAll('td')].at(-1)!.firstElementChild,
    ],
  ])('%s opens no menu', async (_where, content, line) => {
    openPage(content);

    await type('/', line);

    expect((await editor()).textContent).toContain('/');
    noMenu();
  });

  it('opens none on a line that already starts with one', async () => {
    openPage(doc(paragraph('/'), paragraph('Rome.')));

    await type('{Shift}', (body) => body.firstElementChild);

    noMenu();
  });
});

it('says so on an empty page', async () => {
  openPage(doc(paragraph()));

  expect((await editor()).querySelector('[data-placeholder]')).toHaveAttribute('data-placeholder', expect.stringMatching(/press \/ for headings, lists and code/));
});
