import { deleteDocument, syncContent, updateDocument } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { contentServer, serverRequest } from '@memorylab/storage/test/contentServer';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { revisionApp } from '../revision/test/revisionApp';

type App = ReturnType<typeof revisionApp>;
type User = ReturnType<typeof userEvent.setup>;

/** The note as stored, deleted or not. */
const stored = (app: App, id: string) =>
  app.db
    .select({ document: content.document })
    .from(content)
    .where(and(eq(content.userId, app.userId), eq(content.id, id)))
    .get()?.document;

const tagsOn = (app: App, ...ids: string[]) => ids.map((id) => stored(app, id)?.tags);

const pendingPush = (app: App, ...ids: string[]) =>
  ids.map(
    (id) =>
      app.db
        .select({ pendingPush: content.pendingPush })
        .from(content)
        .where(and(eq(content.userId, app.userId), eq(content.id, id)))
        .get()?.pendingPush,
  );

function deletedNote(app: App, fields: Record<string, unknown>) {
  const id = app.note(fields);
  deleteDocument(app.db, app.userId, id);
  return id;
}

const sync = (app: App, server = contentServer(app.userId)) => syncContent(app.db, app.userId, serverRequest(() => server));

/** Makes SQLite refuse to change this note, as a full disk would, so a write that reaches it fails part way. */
function failOn(app: App, id: string) {
  app.db.run(
    sql.raw(`create trigger "refuse_${id}" before update on content when new.id = '${id}' begin select raise(abort, 'disk I/O error'); end`),
  );
}

async function openTags(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Manage tags' }));
  return screen.findByRole('dialog', { name: 'Tags' });
}

const tagList = (dialog: HTMLElement) => within(dialog).findByRole('list', { name: 'Tags' });

async function rows(dialog: HTMLElement) {
  return within(await tagList(dialog))
    .queryAllByRole('listitem')
    .map((row) => row.querySelector('.tags-row-name')?.textContent + ' ' + row.querySelector('.tags-row-count')?.textContent);
}

const row = async (dialog: HTMLElement, tag: string) =>
  (await within(await tagList(dialog)).findByText(`#${tag}`)).closest('li') as HTMLElement;

async function rename(user: User, dialog: HTMLElement, tag: string, to: string) {
  await user.click(within(await row(dialog, tag)).getByRole('button', { name: `Rename tag ${tag}` }));
  const input = within(dialog).getByRole('textbox', { name: `Rename #${tag}` });
  await user.clear(input);
  await user.type(input, to);
}

async function askToRemove(user: User, dialog: HTMLElement, tag: string) {
  await user.click(within(await row(dialog, tag)).getByRole('button', { name: `Delete tag ${tag}` }));
}

describe('Manage tags', () => {
  it('opens from All notes and lists each tag once in any case, with how many notes have it, most used first', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['biology', 'cells'] });
    app.note({ tags: ['Biology'] });
    app.note({ tags: ['biology'] });
    app.note({ tags: ['cells', 'Cells'] });
    app.note({ tags: ['sleep'], isArchived: true });
    deletedNote(app, { tags: ['gone'] });
    app.open('/notes');

    const dialog = await openTags(user);

    expect(within(dialog).getByText('Renaming or deleting a tag changes it on every note.')).toBeInTheDocument();
    await waitFor(async () => expect(await rows(dialog)).toEqual(['#biology 3 notes', '#cells 2 notes', '#sleep 1 archived']));
    expect(within(dialog).getByText('3 tags')).toBeInTheDocument();
  });

  it('opens All notes at a tag’s notes from its count, leaving out the archived ones it names beside it', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ title: 'Krebs cycle', tags: ['exam 1'] });
    app.note({ title: 'Mitosis', tags: ['Exam 1'] });
    app.note({ title: 'Old', tags: ['exam 1'], isArchived: true });
    app.note({ title: 'Sleep' });
    const { path } = app.open('/notes?filter=no-cards');
    const dialog = await openTags(user);
    expect(await rows(dialog)).toEqual(['#exam 1 2 notes · 1 archived']);

    await user.click(within(await row(dialog, 'exam 1')).getByRole('link', { name: '2 notes with #exam 1' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tags' })).not.toBeInTheDocument());
    expect(path()).toBe('/notes?tag=exam+1');
    const table = within(await screen.findByRole('table', { name: 'Notes' }));
    await waitFor(() => expect(table.getAllByRole('link')).toHaveLength(2));
    expect(table.queryByText('Sleep')).not.toBeInTheDocument();
  });

  it('names a tag by the spelling most notes use, counting each note under every spelling it has', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['Biology', 'biology'] });
    app.note({ tags: ['Biology', 'biology'] });
    app.note({ tags: ['biology'] });
    app.open('/notes');

    const dialog = await openTags(user);

    await waitFor(async () => expect(await rows(dialog)).toEqual(['#biology 3 notes']));
  });

  it('finds a tag from what is typed, in any case', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['Organelles'] });
    app.note({ tags: ['verbs'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await row(dialog, 'verbs');

    await user.type(within(dialog).getByRole('searchbox', { name: 'Find a tag' }), 'ORGAN');

    expect(await rows(dialog)).toEqual(['#Organelles 1 note']);
  });
});

describe('Manage tags and the keyboard', () => {
  it('names the tag on each Rename button, as on each Delete button', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['exam', 'verbs'] });
    app.open('/notes');
    const dialog = await openTags(user);

    expect(within(await row(dialog, 'exam')).getByRole('button', { name: 'Rename tag exam' })).toBeInTheDocument();
    expect(within(await row(dialog, 'verbs')).getByRole('button', { name: 'Rename tag verbs' })).toBeInTheDocument();
  });

  it('cancels a rename on Escape, keeping the window open, and closes the window on a second Escape', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const note = app.note({ tags: ['exam'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await rename(user, dialog, 'exam', 'exams');

    await user.keyboard('{Escape}');

    expect(within(dialog).queryByRole('textbox', { name: 'Rename #exam' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Tags' })).toBeInTheDocument();
    expect(tagsOn(app, note)).toEqual([['exam']]);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tags' })).not.toBeInTheDocument());
  });

  it('cancels removing a tag on Escape, keeping the window open, and closes the window on a second Escape', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const note = app.note({ tags: ['exam'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await askToRemove(user, dialog, 'exam');

    await user.keyboard('{Escape}');

    expect(within(dialog).queryByRole('button', { name: 'Remove tag' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Tags' })).toBeInTheDocument();
    expect(tagsOn(app, note)).toEqual([['exam']]);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tags' })).not.toBeInTheDocument());
  });
});

describe('Manage tags and the keyboard, away from the open row', () => {
  it('cancels a rename on Escape with focus on another tag, keeping the window open', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['exam', 'verbs'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await user.click(within(await row(dialog, 'exam')).getByRole('button', { name: 'Rename tag exam' }));
    within(await row(dialog, 'verbs')).getByRole('button', { name: 'Rename tag verbs' }).focus();

    await user.keyboard('{Escape}');

    expect(within(dialog).queryByRole('textbox', { name: 'Rename #exam' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Tags' })).toBeInTheDocument();
  });

  it('cancels removing a tag on Escape after its question is clicked, keeping the window open', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['exam', 'verbs'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await askToRemove(user, dialog, 'exam');

    await user.click(within(dialog).getByText((_, el) => el?.textContent === 'Remove #exam from 1 note? The notes stay.'));
    await user.keyboard('{Escape}');

    expect(within(dialog).queryByRole('button', { name: 'Remove tag' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Tags' })).toBeInTheDocument();
  });

  it('puts focus on Cancel when it asks to remove a tag, so Enter takes nothing away', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['exam', 'verbs'] });
    app.open('/notes');
    const dialog = await openTags(user);

    await askToRemove(user, dialog, 'exam');

    expect(within(await row(dialog, 'exam')).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });
});

describe('Renaming a tag', () => {
  it('renames it on every note that has it, archived ones too, writing no other note and no deleted one', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const live = app.note({ tags: ['membranes', 'cells'] });
    const archived = app.note({ tags: ['Membranes'], isArchived: true });
    const other = app.note({ tags: ['cells'] });
    const deleted = deletedNote(app, { tags: ['membranes'] });
    await sync(app);
    app.open('/notes');
    const dialog = await openTags(user);

    await rename(user, dialog, 'membranes', 'Lipid bilayer');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(tagsOn(app, live, archived)).toEqual([['Lipid bilayer', 'cells'], ['Lipid bilayer']]));
    expect(tagsOn(app, other, deleted)).toEqual([['cells'], ['membranes']]);
    expect(pendingPush(app, live, archived, other, deleted)).toEqual([true, true, false, false]);
    expect(await screen.findByText('#membranes renamed to #Lipid bilayer.')).toBeInTheDocument();
    expect(await rows(dialog)).toEqual(['#cells 2 notes', '#Lipid bilayer 1 note · 1 archived']);
  });

  it('changes only the case when renamed to itself in another case, leaving each note with one tag', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = app.note({ tags: ['biology'] });
    const b = app.note({ tags: ['cells', 'biology'] });
    const both = app.note({ tags: ['Biology', 'biology'] });
    app.open('/notes');
    const dialog = await openTags(user);

    await rename(user, dialog, 'biology', 'Biology');
    expect(within(dialog).queryByText(/already exists/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(tagsOn(app, a, b, both)).toEqual([['Biology'], ['cells', 'Biology'], ['Biology']]));
    await waitFor(async () => expect(await rows(dialog)).toEqual(['#Biology 3 notes', '#cells 1 note']));
  });

  it('keeps Save off until the name typed differs from the one there', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    app.note({ tags: ['sleep'] });
    app.open('/notes');
    const dialog = await openTags(user);

    await rename(user, dialog, 'sleep', 'sleep ');

    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(within(dialog).getByRole('textbox', { name: 'Rename #sleep' }));
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('merges it into a tag that exists, so a note with both keeps one, and a note with only that tag is not written', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const only = app.note({ tags: ['membranes'] });
    const both = app.note({ tags: ['membranes', 'cells', 'energy'] });
    const target = app.note({ tags: ['energy'] });
    await sync(app);
    app.open('/notes');
    const dialog = await openTags(user);

    await rename(user, dialog, 'membranes', 'energy');
    expect(within(dialog).getByText('#energy already exists. Saving merges these 2 notes into it.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Merge' }));

    await waitFor(() => expect(tagsOn(app, only, both, target)).toEqual([['energy'], ['energy', 'cells'], ['energy']]));
    expect(pendingPush(app, only, both, target)).toEqual([true, true, false]);
    expect(await screen.findByText('#membranes merged into #energy.')).toBeInTheDocument();
    expect(await rows(dialog)).toEqual(['#energy 3 notes', '#cells 1 note']);
  });

  it('merges it into a tag that exists in another case, in the spelling typed, leaving one tag', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const only = app.note({ tags: ['membranes'] });
    const both = app.note({ tags: ['ENERGY', 'membranes'] });
    const target = app.note({ tags: ['energy'] });
    app.open('/notes');
    const dialog = await openTags(user);

    await rename(user, dialog, 'membranes', 'Energy');
    expect(within(dialog).getByText('#energy already exists. Saving merges these 2 notes into it.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Merge' }));

    await waitFor(() => expect(tagsOn(app, only, both, target)).toEqual([['Energy'], ['Energy'], ['Energy']]));
    expect(await rows(dialog)).toEqual(['#Energy 3 notes']);
  });
});

describe('Removing a tag', () => {
  it('asks first, naming how many notes, and changes nothing when cancelled', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = app.note({ tags: ['sleep'] });
    const b = app.note({ tags: ['sleep', 'rem'] });
    app.open('/notes');
    const dialog = await openTags(user);

    await askToRemove(user, dialog, 'sleep');
    expect(within(dialog).getByText((_, el) => el?.textContent === 'Remove #sleep from 2 notes? The notes stay.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(within(dialog).queryByRole('button', { name: 'Remove tag' })).toBeNull();
    expect(tagsOn(app, a, b)).toEqual([['sleep'], ['sleep', 'rem']]);
  });

  it('takes it off every note that has it, archived ones too, and keeps the notes', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = app.note({ title: 'Adenosine', tags: ['rem', 'Sleep'] });
    const both = app.note({ title: 'Dreams', tags: ['sleep', 'SLEEP'] });
    const archived = app.note({ title: 'Naps', tags: ['sleep'], isArchived: true });
    const other = app.note({ title: 'Verbs', tags: ['spanish'] });
    const deleted = deletedNote(app, { tags: ['sleep'] });
    await sync(app);
    app.open('/notes');
    const dialog = await openTags(user);

    await askToRemove(user, dialog, 'sleep');
    await user.click(within(dialog).getByRole('button', { name: 'Remove tag' }));

    await waitFor(() => expect(tagsOn(app, a, both, archived)).toEqual([['rem'], [], []]));
    expect(tagsOn(app, other, deleted)).toEqual([['spanish'], ['sleep']]);
    expect(pendingPush(app, a, archived, other, deleted)).toEqual([true, true, false, false]);
    expect([a, both, archived].map((id) => stored(app, id)?._deleted)).toEqual([false, false, false]);
    expect(await screen.findByText('#sleep removed from 3 notes.')).toBeInTheDocument();
    expect(await rows(dialog)).toEqual(['#rem 1 note', '#spanish 1 note']);
  });
});

describe('a tag action on 500 notes', () => {
  const actions = {
    Rename: async (user: User, dialog: HTMLElement) => {
      await rename(user, dialog, 'Bulk', 'Heap');
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    },
    Merge: async (user: User, dialog: HTMLElement) => {
      await rename(user, dialog, 'Bulk', 'other');
      await user.click(within(dialog).getByRole('button', { name: 'Merge' }));
    },
    Remove: async (user: User, dialog: HTMLElement) => {
      await askToRemove(user, dialog, 'Bulk');
      await user.click(within(dialog).getByRole('button', { name: 'Remove tag' }));
    },
  };
  const expected: Record<keyof typeof actions, string[]> = { Rename: ['Heap'], Merge: ['other'], Remove: [] };
  const failures: Record<keyof typeof actions, string> = {
    Rename: 'Memory Lab couldn’t rename #Bulk. Nothing was changed. Try again.',
    Merge: 'Memory Lab couldn’t merge #Bulk into #other. Nothing was changed. Try again.',
    Remove: 'Memory Lab couldn’t remove #Bulk. Nothing was changed. Try again.',
  };

  function seed(app: App) {
    app.note({ id: 'kept', tags: ['other'] });
    return Array.from({ length: 500 }, (_, i) => app.note({ id: `n${i + 1}`, title: `Note ${i + 1}`, tags: ['Bulk'] }));
  }

  it.each(Object.keys(actions) as (keyof typeof actions)[])('%s changes none of them when one fails', async (action) => {
    const user = userEvent.setup();
    const app = revisionApp();
    const ids = seed(app);
    failOn(app, 'n250');
    app.open('/notes');
    const dialog = await openTags(user);

    await actions[action](user, dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(failures[action]);
    expect(ids.filter((id) => JSON.stringify(stored(app, id)?.tags) !== '["Bulk"]')).toEqual([]);
  });

  it.each(Object.keys(actions) as (keyof typeof actions)[])('%s changes all of them, and a sync pushes them all', async (action) => {
    const user = userEvent.setup();
    const app = revisionApp();
    const server = contentServer(app.userId);
    const ids = seed(app);
    await sync(app, server);
    app.open('/notes');
    const dialog = await openTags(user);

    await actions[action](user, dialog);

    const wanted = JSON.stringify(expected[action]);
    await waitFor(() => expect(ids.filter((id) => JSON.stringify(stored(app, id)?.tags) !== wanted)).toEqual([]), { timeout: 5000 });
    await sync(app, server);
    expect(ids.filter((id) => JSON.stringify(server.get(id)?.tags) !== wanted)).toEqual([]);
    expect(pendingPush(app, 'kept')).toEqual([false]);
  });
});

describe('Manage tags beside another tab', () => {
  it('shows a tag added in another tab while it is open', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ tags: ['sleep'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await row(dialog, 'sleep');

    await app.storage.write('tagNotes', app.userId, [id], 'dreams');

    await waitFor(async () => expect(await rows(dialog)).toEqual(['#dreams 1 note', '#sleep 1 note']));
  });

  it('closes a rename whose tag another tab removes, and says so', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const id = app.note({ tags: ['sleep'] });
    app.note({ tags: ['rem'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await rename(user, dialog, 'sleep', 'Rest');

    await app.storage.write('updateDocument', app.userId, id, { tags: [] });

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No note has #sleep any more, so nothing was changed.');
    expect(within(dialog).queryByRole('textbox', { name: 'Rename #sleep' })).toBeNull();
    expect(await rows(dialog)).toEqual(['#rem 1 note']);
  });

  it('says it renamed a tag that another tab has just renamed the same way', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = app.note({ tags: ['biology'] });
    app.open('/notes');
    const dialog = await openTags(user);
    await rename(user, dialog, 'biology', 'Biology');
    // Another tab's write, whose news hasn't reached this one yet.
    updateDocument(app.db, app.userId, a, { tags: ['Biology'] });

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('#biology renamed to #Biology.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(tagsOn(app, a)).toEqual([['Biology']]);
  });

  it('does nothing, and says so, when the tag is gone by the time the action reaches storage', async () => {
    const user = userEvent.setup();
    const app = revisionApp();
    const a = app.note({ tags: ['sleep'] });
    const b = app.note({ tags: ['rem'] });
    await sync(app);
    app.open('/notes');
    const dialog = await openTags(user);
    await rename(user, dialog, 'sleep', 'rem');
    // Another tab's write, whose news hasn't reached this one yet.
    updateDocument(app.db, app.userId, a, { tags: [] });

    await user.click(within(dialog).getByRole('button', { name: 'Merge' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No note has #sleep any more, so nothing was changed.');
    expect(tagsOn(app, a, b)).toEqual([[], ['rem']]);
    expect(pendingPush(app, b)).toEqual([false]);
  });
});
