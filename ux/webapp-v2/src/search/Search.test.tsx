import { deckSwatches } from '@memorylab/core';
import { createDocument, deleteDocument, updateDocument } from '@memorylab/storage';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeDatabase } from '../home/test/openHome';
import type { Storage } from '../storage/storage';
import { closeApps, currentPath, openApp } from '../test/renderApp';

const [orange] = deckSwatches;

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const heading = (text: string) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
const doc = (...blocks: unknown[]) => ({ type: 'doc', content: blocks });

let home: ReturnType<typeof homeDatabase>;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  home = homeDatabase();
});

afterEach(() => {
  closeApps();
  vi.restoreAllMocks();
});

function page(id: string, title: string, content: unknown, fields: Record<string, unknown> = {}) {
  return createDocument(home.db, { id, userId: home.userId, contentType: 'page', title, content, ...fields });
}

async function openSearch(path = '/', storage: Storage = home.storage) {
  const user = userEvent.setup();
  openApp(path, home.firebase, storage);
  await screen.findByRole('navigation', { name: 'Main' });
  await user.click(screen.getByRole('button', { name: /^Search/ }));
  const dialog = screen.getByRole('dialog', { name: 'Search' });
  return { user, dialog };
}

const search = () => screen.getByRole('dialog', { name: 'Search' });
const field = () => within(search()).getByLabelText('Search notes, decks and pages');
// The options for notes, decks and pages, leaving out the last one, which asks Study AI.
const results = () => within(search()).queryAllByRole('option').filter((option) => !option.textContent?.startsWith('Ask Study AI about'));
const resultTexts = () => results().map((option) => option.textContent);
const marksIn = (option: HTMLElement) => [...option.querySelectorAll('mark')].map((mark) => mark.textContent);

describe('⌘K search', () => {
  beforeEach(() => {
    createDocument(home.db, { id: 'biology', userId: home.userId, contentType: 'topic', title: 'Biology' });
    home.deck('cells', 'Cell Biology', { topicId: 'biology', customization: { color: orange.hex } });
    home.deck('mito-deck', 'Mitochondria drills');
    home.note('structure', { title: 'Mitochondria — structure', content: 'Two membranes; the inner one folds into cristae.', topicId: 'cells' });
    home.note('respiration', {
      title: 'Cellular respiration',
      content: '## Where\n\nGlycolysis in the cytoplasm; the rest in the **mitochondria**, see [[Krebs cycle]].',
      topicId: 'cells',
    });
    home.note('unrelated', { title: 'Spanish verbs', content: 'ser y estar' });
    page('week-3', 'Week 3 — Energy', doc(heading('Reading'), paragraph('Mitchell’s chemiosmotic theory and the mitochondrial membrane.')));
  });

  it('finds notes by their title or text, decks by their title, and pages by their text, in groups', async () => {
    const { user } = await openSearch();

    await user.keyboard('mitochond');

    await waitFor(() => expect(results()).toHaveLength(4));
    expect(within(search()).getByRole('group', { name: 'Notes · 2' })).toBeInTheDocument();
    expect(within(search()).getByRole('group', { name: 'Decks · 1' })).toBeInTheDocument();
    expect(within(search()).getByRole('group', { name: 'Pages · 1' })).toBeInTheDocument();
    expect(resultTexts().join('\n')).not.toContain('Spanish verbs');
    expect(within(search()).getByRole('group', { name: 'Notes · 2' })).toHaveTextContent('Mitochondria — structure');
    expect(within(search()).getByRole('group', { name: 'Notes · 2' })).toHaveTextContent('Cellular respiration');
    expect(within(search()).getByRole('group', { name: 'Decks · 1' })).toHaveTextContent('Mitochondria drills');
    expect(within(search()).getByRole('group', { name: 'Pages · 1' })).toHaveTextContent('Week 3 — Energy');
  });

  it('shows each result’s deck or parent page and a snippet of its text, without markdown or JSON', async () => {
    page('chem', 'Chemistry', doc(paragraph('Moles')));
    page('acids', 'Acids', doc(paragraph('An acid gives up a proton, as in the mitochondria’s gradient.')), { parentId: 'chem' });
    const { user } = await openSearch();

    await user.keyboard('mitochondria');

    const respiration = await within(search()).findByRole('option', { name: /^Cellular respiration/ });
    expect(respiration).toHaveTextContent('Cell Biology · Where Glycolysis in the cytoplasm; the rest in the mitochondria, see Krebs cycle.');
    const acids = within(search()).getByRole('option', { name: /^Acids/ });
    expect(acids).toHaveTextContent('Chemistry · An acid gives up a proton, as in the mitochondria’s gradient.');
    for (const text of resultTexts()) {
      expect(text).not.toMatch(/\*\*|\[\[|##|"type"|paragraph/);
    }
  });

  it('shows a table as its cells’ text, and a formula without its dollar signs', async () => {
    home.note('wars', { title: 'Wars', content: '| War | Note |\n| --- | --- |\n| Punic | [[n2\\|Rome]] |' });
    home.note('mass', { title: 'Mass', content: 'Punicum: $E = mc^2$ costs $5' });
    const { user } = await openSearch();

    await user.keyboard('punic');

    expect(await within(search()).findByRole('option', { name: /^Wars/ })).toHaveTextContent(/War Note Punic Rome$/);
    expect(within(search()).getByRole('option', { name: /^Mass/ })).toHaveTextContent(/Punicum: E = mc\^2 costs \$5$/);
  });

  it('finds a note by its text as it reads, not as the editor escaped it', async () => {
    home.note('names', { title: 'Names', content: 'Python joins words as in snake\\_case.' });
    const { user } = await openSearch();

    await user.keyboard('snake_case');

    expect(await within(search()).findByRole('option', { name: /^Names/ })).toBeInTheDocument();
  });

  it('shows the characters the editor escapes without their backslashes', async () => {
    home.note('pasted', { title: 'Pasted', content: '\\- bullet\\_b with snake\\_case, 4 \\= 24 and \\<b>osmotic\\</b>' });
    const { user } = await openSearch();

    await user.keyboard('osmotic');

    expect(await within(search()).findByRole('option', { name: /^Pasted/ })).toHaveTextContent('- bullet_b with snake_case, 4 = 24 and <b>osmotic</b>');
  });

  it('finds a note by its tag, with or without the #, and shows the tag that matched', async () => {
    home.note('krebs', { title: 'Krebs cycle', content: 'Makes ATP.', topicId: 'cells', tags: ['energy', 'exam-1'] });
    const { user } = await openSearch();

    await user.keyboard('#exam');

    const found = await within(search()).findByRole('option', { name: /^Krebs cycle/ });
    expect(found).toHaveTextContent('Cell Biology · #exam-1 · Makes ATP.');
    expect(marksIn(found)).toEqual(['#exam']);
    expect(results()).toHaveLength(1);

    await user.clear(field());
    await user.keyboard('atp exam');
    await waitFor(() => expect(marksIn(within(search()).getByRole('option', { name: /^Krebs cycle/ }))).toEqual(['exam', 'ATP']));

    await user.clear(field());
    await user.keyboard('krebs');
    await waitFor(() => expect(within(search()).getByRole('option', { name: /^Krebs cycle/ })).toHaveTextContent('Cell Biology · Makes ATP.'));
  });

  it('matches what a page says, not the JSON it is stored as', async () => {
    page('typing', 'Touch typing', doc(paragraph('Practise every day.')));
    page('fonts', 'Fonts', doc(paragraph('Choose a type that reads well.')));
    const { user } = await openSearch();

    await user.keyboard('type');
    await within(search()).findByRole('option', { name: /^Fonts/ });
    expect(within(search()).getByRole('group', { name: 'Pages · 1' })).toBeInTheDocument();

    await user.clear(field());
    await user.keyboard('paragraph');
    await within(search()).findByText('Nothing matches “paragraph”');
    expect(results()).toEqual([]);
  });

  it('matches the text of a page v1 stored as HTML, not its tags', async () => {
    page('v1', 'From v1', '<p>Light <strong>reactions</strong> split water.</p>');
    const { user } = await openSearch();

    await user.keyboard('strong');
    await within(search()).findByText('Nothing matches “strong”');

    await user.clear(field());
    await user.keyboard('reactions split');
    expect(await within(search()).findByRole('option', { name: /^From v1/ })).toHaveTextContent('Light reactions split water.');
  });

  it('shows archived notes, decks and pages, marked as archived, and never deleted ones', async () => {
    home.note('old', { title: 'Old mitochondria notes', isArchived: true });
    home.deck('old-deck', 'Mitochondria, last year', { isArchived: true });
    page('old-page', 'Mitochondria reading', doc(paragraph('Old')), { isArchived: true });
    home.note('gone', { title: 'Deleted mitochondria note' });
    deleteDocument(home.db, home.userId, 'gone');
    home.deck('gone-deck', 'Deleted mitochondria deck');
    deleteDocument(home.db, home.userId, 'gone-deck');
    page('gone-page', 'Deleted mitochondria page', doc(paragraph('Gone')));
    deleteDocument(home.db, home.userId, 'gone-page');
    const { user } = await openSearch();

    await user.keyboard('mitochondria');

    const archived = await within(search()).findByRole('option', { name: /^Old mitochondria notes/ });
    expect(archived).toHaveTextContent('Archived');
    expect(within(search()).getByRole('option', { name: /^Mitochondria, last year/ })).toHaveTextContent('Archived');
    expect(within(search()).getByRole('option', { name: /^Mitochondria reading/ })).toHaveTextContent('Archived');
    expect(within(search()).getByRole('option', { name: /^Mitochondria — structure/ })).not.toHaveTextContent('Archived');
    expect(resultTexts().join('\n')).not.toContain('Deleted');
  });

  it('finds a note by its flashcard or cloze', async () => {
    home.note('card', { title: 'Organelles', content: 'Parts of a cell.', flashcard: { front: 'Powerhouse of the cell?', back: 'The **mitochondrion**' } });
    home.note('blank', { title: 'Photosynthesis', content: '', cloze: { text: 'It happens in the {{chloroplast\nstroma}}, a *fluid*.' } });
    const { user } = await openSearch();

    await user.keyboard('powerhouse');
    expect(await within(search()).findByRole('option', { name: /^Organelles/ })).toHaveTextContent('Powerhouse of the cell?');

    await user.clear(field());
    await user.keyboard('mitochondrion');
    expect(await within(search()).findByRole('option', { name: /^Organelles/ })).toHaveTextContent(/The mitochondrion$/);

    await user.clear(field());
    await user.keyboard('chloroplast');
    expect(await within(search()).findByRole('option', { name: /^Photosynthesis/ })).toHaveTextContent('It happens in the chloroplast stroma, a fluid.');
  });

  it('keeps the match in its snippet after a long word', async () => {
    home.note('url', { title: 'Sources', content: `See https://example.com/${'a'.repeat(200)}/chloroplast for more.` });
    const { user } = await openSearch();

    await user.keyboard('chloroplast');

    expect(await within(search()).findByRole('option', { name: /^Sources/ })).toHaveTextContent(/chloroplast for more\.$/);
  });

  it('opens the highlighted result with Enter, moving with the arrow keys, and closes', async () => {
    const { user } = await openSearch('/notes');

    await user.keyboard('mitochond');
    await waitFor(() => expect(results()).toHaveLength(4));
    expect(results()[0]).toHaveAttribute('data-highlighted');

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{ArrowDown}');
    expect(within(search()).getByRole('option', { name: /^Mitochondria drills/ })).toHaveAttribute('data-highlighted');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(currentPath()).toBe('/decks/mito-deck'));
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Mitochondria drills' })).toBeInTheDocument();
  });

  it('opens a note and a page at their own paths', async () => {
    const first = await openSearch();
    await first.user.keyboard('cristae');
    await within(search()).findByRole('option', { name: /^Mitochondria — structure/ });
    await first.user.keyboard('{Enter}');
    await waitFor(() => expect(currentPath()).toBe('/notes/structure'));
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();

    await first.user.keyboard('{Meta>}k{/Meta}');
    await first.user.keyboard('chemiosmotic');
    await within(search()).findByRole('option', { name: /^Week 3/ });
    await first.user.keyboard('{Enter}');
    await waitFor(() => expect(currentPath()).toBe('/pages/week-3'));
  });

  it('opens the highlighted result in a new tab with Cmd+Enter, leaving this tab and its search as they were', async () => {
    // jsdom opens no tabs.
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = await openSearch('/notes');
    await user.keyboard('mitochond');
    await waitFor(() => expect(results()).toHaveLength(4));
    await user.keyboard('{ArrowDown}{ArrowDown}');

    await user.keyboard('{Meta>}{Enter}{/Meta}');

    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened.mock.calls[0]![0]).toBe('/decks/mito-deck');
    expect(opened.mock.calls[0]![1]).toBe('_blank');
    expect(currentPath()).toBe('/notes');
    expect(field()).toHaveValue('mitochond');
    expect(field()).toHaveFocus();
    expect(within(search()).getByRole('option', { name: /^Mitochondria drills/ })).toHaveAttribute('data-highlighted');
  });

  it('opens the highlighted result in a new tab with Ctrl+Enter off Apple devices, and not with the Windows key', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32');
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = await openSearch('/notes');
    await user.keyboard('cristae');
    await within(search()).findByRole('option', { name: /^Mitochondria/ });

    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(opened).not.toHaveBeenCalled();

    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened.mock.calls[0]![0]).toBe('/notes/structure');
    expect(currentPath()).toBe('/notes');
    expect(search()).toBeInTheDocument();
  });

  it('makes each result a link to its own path, for the browser to open in a new tab', async () => {
    const { user } = await openSearch();

    await user.keyboard('mitochond');

    await waitFor(() => expect(results()).toHaveLength(4));
    expect(within(search()).getByRole('option', { name: /^Mitochondria — structure/ })).toHaveAttribute('href', '/notes/structure');
    expect(within(search()).getByRole('option', { name: /^Mitochondria drills/ })).toHaveAttribute('href', '/decks/mito-deck');
    expect(within(search()).getByRole('option', { name: /^Week 3/ })).toHaveAttribute('href', '/pages/week-3');
  });

  it('opens a result clicked without a modifier in this tab', async () => {
    const { user } = await openSearch('/notes');
    await user.keyboard('mitochond');
    await waitFor(() => expect(results()).toHaveLength(4));

    await user.click(within(search()).getByRole('option', { name: /^Mitochondria drills/ }));

    await waitFor(() => expect(currentPath()).toBe('/decks/mito-deck'));
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
  });

  it('names the key that opens a result in a new tab, as each platform has it', async () => {
    const mac = await openSearch();
    expect(within(search()).getByText('to open in a new tab').closest('span')).toHaveTextContent('⌘ ↵ to open in a new tab');
    await mac.user.keyboard('{Escape}');
    closeApps();

    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64');
    await openSearch();
    expect(within(search()).getByText('to open in a new tab').closest('span')).toHaveTextContent('Ctrl ↵ to open in a new tab');
  });

  it('closes with Escape, staying where you were, and opens empty next time', async () => {
    const { user } = await openSearch('/notes');

    await user.keyboard('mitochond');
    await waitFor(() => expect(results().length).toBeGreaterThan(0));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();
    expect(currentPath()).toBe('/notes');
    await user.keyboard('{Meta>}k{/Meta}');
    expect(field()).toHaveValue('');
    expect(results()).toEqual([]);
  });

  it('shows a write made while it is open', async () => {
    const { user } = await openSearch();
    await user.keyboard('glycolysis');
    await within(search()).findByRole('option', { name: /^Cellular respiration/ });

    await home.storage.write('updateDocument', home.userId, 'unrelated', { title: 'Glycolysis steps' });

    expect(await within(search()).findByRole('option', { name: /^Glycolysis steps/ })).toBeInTheDocument();
  });

  it('lists a capped number of the matches, with the count of them all', async () => {
    for (let i = 0; i < 300; i++) home.note(`many-${i}`, { title: `Enzyme ${i}`, content: 'Speeds up a reaction.' });
    const { user } = await openSearch();

    await user.keyboard('enzyme');

    expect(await within(search()).findByRole('group', { name: 'Notes · 300' })).toBeInTheDocument();
    expect(results().length).toBeGreaterThan(0);
    expect(results().length).toBeLessThan(300);
  });

  it('lists notes whose title matches before those that only mention it', async () => {
    home.note('mentions', { title: 'Organelles', content: 'Ribosomes, the Golgi and the mitochondria.' });
    updateDocument(home.db, home.userId, 'structure', { title: 'Mitochondria — structure' });
    const { user } = await openSearch();

    await user.keyboard('mitochondria');

    const notes = await within(search()).findByRole('group', { name: 'Notes · 3' });
    expect(within(notes).getAllByRole('option')[0]).toHaveTextContent(/^Mitochondria — structure/);
  });

  it('finds what holds every word typed, in any order, and marks each word', async () => {
    page('acids', 'Acids', doc(paragraph('A gradient of protons across the membrane.')));
    const { user } = await openSearch();

    await user.keyboard('mitochondria cytoplasm');
    const respiration = await within(search()).findByRole('option', { name: /^Cellular respiration/ });
    expect(results()).toHaveLength(1);
    expect(marksIn(respiration)).toEqual(['cytoplasm', 'mitochondria']);

    await user.clear(field());
    await user.keyboard('drills mito');
    expect(marksIn(await within(search()).findByRole('option', { name: /^Mitochondria drills/ }))).toEqual(['Mito', 'drills']);

    await user.clear(field());
    await user.keyboard('membrane acids');
    const acids = await within(search()).findByRole('option', { name: /^Acids/ });
    expect(results()).toHaveLength(1);
    expect(marksIn(acids)).toEqual(['Acids', 'membrane']);
  });

  it('lists what holds the exact text before what holds its words apart', async () => {
    home.note('exact', { title: 'Organelles', content: 'The inner membrane folds.' });
    home.note('apart', { title: 'Membrane, inner', content: 'Edited later.' });
    page('p-exact', 'Reading', doc(paragraph('On the inner membrane.')));
    page('p-apart', 'Membrane, inner', doc(paragraph('Edited later.')));
    updateDocument(home.db, home.userId, 'apart', { content: 'Edited last.' });
    updateDocument(home.db, home.userId, 'p-apart', { parentId: null });
    const { user } = await openSearch();

    await user.keyboard('inner membrane');

    const notes = await within(search()).findByRole('group', { name: 'Notes · 3' });
    expect(within(notes).getAllByRole('option')[0]).toHaveTextContent(/^Organelles/);
    const pages = within(search()).getByRole('group', { name: 'Pages · 2' });
    expect(within(pages).getAllByRole('option')[0]).toHaveTextContent(/^Reading/);
  });

  it('finds either apostrophe by the other, and marks it', async () => {
    home.note('wall', { title: "The cell's wall" });
    const { user } = await openSearch();

    await user.keyboard('cell’s');
    expect(marksIn(await within(search()).findByRole('option', { name: /^The cell's wall/ }))).toEqual(["cell's"]);

    await user.clear(field());
    await user.keyboard("mitchell's");
    expect(marksIn(await within(search()).findByRole('option', { name: /^Week 3/ }))).toEqual(['Mitchell’s']);
  });

  it('shows the newest query’s results when an older reply arrives after it', async () => {
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
    const held: Storage = {
      ...home.storage,
      read: (async (name: string, ...args: unknown[]) => {
        const reply = home.storage.read(name as never, ...(args as [never]));
        if (name === 'search' && args[1] === 'mito') await firstHeld;
        return reply;
      }) as Storage['read'],
    };
    const { user } = await openSearch('/', held);

    await user.keyboard('mito');
    await user.keyboard('chondria drills');
    await within(search()).findByRole('option', { name: /^Mitochondria drills/ });
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(resultTexts()).toHaveLength(1);
    expect(results()[0]).toHaveTextContent(/^Mitochondria drills/);
  });

  it('says it could not search when storage fails, rather than showing the last results', async () => {
    const { user } = await openSearch();
    await user.keyboard('mito');
    await within(search()).findByRole('option', { name: /^Mitochondria drills/ });

    home.refuseReads('disk I/O error');
    await user.keyboard('c');

    expect(await within(search()).findByText('Couldn’t search this device. Try again.')).toBeInTheDocument();
    expect(results()).toEqual([]);
  });

  it('finds pages by their text in an account with thousands of pages, after one of them changes', async () => {
    home.db.transaction(() => {
      for (let i = 0; i < 5001; i++) page(`many-${i}`, `Field trip ${i}`, doc(paragraph(`Moraine number ${i}.`)));
    });
    const { user } = await openSearch();
    // Pasted, so each query is one search over every page.
    await user.paste('moraine number 17.');
    await within(search()).findByRole('option', { name: /^Field trip 17\b/ });

    await home.storage.write('updateDocument', home.userId, 'many-3', { title: 'Moraine number 17. revisited' });

    await within(search()).findByRole('option', { name: /^Moraine number 17\. revisited/ });
    expect(within(search()).getByRole('option', { name: /^Field trip 17\b/ })).toBeInTheDocument();
  }, 20_000);

  it('works offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { user } = await openSearch();

    await user.keyboard('cristae');

    expect(await within(search()).findByRole('option', { name: /^Mitochondria — structure/ })).toBeInTheDocument();
  });
});
