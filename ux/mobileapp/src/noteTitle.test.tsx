import { createDocument, getDocument, type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';

import { openAppDatabase } from './storage/appDatabase';
import { editorPage } from './test/editorPage';
import { user } from './test/fakes';
import { fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

let db: Database;

beforeEach(async () => {
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  createDocument(db, { id: 'n-test', userId: user.id, contentType: 'note', title: 'The testing effect', content: 'It helps.', tags: [] });
});

const title = () => screen.getByLabelText('Title');

async function open(url: string) {
  await renderRouter('./src/app', { initialUrl: url });
  await editorPage();
}

const screens = [
  ['New note', '/capture'],
  ['Edit note', '/note/n-test'],
] as const;

describe.each(screens)('on %s', (_, url) => {
  test('Return in the title moves on to the text', async () => {
    await open(url);

    await fireEvent(title(), 'submitEditing');

    const { document } = await editorPage();
    await waitFor(() => expect(document.activeElement?.className).toContain('ProseMirror'));
  });

  test('a line break pasted into the title becomes a space', async () => {
    await open(url);

    await fireEvent.changeText(title(), 'The testing effect\nin classrooms\r\ntoday');

    expect(title().props.value).toBe('The testing effect in classrooms today');
  });
});

test('a title with a pasted line break is saved on one line', async () => {
  await open('/note/n-test');
  await fireEvent.changeText(title(), 'The testing effect\nin classrooms');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(getDocument(db, user.id, 'n-test')?.title).toBe('The testing effect in classrooms'));
});
