import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';

import { ScrollView } from 'react-native';
import { allNotes, createDocument, createNote, deleteDocument, getDocument, updateDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import type { Editor } from '@tiptap/core';
import { openAppDatabase } from './storage/appDatabase';
import { editorPage, editorText, selectInEditor, tapEditor, typeAtCursor } from './test/editorPage';
import { acceptIdToken, network, setOffline, user } from './test/fakes';
import { signedIn } from './test/signedIn';

let db: Database;

const respiration = 'Glycolysis splits glucose, see [[atp|ATP yield]]. Pyruvate feeds the next stage.';

// Notes written one after another, oldest first.
beforeEach(async () => {
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'cells', userId: user.id, contentType: 'deck', title: 'Cell Biology' });
  let now = 1_700_000_000_000;
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
  const note = (id: string, title: string, text = '', topicId: string | null = 'cells') =>
    createNote(db, user.id, id, { title, content: text, tags: [], topicId });
  note('atp', 'ATP yield', 'Counts ATP from each stage.', null);
  note('krebs', 'Krebs cycle', 'Acetyl-CoA joins oxaloacetate.');
  note('chain', 'Electron transport chain', 'NADH gives up electrons.');
  note('old', 'Krebs, archived');
  updateDocument(db, user.id, 'old', { isArchived: true });
  note('gone', 'Krebs, deleted');
  deleteDocument(db, user.id, 'gone');
  note('resp', 'Respiration and Krebs', respiration);
  clock.mockRestore();
});

async function open(url: string) {
  await renderRouter('./src/app', { initialUrl: url });
  await editorPage();
}

const openPicker = () => screen.findByTestId('link-picker');
const picker = () => screen.queryByTestId('link-picker');
const offered = () => within(screen.getByTestId('link-picker')).queryAllByRole('button', { name: /^Link to / }).map((row) => row.props.accessibilityLabel);
const searches = () => network.requests.filter((request) => request.url.pathname.endsWith('/notes/related'));

async function pick(name: string) {
  await fireEvent.press(await within(await openPicker()).findByRole('button', { name }));
  await waitFor(() => expect(picker()).toBeNull());
}

async function save() {
  const button = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(button).toBeEnabled());
  await fireEvent.press(button);
}

const saved = (title: string) => allNotes(db, user.id).find((note) => note.title === title)?.content;

test('[[ typed in a new note finds notes by title as typing goes on, and links the one chosen at the cursor', async () => {
  await open('/capture');
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Mitochondria');
  await tapEditor();
  await typeAtCursor('Home of the . Folded.');
  await tapEditor('Home of the ');

  await typeAtCursor('[[');
  expect(within(await openPicker()).getByText('Recent notes')).toBeVisible();
  expect(offered()).toEqual([
    'Link to Respiration and Krebs, Cell Biology',
    'Link to Electron transport chain, Cell Biology',
    'Link to Krebs cycle, Cell Biology',
    'Link to ATP yield, Ungrouped',
  ]);
  await typeAtCursor('kreb');
  await waitFor(() => expect(offered()).toEqual(['Link to Krebs cycle, Cell Biology', 'Link to Respiration and Krebs, Cell Biology']));
  expect(within(screen.getByTestId('link-picker')).getByText('Title matches')).toBeVisible();
  await pick('Link to Krebs cycle, Cell Biology');
  await typeAtCursor('!');

  await save();
  await waitFor(() => expect(saved('Mitochondria')).toBe('Home of the [[krebs|Krebs cycle]]!. Folded.'));
});

test('[[ typed in an existing note offers notes related to it too, but not the note itself nor those it links to', async () => {
  network.nearest = () => ['resp', 'old', 'atp', 'krebs', 'unsynced', 'chain'];
  await open('/note/resp');
  await tapEditor();

  await typeAtCursor(' [[kreb');

  const list = within(await openPicker());
  expect(await list.findByText('Related by meaning')).toBeVisible();
  await waitFor(() => expect(offered()).toEqual(['Link to Krebs cycle, Cell Biology', 'Link to Electron transport chain, Cell Biology']));
  await pick('Link to Electron transport chain, Cell Biology');
  await save();

  await waitFor(() => expect(saved('Respiration and Krebs')).toBe(`${respiration} [[chain|Electron transport chain]]`));
  expect(searches().map((request) => request.body)).toEqual([expect.objectContaining({ noteId: 'resp', title: 'Respiration and Krebs', exclude: ['atp'] })]);
});

test('Link a note in the toolbar opens the picker at the cursor, and finds the text selected', async () => {
  await open('/note/resp');
  await tapEditor();
  await selectInEditor('Pyruvate');

  await fireEvent.press(screen.getByRole('button', { name: 'Link a note' }));
  expect(within(await openPicker()).queryByText('Title matches')).toBeNull();
  await fireEvent.press(within(await openPicker()).getByRole('button', { name: 'Keep as text' }));
  await waitFor(() => expect(picker()).toBeNull());
  await selectInEditor('[[Pyruvate');
  await typeAtCursor('The ');
  await fireEvent.press(screen.getByRole('button', { name: 'Link a note' }));
  await openPicker();
  await typeAtCursor('elec');
  await pick('Link to Electron transport chain, Cell Biology');

  await save();
  await waitFor(() => expect(saved('Respiration and Krebs')).toBe(respiration.replace('Pyruvate', 'The [[chain|Electron transport chain]]')));
});

test.each([
  ['across paragraphs', 'First **bold** part.\n\nSecond part.', 'bold', 'Second', 'First **bold** part.\n\nSecond[[krebs|Krebs cycle]] part.'],
  ['across a link', 'See [[atp|ATP yield]] for more.', 'See', 'yield', 'See [[atp|ATP yield]][[krebs|Krebs cycle]] for more.'],
  ['with a bracket in it', 'See [ATP] for more.', 'See', 'ATP]', 'See [ATP][[krebs|Krebs cycle]] for more.'],
])('Link a note leaves text selected %s as it was, and links after it', async (_, text, first, last, linked) => {
  updateDocument(db, user.id, 'resp', { content: text });
  await open('/note/resp');
  await tapEditor();
  await selectInEditor(first, last);

  await fireEvent.press(screen.getByRole('button', { name: 'Link a note' }));
  await openPicker();
  await typeAtCursor('krebs c');
  await pick('Link to Krebs cycle, Cell Biology');
  await save();

  await waitFor(() => expect(saved('Respiration and Krebs')).toBe(linked));
});

test.each([1, 2, 5])('Link a note with the cursor %i characters into a link goes after the link, and leaves it a link', async (at) => {
  await open('/note/resp');
  await tapEditor();
  await selectInEditor('[[', 0);
  const page = await editorPage();
  const { editor } = page.document.querySelector('.ProseMirror') as unknown as { editor: Editor };
  await act(async () => void editor.commands.setTextSelection(editor.state.selection.from + at));

  await fireEvent.press(screen.getByRole('button', { name: 'Link a note' }));
  await pick('Link to Krebs cycle, Cell Biology');
  await save();

  await waitFor(() => expect(saved('Respiration and Krebs')).toBe(respiration.replace('yield]]', 'yield]][[krebs|Krebs cycle]]')));
});

test('a note with brackets in its title is linked by a name that opens again as the link', async () => {
  createNote(db, user.id, 'bio', { title: '[Bio] ATP synthase', content: '', tags: [], topicId: null });
  await open('/note/resp');
  await tapEditor();
  await typeAtCursor(' [[synthase');
  await pick('Link to [Bio] ATP synthase, Ungrouped');
  await save();
  await waitFor(() => expect(saved('Respiration and Krebs')).toBe(`${respiration} [[bio|(Bio) ATP synthase]]`));

  await screen.unmount();
  await open('/note/resp');

  const page = await editorPage();
  expect(page.document.querySelector('[data-note-id="bio"]')?.textContent).toBe('(Bio) ATP synthase');
});

test('Link a note is off in code, where [[ is not a link', async () => {
  updateDocument(db, user.id, 'resp', { content: '```\nmatrix\n```' });
  await open('/note/resp');
  await tapEditor();

  await waitFor(() => expect(screen.getByRole('button', { name: 'Link a note' })).toBeDisabled());
  await typeAtCursor('[[1, 2]');

  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(picker()).toBeNull();
});

test('a title no note has can be made a new note, linked where it was typed', async () => {
  await open('/note/resp');
  await tapEditor();

  await typeAtCursor(' [[Citric acid');
  await pick('Create note “Citric acid”');
  await save();

  await waitFor(() => expect(saved('Respiration and Krebs')).toMatch(/ \[\[[^|\]]+\|Citric acid\]\]$/));
  const id = /\[\[([^|\]]+)\|Citric acid\]\]$/.exec(String(saved('Respiration and Krebs')))![1];
  expect(getDocument(db, user.id, id)).toMatchObject({ contentType: 'note', title: 'Citric acid', content: '', topicId: null });
});

test('a title a note has already is not offered as a new note', async () => {
  await open('/note/resp');
  await tapEditor();

  await typeAtCursor(' [[krebs CYCLE');

  await waitFor(() => expect(offered()).toEqual(['Link to Krebs cycle, Cell Biology']));
  expect(within(screen.getByTestId('link-picker')).queryByRole('button', { name: /^Create note/ })).toBeNull();
});

test('Keep as text closes the picker and leaves what was typed, until another [[ is typed', async () => {
  await open('/note/resp');
  await tapEditor();
  await typeAtCursor(' [[kreb');

  await fireEvent.press(within(await openPicker()).getByRole('button', { name: 'Keep as text' }));
  await typeAtCursor('s');
  expect(picker()).toBeNull();
  expect(editorText()).toMatch(/ \[\[krebs$/);

  await typeAtCursor(' or [[atp');
  await waitFor(() => expect(offered()).toEqual(['Link to ATP yield, Ungrouped']));
});

test('the line being typed stays in sight above the picker', async () => {
  const scrolled = jest.spyOn(ScrollView.prototype, 'scrollTo');
  await open('/note/resp');
  const page = await editorPage();
  await tapEditor();
  const line = new page.DOMRect(0, 100, 40, 26);
  page.Range.prototype.getClientRects = () => [line] as unknown as DOMRectList;
  const layout = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 390, height } } });
  await fireEvent(screen.getByTestId('note-text'), 'layout', layout(250, 240));
  await fireEvent(screen.getByTestId('note-form'), 'layout', layout(0, 330));

  await typeAtCursor(' [[kreb');
  await openPicker();
  await fireEvent(screen.getByTestId('note-form'), 'layout', layout(0, 120));

  const { y } = scrolled.mock.lastCall![0] as { y: number };
  expect(y).toBeLessThanOrEqual(250 + line.top);
  expect(y + 120).toBeGreaterThanOrEqual(250 + line.bottom);
  scrolled.mockRestore();
});

test('the picker closes as the keyboard does', async () => {
  await open('/note/resp');
  await tapEditor();
  await typeAtCursor(' [[kreb');
  await openPicker();

  await fireEvent.press(screen.getByRole('button', { name: 'Hide keyboard' }));

  await waitFor(() => expect(picker()).toBeNull());
});

test('offline, the picker says related notes are off, asks for none, and still finds notes by title', async () => {
  network.nearest = () => ['chain'];
  setOffline(true);
  await open('/note/resp');
  await tapEditor();

  await typeAtCursor(' [[kreb');

  expect(await within(await openPicker()).findByText('You’re offline, so related notes are off.')).toBeVisible();
  expect(offered()).toEqual(['Link to Krebs cycle, Cell Biology']);
  expect(searches()).toEqual([]);
});

test('a new note written while offline is not sent for related notes once back online', async () => {
  network.nearest = () => ['chain'];
  setOffline(true);
  await open('/capture');
  expect(await screen.findByText(/^Offline\./)).toBeVisible();
  await tapEditor();
  await typeAtCursor('Mitochondria have two membranes. ');
  await act(async () => setOffline(false));
  await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());

  await typeAtCursor('[[kreb');

  await waitFor(() => expect(offered()).toEqual(['Link to Krebs cycle, Cell Biology', 'Link to Respiration and Krebs, Cell Biology']));
  expect(screen.queryByText('Related by meaning')).toBeNull();
  expect(searches()).toEqual([]);
});

test('a failed search for related notes leaves the notes found by title', async () => {
  network.nearest = () => ['chain'];
  network.relatedFails = true;
  await open('/note/resp');
  await tapEditor();

  await typeAtCursor(' [[kreb');

  await waitFor(() => expect(searches()).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText('Related by meaning')).toBeNull());
  expect(offered()).toEqual(['Link to Krebs cycle, Cell Biology']);
});

test('the same text is asked about once, however often the picker opens', async () => {
  network.nearest = () => ['chain'];
  await open('/note/resp');
  await tapEditor();
  await typeAtCursor(' [[kreb');
  await waitFor(() => expect(offered()).toContain('Link to Electron transport chain, Cell Biology'));

  await fireEvent.press(screen.getByRole('button', { name: 'Hide keyboard' }));
  await waitFor(() => expect(picker()).toBeNull());
  await tapEditor();

  await waitFor(() => expect(offered()).toContain('Link to Electron transport chain, Cell Biology'));
  expect(searches()).toHaveLength(1);
});

test('a note opened for editing while revising can be linked from too', async () => {
  updateDocument(db, user.id, 'resp', { reviewData: { nextReviewDate: '2020-01-01T00:00:00.000Z' } });
  await renderRouter('./src/app', { initialUrl: '/revision?note=resp&card=recall' });
  await fireEvent.press(screen.getByRole('button', { name: 'Show note' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit note' }));
  await editorPage();
  await tapEditor();

  await typeAtCursor(' [[kreb');
  await pick('Link to Krebs cycle, Cell Biology');
  await save();

  await waitFor(() => expect(saved('Respiration and Krebs')).toBe(`${respiration} [[krebs|Krebs cycle]]`));
});
