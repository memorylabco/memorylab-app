import { createStudyAgent, WRITE_TOOLS } from '@memorylab/agent';
import { aiClient } from '@memorylab/agent/ai';
import extensionThread from '@memorylab/agent/test/extensionThread.json';
import { completionReply, fakeAiEndpoint, finishingReply, generatingReply, streamReply } from '@memorylab/agent/test/fakeAiEndpoint';
import { createDocument, createNote, getDocument, listedConnections, saveConnection, storePull, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { putCaretAtEnd } from '../test/caret';
import {
  ai,
  ask,
  COMPLETION,
  goOffline,
  goOnline,
  lastSent,
  lastUserMessage,
  openApp,
  openStudyAi,
  panel,
  selectText,
  STREAM,
} from './test/studyAiApp';
import { nodeStorage } from '../test/nodeStorage';
import { typedText } from '../update/typedText';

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

/** A thread the phone's Study AI drafted a note in, as its storage keeps it. */
async function threadDraftedOnThePhone() {
  const { db, storage } = nodeStorage();
  const userId = 'phone-user';
  const phoneAi = fakeAiEndpoint('https://phone.test/api', 'phone-token');
  const send = (path: string, init: RequestInit) =>
    phoneAi.fetch(`https://phone.test/api${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), 'X-USER-AUTH': 'phone-token' } });
  const agent = createStudyAgent({ storage, userId: () => userId, ai: aiClient(send), api: send }, { drafting: true });
  const threadId = await agent.createThread('Ubiquitous');
  const draft = { title: 'Ubiquitous', content: 'Found everywhere.', flashcard: { front: 'Ubiquitous?', back: 'Found everywhere', hint: '' } };
  phoneAi.reply(STREAM, streamReply({ toolCalls: [{ id: 'call_1', name: 'draft_note', arguments: JSON.stringify(draft) }] }));
  phoneAi.reply(STREAM, streamReply({ content: 'Drafted a note on ubiquitous.' }));
  await agent.sendMessage('Add the word ubiquitous', threadId);
  return getDocument(db, userId, threadId)!;
}

describe('the cursor', () => {
  const box = () => within(panel()).getByRole('textbox', { name: 'Ask Study AI' });

  it('is in the question box when Study AI opens, and back on its button when it closes', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);

    expect(box()).toHaveFocus();
    await user.keyboard('Why cristae?');
    expect(box()).toHaveValue('Why cristae?');

    await user.click(within(panel()).getByRole('button', { name: 'Close Study AI' }));
    expect(screen.getByRole('button', { name: 'Open Study AI' })).toHaveFocus();
  });

  it('is in the question box when a new thread starts', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'Hello.' }));
    await ask(user, 'Hi');
    await within(panel()).findByText('Hello.');

    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));

    expect(box()).toHaveFocus();
  });
});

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
    putCaretAtEnd(editor.lastElementChild ?? editor);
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
    putCaretAtEnd(editor.lastElementChild ?? editor);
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

describe('tables, formulas and lists in an answer', () => {
  async function answered(content: string, question = 'Compare them') {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content }));
    await ask(user, question);
    return within(panel()).findByRole('group', { name: 'Answer' });
  }

  it('shows a table as a table, its cells formatted and their web addresses left out', async () => {
    const answer = await answered(
      'Compare:\n\n| War | Years |\n| --- | ---: |\n| **First** Punic | 264–241 BC<br>23 years |\n| Second | See [a map](https://example.com/map) https://example.com/x|\n\nRome won.',
    );

    const table = within(answer).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['War', 'Years']);
    expect(within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['First Punic', '264–241 BC23 years'],
      ['Second', 'See a map'],
    ]);
    expect(within(table).getByRole('strong')).toHaveTextContent('First');
    expect(answer).not.toHaveTextContent('---');
    expect(answer).not.toHaveTextContent('example.com');
  });

  it.each([
    ['in brackets', 'So:\n\\[\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n\\]\nholds.', 1],
    ['of one line in brackets', '\\[ F = ma \\]', 1],
    ['in a sentence', 'Take \\(a_1\\) and $b_2$, and $$c_3$$.', 3],
    ['in a list and a table', '- \\(E = mc^2\\)\n\n| Name | Formula |\n| --- | --- |\n| Force | $F = ma$ |', 2],
  ])('shows formulas %s as maths', async (_, content, count) => {
    const answer = await answered(content);

    await waitFor(() => expect(within(answer).getAllByRole('math')).toHaveLength(count));
    expect(answer.textContent).not.toMatch(/\\[[\]()]|\$/);
  });

  it('keeps a formula holding a bar in its own cell, and prices in theirs', async () => {
    const answer = await answered(
      '| Name | Formula | Price ($)|Cost ($)|\n| --- | --- | --- | --- |\n| Elastic | $|E_d| > 1$ | $5 | $10 |\n| Given | \\(P(A|B)\\) | US$ | A$ |',
    );

    const cells = () => within(answer).getAllByRole('row').map((row) => [...row.children]);
    await waitFor(() => expect(within(answer).getAllByRole('math')).toHaveLength(2));
    expect(cells().map((row) => row.length)).toEqual([4, 4, 4]);
    expect(cells().map((row) => row.slice(2).map((cell) => cell.textContent))).toEqual([
      ['Price ($)', 'Cost ($)'],
      ['$5', '$10'],
      ['US$', 'A$'],
    ]);
    expect(cells().slice(1).map((row) => row[1]!.querySelector('annotation')!.textContent)).toEqual(['|E_d| > 1', 'P(A|B)']);
  });

  it('keeps a formula holding a bar in its cell in a table without outer bars, after code in its row too', async () => {
    const answer = await answered('A | B | C\n---|---|---\n$|E_d|>1$ | elastic | `a` $|x|$');

    await waitFor(() => expect(within(answer).getAllByRole('math')).toHaveLength(2));
    const [first, second, third] = within(answer).getAllByRole('cell');
    expect(first!.querySelector('annotation')).toHaveTextContent('|E_d|>1');
    expect(second).toHaveTextContent(/^elastic$/);
    expect(third!.querySelector('annotation')).toHaveTextContent('|x|');
  });

  it.each([
    ['|$10|$x+3$|', ['$10', 'x+3']],
    ['|$10|$|x|$|', ['$10', '|x|']],
    ['|$|a|$,$|b|$|$P(A|B)$|', ['|a|,|b|', 'P(A|B)']],
    ['| `code` with $|x|$ | result |', ['code with |x|', 'result']],
  ])('keeps the cells of the row %s apart', async (row, cells) => {
    const answer = await answered(`| A | B |\n|---|---|\n${row}`);

    await waitFor(() => expect(within(answer).getAllByRole('math')).not.toHaveLength(0));
    const read = (cell: HTMLElement) => {
      const copy = cell.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.formula-inline').forEach((formula) => formula.replaceWith(formula.querySelector('annotation')!.textContent!));
      return copy.textContent;
    };
    expect(within(answer).getAllByRole('cell').map(read)).toEqual(cells);
  });

  it('shows an indented code block as written, and still cuts web addresses from a nested list', async () => {
    const answer = await answered('Type:\n\n    [[red|x]] and https://test.test\n\n1. Read\n    - See https://example.com/x first');

    expect(within(answer).getByRole('code')).toHaveTextContent('[[red|x]] and https://test.test');
    expect(answer).not.toHaveTextContent('example.com');
  });

  it('leaves the formulas in the note beside it to its editor, which draws them over their text', async () => {
    openApp('/notes/force', (db, userId) => {
      createNote(db, userId, 'force', { title: 'Force', content: 'Force is $F_1$ here.\n\n$$ F = ma $$', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'So $F$.' }));
    await ask(user, 'What is force?');
    await within(panel()).findByRole('math');

    const editor = await screen.findByRole('textbox', { name: 'Note' });

    const sources = () => Array.from(editor.querySelectorAll('.note-formula-source'), (source) => source.textContent);
    await waitFor(() => expect(sources()).toEqual(['$F_1$', '$$ F = ma $$']));
  });

  it('keeps amounts of money as text', async () => {
    const answer = await answered('It rose from $5 to $10, or (US$) 7 against (A$) 11, and code like `$a$` stays.');

    expect(answer).toHaveTextContent('It rose from $5 to $10, or (US$) 7 against (A$) 11, and code like $a$ stays.');
    expect(within(answer).queryByRole('math')).not.toBeInTheDocument();
  });

  it("shows a formula it can't read as it was written", async () => {
    const answer = await answered('Then \\(\\notacommand{x}\\) follows.');

    expect(answer).toHaveTextContent('Then \\notacommand{x} follows.');
  });

  it('shows a divider as a line, and numbered steps with nested points and second lines as one list', async () => {
    const answer = await answered('1. **Heat**\nWarm the pan.\n2. **Fry**\n   - Oil first\n   - Then eggs\n\n---\n\nServe.');

    expect(within(answer).getByRole('separator')).toBeInTheDocument();
    const [steps, points] = within(answer).getAllByRole('list');
    expect([...steps!.children].map((item) => item.firstChild!.textContent)).toEqual(['Heat\nWarm the pan.', 'Fry']);
    expect(within(points!).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Oil first', 'Then eggs']);
  });

  it.each([
    ['Compare $x = \\frac{1}', 'Compare'],
    ['It cost $5 or $10, and $x_1', 'It cost $5 or $10, and'],
    ['It cost $5 at first', 'It cost $5 at first'],
  ])('holds back a formula begun with one dollar sign while it is written, and not money: %s', async (written, shown) => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, generatingReply(written));
    await ask(user, 'Compare them');

    const text = await within(panel()).findByText(/^(Compare|It cost)/, { selector: '.study-ai-reply *' });
    expect(text.textContent!.trim()).toBe(shown);
  });

  it('keeps the table it was writing, and so its scroll place, once the answer is finished', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    const { reply, finish } = finishingReply('| A | B |\n| --- | --- |\n| 1 | 2 |\n\nDone.');
    ai.reply(STREAM, reply);
    await ask(user, 'Compare them');
    const table = await within(panel()).findByRole('table');

    finish();

    const answer = await within(panel()).findByRole('group', { name: 'Answer' });
    expect(within(answer).getByRole('table')).toBe(table);
  });

  it('keeps the table and the formula it was writing when it wrote something before looking in the notes too', async () => {
    openApp('/', (db, userId) => {
      createNote(db, userId, 'krebs', { title: 'Krebs cycle', content: 'In the matrix.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, streamReply({ content: 'I will look.\n\n', toolCalls: [{ id: 'call_1', name: 'search_notes', arguments: '{"query":"krebs"}' }] }));
    const { reply, finish } = finishingReply('| A | B |\n| --- | --- |\n| 1 | 2 |\n\n$$ F = ma $$\n\nDone.');
    ai.reply(STREAM, reply);
    await ask(user, 'Compare them');
    const table = await within(panel()).findByRole('table');
    const formula = await within(panel()).findByRole('math');
    expect(within(panel()).getByText('I will look.')).toBeInTheDocument();

    finish();

    const answer = await within(panel()).findByRole('group', { name: 'Answer' });
    expect(within(answer).getByRole('table')).toBe(table);
    expect(within(answer).getByRole('math')).toBe(formula);
    expect(within(panel()).getAllByText('I will look.')).toHaveLength(1);
  });

  it('reads the same while it is being written, holding back a formula or a table not yet begun in full', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, generatingReply('Compare:\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThe formula:\n\n\\[ x = \\frac{1}'));
    await ask(user, 'Compare them');

    expect(await within(panel()).findByRole('table')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('The formula:');
    expect(panel()).not.toHaveTextContent('frac');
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
    expect(code.textContent!.trimEnd()).toBe('if ready:\n    if  done:\n        stop()');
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

describe('a question left without an answer', () => {
  const failed = () => ({ response: new Response('Server error', { status: 500 }), calls: [] });
  const asked = (question: string) => within(screen.getByRole('log', { name: 'Conversation' })).getAllByText(question);

  it('says so, and Try again asks it in the same thread without repeating it', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, failed());
    await ask(user, 'Why do cristae matter?');

    const alert = await within(panel()).findByRole('alert');
    expect(alert).toHaveTextContent('Study AI couldn’t answer.');
    ai.reply(STREAM, streamReply({ content: 'More room.' }));
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await within(panel()).findByText('More room.')).toBeInTheDocument();
    expect(asked('Why do cristae matter?')).toHaveLength(1);
    expect(lastSent().body.messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(within(panel()).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps Try again after it fails once more, and drops it for the next question', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, failed());
    await ask(user, 'First');
    ai.reply(STREAM, failed());
    await user.click(await within(panel()).findByRole('button', { name: 'Try again' }));
    await within(panel()).findByRole('button', { name: 'Try again' });
    expect(asked('First')).toHaveLength(1);

    ai.reply(STREAM, streamReply({ content: 'Second answer.' }));
    await ask(user, 'Second');

    await within(panel()).findByText('Second answer.');
    expect(within(panel()).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows Try again in a thread opened later', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Cristae'));
    ai.reply(STREAM, failed());
    await ask(user, 'Why do cristae matter?');
    await within(panel()).findByRole('button', { name: 'Cristae' });
    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));
    expect(within(panel()).queryByRole('alert')).not.toBeInTheDocument();

    await user.click(within(panel()).getByRole('button', { name: 'New thread' }));
    await user.click(await screen.findByRole('menuitem', { name: /Cristae/ }));

    ai.reply(STREAM, streamReply({ content: 'More room.' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Try again' }));
    expect(await within(panel()).findByText('More room.')).toBeInTheDocument();
    expect(asked('Why do cristae matter?')).toHaveLength(1);
  });

  it('keeps the question on screen, and asks it again, when its thread could not be made', async () => {
    const { refuseNext } = openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    refuseNext('createDocument');
    await ask(user, 'Why do cristae matter?');

    const again = await within(panel()).findByRole('button', { name: 'Try again' });
    expect(asked('Why do cristae matter?')).toHaveLength(1);
    ai.reply(STREAM, streamReply({ content: 'More room.' }));
    await user.click(again);

    expect(await within(panel()).findByText('More room.')).toBeInTheDocument();
    expect(asked('Why do cristae matter?')).toHaveLength(1);
  });

  it('is not said of an answer the user stopped', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, generatingReply('Cristae are'));
    await ask(user, 'Why do cristae matter?');
    await within(panel()).findByText('Cristae are');

    await user.click(within(panel()).getByRole('button', { name: 'Stop' }));

    await within(panel()).findByRole('button', { name: 'Send' });
    expect(within(panel()).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it.each([
    ['before anything is written', undefined],
    ['part-way', 'Cristae are'],
  ])('can be asked again once back online, when the connection dropped %s', async (_, written) => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, generatingReply(written));
    await ask(user, 'Why do cristae matter?');
    await waitFor(() => expect(ai.sent.filter((request) => request.path === STREAM)).toHaveLength(1));
    if (written) await within(panel()).findByText(written);
    goOffline();
    await within(panel()).findByRole('button', { name: 'Send' });
    expect(within(panel()).queryByRole('alert')).not.toBeInTheDocument();

    goOnline();
    ai.reply(STREAM, streamReply({ content: 'Cristae are folds.' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Try again' }));

    expect(await within(panel()).findByText('Cristae are folds.')).toBeInTheDocument();
    expect(within(panel()).queryByText('Cristae are')).not.toBeInTheDocument();
    expect(asked('Why do cristae matter?')).toHaveLength(1);
  });

  it('is not said of an answer finished and saved as the connection dropped', async () => {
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
    goOffline();
    release();
    await within(panel()).findByRole('button', { name: 'Send' });

    goOnline();

    expect(await within(panel()).findAllByText('Final answer.')).toHaveLength(1);
    expect(asked('Question')).toHaveLength(1);
    expect(within(panel()).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('can be asked again only online, in a thread opened offline too', async () => {
    openApp('/');
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(COMPLETION, completionReply('Cristae'));
    ai.reply(STREAM, failed());
    await ask(user, 'Why do cristae matter?');
    await within(panel()).findByRole('button', { name: 'Cristae' });
    await user.click(within(panel()).getByRole('button', { name: 'Start a new thread' }));
    goOffline();
    await user.click(await within(panel()).findByRole('button', { name: /Cristae/ }));
    await within(panel()).findByText('Why do cristae matter?', { selector: '.study-ai-user' });
    expect(within(panel()).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();

    goOnline();
    ai.reply(STREAM, streamReply({ content: 'More room.' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Try again' }));

    expect(await within(panel()).findByText('More room.')).toBeInTheDocument();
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

  it('opens a thread the phone drafted notes in, with its messages, and carries it on', async () => {
    const drafted = await threadDraftedOnThePhone();
    openApp('/', (db, userId) => {
      storePull(db, userId, [{ ...drafted, userId, _deleted: false, serverEtag: '"1"' }], { token: 'save-1' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);

    await user.click(within(panel()).getByRole('button', { name: 'New thread' }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Ubiquitous/ }));

    expect(await within(panel()).findByText('Drafted a note on ubiquitous.')).toBeInTheDocument();
    expect(within(panel()).getByText('Add the word ubiquitous')).toBeInTheDocument();
    ai.reply(STREAM, streamReply({ content: 'It means found everywhere.' }));
    await ask(user, 'What does it mean?');
    await within(panel()).findByText('It means found everywhere.');
    expect(lastSent().body.preset).toBe('agent');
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

  it('shows the text a rewrite gives a note, and the text it replaces, before Apply', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['get_notes_by_id', { noteId: 'sleep' }]));
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', content: 'Every night you pass through **four** phases.\n\n- N1\n- REM' }]));
    await ask(user, 'Rewrite my note on sleep');

    const review = await card('1 change to review');

    const after = within(review).getByRole('group', { name: 'New text' });
    expect(after).toHaveTextContent('Every night you pass through four phases.');
    expect(within(after).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['N1', 'REM']);
    expect(within(review).getByRole('group', { name: 'Text it replaces' })).toHaveTextContent('Stages of sleep.');
    expect(getDocument(db, userId, 'sleep')).toMatchObject({ content: 'Stages of sleep.' });
  });

  it('says which links in a rewrite go to no note', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['get_notes_by_id', { noteId: 'sleep' }]));
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', content: 'Compare [[naps|Naps]] with [[Dreams]] each night.' }]));
    await ask(user, 'Rewrite my note on sleep');

    const review = await card('1 change to review');

    expect(within(review).getByRole('group', { name: 'New text' })).toHaveTextContent('Compare Naps with Dreams (no note linked) each night.');
  });

  it('marks the words a small edit changes in a note', async () => {
    openApp('/', (db, userId) => {
      createNote(db, userId, 'sleep', { title: 'Sleep', content: 'A night has three stages, and each lasts about ninety minutes.', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['get_notes_by_id', { noteId: 'sleep' }]));
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', content: 'A night has four stages, and each lasts about ninety minutes.' }]));
    await ask(user, 'Fix the number of stages');

    const review = await card('1 change to review');

    expect(within(review).getByRole('deletion')).toHaveTextContent(/^three$/);
    expect(within(review).getByRole('insertion')).toHaveTextContent(/^four$/);
    expect(within(review).getByRole('group', { name: 'Changes to its text' })).toHaveTextContent('about ninety minutes.');
  });

  it('shows what a rewrite replaces as the note is now, after an edit made while the review waits', async () => {
    const { storage, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['get_notes_by_id', { noteId: 'sleep' }]));
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', content: 'Every night you pass through four phases.' }]));
    await ask(user, 'Rewrite my note on sleep');
    const review = await card('1 change to review');

    await act(() => storage.write('updateDocument', userId, 'sleep', { content: 'Typed since by hand.' }));

    await waitFor(() => expect(within(review).getByRole('group', { name: 'Text it replaces' })).toHaveTextContent('Typed since by hand.'));
  });

  it('counts edits to a change as text to lose while it is unticked, until they are applied', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['get_notes_by_id', { noteId: 'sleep' }]));
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', content: 'Every night you pass through four phases.' }]));
    await ask(user, 'Rewrite my note on sleep');
    const review = await card('1 change to review');
    await user.click(within(review).getByRole('button', { name: 'Edit' }));
    await user.type(within(review).getByRole('textbox', { name: 'Text' }), ' REM is last.');

    await user.click(within(review).getByRole('checkbox'));
    expect(within(review).queryByRole('textbox')).not.toBeInTheDocument();
    expect(typedText()).toBe('lost');

    await user.click(within(review).getByRole('checkbox'));
    ai.reply(STREAM, streamReply({ content: 'Rewritten.' }));
    await user.click(within(review).getByRole('button', { name: 'Apply 1 change' }));
    await within(panel()).findByText('Rewritten.');
    await waitFor(() => expect(typedText()).toBe('kept'));
  });

  it('applies a rewrite with its title and text as edited', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['get_notes_by_id', { noteId: 'sleep' }]));
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', content: 'Every night you pass through four phases.' }]));
    await ask(user, 'Rewrite my note on sleep');
    const review = await card('1 change to review');

    await user.click(within(review).getByRole('button', { name: 'Edit' }));
    const title = within(review).getByRole('textbox', { name: 'Title' });
    expect(title).toHaveValue('Sleep');
    await user.type(title, ' stages');
    const text = within(review).getByRole('textbox', { name: 'Text' });
    expect(text).toHaveValue('Every night you pass through four phases.');
    await user.type(text, ' REM is last.');
    ai.reply(STREAM, streamReply({ content: 'Rewritten.' }));
    await user.click(within(review).getByRole('button', { name: 'Apply 1 change' }));

    await within(panel()).findByText('Rewritten.');
    expect(getDocument(db, userId, 'sleep')).toMatchObject({
      title: 'Sleep stages',
      content: 'Every night you pass through four phases. REM is last.',
    });
  });

  it('shows the text, tags and web addresses of a new note without pressing Edit', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(
      STREAM,
      toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in **N2**. See [a guide](https://example.com/n2).', deckId: null, deckTitle: null, tags: ['brain', 'waves'] }]),
    );
    await ask(user, 'Add a note on spindles');

    const review = await card('1 change to review');

    expect(within(review).getByRole('group', { name: 'Text' })).toHaveTextContent('Bursts in N2. See a guide (https://example.com/n2).');
    expect(review).toHaveTextContent('#brain, #waves');
  });

  it('says a new note will be in no deck, before Apply and after, and tells Study AI', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]));
    await ask(user, 'Add a note on spindles');

    const review = await card('1 change to review');
    expect(review).toHaveTextContent('Create note Spindles, not in a deck');
    ai.reply(STREAM, streamReply({ content: 'Added.' }));
    await user.click(within(review).getByRole('button', { name: 'Apply 1 change' }));

    expect(await card('1 change applied')).toHaveTextContent('Create note Spindles, not in a deck');
    expect(toolAnswers()).toEqual([expect.stringContaining('in no deck')]);
  });

  it('offers no change that would change nothing', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', addTags: ['brain'] }]));
    ai.reply(STREAM, streamReply({ content: 'It has that tag already.' }));
    await ask(user, 'Tag my sleep note brain');

    expect(await within(panel()).findByText('It has that tag already.')).toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: /^Apply/ })).toBeNull();
  });

  it('says which notes a bulk change would leave as they are', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['bulk_update_notes', { noteIds: ['sleep', 'naps'], addTags: ['brain'] }]));
    await ask(user, 'Tag my sleep notes brain');

    const review = await card('1 change to review');

    expect(review).toHaveTextContent('Change 1 note: add #brain');
    const list = within(review).getByRole('list', { name: 'Notes to change' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Sleep stays as it is', 'Naps']);
  });

  it('shows the text of a note it would delete', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['delete_note', { id: 'sleep' }]));
    await ask(user, 'Delete my note on sleep');

    const review = await card('1 change to review');

    expect(within(review).getByRole('group', { name: 'Text it deletes' })).toHaveTextContent('Stages of sleep.');
  });

  it('names every note it would move, with the deck each one leaves', async () => {
    const titles = ['N1', 'N2', 'N3', 'REM', 'Spindles', 'K-complexes'];
    openApp('/', (db, userId) => {
      createDocument(db, { id: 'rest', userId, contentType: 'deck', title: 'Rest' });
      createDocument(db, { id: 'brain', userId, contentType: 'deck', title: 'Brain' });
      for (const title of titles) createNote(db, userId, title, { title, content: '', tags: [], topicId: 'brain' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['move_note', { noteIds: titles, deckId: 'rest' }]));
    await ask(user, 'File my sleep notes');

    const review = await card('1 change to review');

    const list = within(review).getByRole('list', { name: 'Notes to move' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(titles.map((title) => `${title} from Brain`));
  });

  it('says a note is already in the deck only when it is, not when its deck has the same name', async () => {
    openApp('/', (db, userId) => {
      createDocument(db, { id: 'one', userId, contentType: 'deck', title: 'Week 1' });
      createDocument(db, { id: 'two', userId, contentType: 'deck', title: 'Week 1' });
      createNote(db, userId, 'moves', { title: 'Moves', content: '', tags: [], topicId: 'one' });
      createNote(db, userId, 'stays', { title: 'Stays', content: '', tags: [], topicId: 'two' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['move_note', { noteIds: ['moves', 'stays'], deckId: 'two' }]));
    await ask(user, 'File my notes');

    const list = within(await card('1 change to review')).getByRole('list', { name: 'Notes to move' });

    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Moves from Week 1', 'Stays already in Week 1']);
  });

  it('names every note a bulk change would make', async () => {
    const titles = ['N1', 'N2', 'N3', 'REM', 'Spindles', 'K-complexes'];
    openApp('/', (db, userId) => {
      for (const title of titles) createNote(db, userId, title, { title, content: '', tags: [], topicId: null });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['bulk_update_notes', { noteIds: titles, addTags: ['sleep'] }]));
    await ask(user, 'Tag my sleep notes');

    const list = within(await card('1 change to review')).getByRole('list', { name: 'Notes to change' });

    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(titles);
  });

  it('shows the description of a deck it would create', async () => {
    openApp('/', (db, userId) => {
      createDocument(db, { id: 'health', userId, contentType: 'topic', title: 'Health' });
    });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['create_deck', { title: 'Naps', topicId: 'health', description: 'Short sleep in the day' }]));
    await ask(user, 'Make a deck on naps');

    expect(await card('1 change to review')).toHaveTextContent('Short sleep in the day');
  });

  it('applies only the changes left ticked, with the new note as edited', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }], ['archive_note', { id: 'naps' }]));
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

  it('has nothing to apply once a change is put back as the note is', async () => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['update_note', { id: 'naps', title: 'Power naps' }]));
    await ask(user, 'Rename naps');
    const review = await card('1 change to review');

    await user.click(within(review).getByRole('button', { name: 'Edit' }));
    const title = within(review).getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Naps');

    expect(review).toHaveTextContent('Edit NapsNothing to change');
    expect(within(review).getByRole('button', { name: 'Apply 0 changes' })).toBeDisabled();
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
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: null, deckTitle: null }]));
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

  it('brings a deleted note back with its connections on Undo, once the server has deleted them', async () => {
    const { db, userId } = openApp('/', seedSleep);
    const connected = saveConnection(db, userId, { fromNoteId: 'naps', toNoteId: 'sleep', relation: 'partOf', reason: 'A nap is light sleep.' });
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['delete_note', { id: 'naps' }]));
    await ask(user, 'Delete my note on naps');
    ai.reply(STREAM, streamReply({ content: 'Deleted.' }));
    await user.click(within(await card('1 change to review')).getByRole('button', { name: 'Apply 1 change' }));
    const applied = await card('1 change applied');
    storePull(db, userId, [{ ...connected, _deleted: true, serverEtag: '"deleted"' }], { token: 'after' });

    await user.click(within(applied).getByRole('button', { name: 'Undo' }));

    expect(await card('Changes undone')).toBeInTheDocument();
    expect(listedConnections(db, userId, 'naps')).toEqual([expect.objectContaining({ title: 'Sleep', reason: 'A nap is light sleep.' })]);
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
    ai.reply(STREAM, toolCalls(['create_note', { title: 'Spindles', content: 'Bursts in N2.', deckId: 'rest', deckTitle: null }], ['archive_note', { id: 'naps' }]));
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

  it.each([
    ['applied', 'Apply 1 change'],
    ['cancelled', 'Cancel'],
  ])('offers only Copy under the reply to changes %s, and everything under the next answer', async (_, button) => {
    openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['archive_note', { id: 'naps' }]));
    await ask(user, 'Archive naps');
    ai.reply(STREAM, streamReply({ content: 'That is settled.' }));
    await user.click(within(await card('1 change to review')).getByRole('button', { name: button }));

    await within(panel()).findByText('That is settled.');
    const reply = await within(panel()).findByRole('group', { name: 'Answer' });
    expect(within(reply).getAllByRole('button').map((action) => action.textContent || action.getAttribute('aria-label'))).toEqual(['Copy answer']);

    ai.reply(STREAM, streamReply({ content: 'Short sleep.' }));
    await ask(user, 'What are naps?');
    await waitFor(() => expect(within(panel()).getAllByRole('group', { name: 'Answer' })).toHaveLength(2));
    expect(within(panel()).getAllByRole('group', { name: 'Answer' })[1]).toHaveTextContent('Make a flashcard');
  });

  it('offers only Copy under the reply to changes asked for after an explanation, which keeps its own actions', async () => {
    openApp('/notes/naps', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    const editor = await screen.findByRole('textbox', { name: 'Note' });
    await within(editor).findByText('Short sleep.');
    selectText(editor, 'Short sleep');
    ai.reply(STREAM, streamReply({ content: 'A nap is brief.' }));
    await user.click(await within(panel()).findByRole('button', { name: 'Explain the selection' }));
    await within(panel()).findByRole('group', { name: 'Explanation' });
    ai.reply(STREAM, toolCalls(['update_note', { id: 'sleep', addTags: ['rest'] }]));
    await ask(user, 'Tag my sleep note');
    ai.reply(STREAM, streamReply({ content: 'Tagged.' }));
    await user.click(within(await card('1 change to review')).getByRole('button', { name: 'Apply 1 change' }));

    const reply = await within(panel()).findByRole('group', { name: 'Answer' });
    expect(reply).toHaveTextContent('Tagged.');
    expect(within(reply).getAllByRole('button').map((action) => action.textContent || action.getAttribute('aria-label'))).toEqual(['Copy answer']);
    const explanation = within(panel()).getByRole('group', { name: 'Explanation' });
    expect(explanation).toHaveTextContent('A nap is brief.');
    expect(within(explanation).getByRole('button', { name: 'Save as note' })).toBeInTheDocument();
  });

  it('says nothing was changed when the changes could not be saved', async () => {
    const { db, userId, refuseNext } = openApp('/', seedSleep);
    const user = userEvent.setup();
    await openStudyAi(user);
    ai.reply(STREAM, toolCalls(['archive_note', { id: 'sleep' }]));
    await ask(user, 'Archive sleep');
    refuseNext('applyStudyAiTurn');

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
      create_note: [{ title: 'Spindles', content: 'Bursts.', deckId: 'rest', deckTitle: null }, 'Create note Spindles in Rest'],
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
